// worker/src/sim/sim.test.ts
// Validation of the simulation harness itself (spec §3.7):
// determinism, bot skill ordering, and config sanity.
//
// Tick caps here are deliberately small to keep the suite fast — the full
// 54000-tick cap is for real experiments via the CLI, not for CI.

import { describe, it, expect } from 'vitest'
import {
  LAYOUT,
  DEFAULT_DIFFICULTY,
  validateDifficultyConfig,
  getBarriers,
  type DifficultyConfig,
} from '../../../shared/types'
import { validateGameState } from '../../../shared/state-defaults'
import { gameReducer } from '../game/reducer'
import { runSimGame, buildInitialSimState, type GameResult } from './runner'
import { BUILTIN_CONFIGS, parseArgs } from './cli'
import { aggregateCell, quantiles } from './experiment'
import { formatJsonReport, formatMarkdownReport } from './report'
import { BOT_POLICIES, BOT_POLICY_VERSION, type BotPolicyName } from './bot'
import { createTestAlien, createTestBullet } from '../test-utils'

function median(values: number[]): number {
  return quantiles(values).median
}

// ─── Built-in configs ─────────────────────────────────────────────────────────

describe('sim built-in configs', () => {
  const names = [
    'ship-v2',
    'ship-v2.1',
    'ship-v2.2',
    'ship-v3',
    'ship-v4',
    'ship-v5',
    'ship-v6',
    'ship-v7',
    'easier-multi',
    'flat',
    'classic-ramp',
  ]

  it('uses the live default and retains replay settings even for a run capped before play', () => {
    expect(parseArgs([]).configs).toEqual([DEFAULT_DIFFICULTY.name])
    const result = runSimGame({ difficulty: DEFAULT_DIFFICULTY, playerCount: 3, policy: 'novice', tickCap: 1, seed: 1 })
    const cell = aggregateCell([result])
    expect(cell.defeatBeforeWave2Rate).toBeNull()
    expect(formatMarkdownReport([cell])).toContain('unknown')
    const metadata = { configs: [DEFAULT_DIFFICULTY], tickCap: 1, policyVersion: BOT_POLICY_VERSION, revision: 'test' }
    const output = formatJsonReport({ results: [result], aggregates: [cell] }, metadata)
    expect(JSON.parse(output).metadata).toEqual(metadata)
  })

  it('registers every shipped config as a built-in', () => {
    expect(Object.keys(BUILTIN_CONFIGS).sort()).toEqual([...names].sort())
  })

  it.each(names)('%s passes validateDifficultyConfig', (name) => {
    expect(validateDifficultyConfig(BUILTIN_CONFIGS[name])).toEqual([])
  })

  it('ship-v7 matches the default and leaves the ship-v4 grid, march and shelters alone', () => {
    expect(BUILTIN_CONFIGS['ship-v7']).toEqual(DEFAULT_DIFFICULTY)
    for (const [name, twoPlayerLives] of [
      ['ship-v5', 5],
      ['ship-v6', 4],
      ['ship-v7', 4],
    ] as const) {
      const config = BUILTIN_CONFIGS[name] as DifficultyConfig
      const previous = structuredClone(BUILTIN_CONFIGS['ship-v4'] as DifficultyConfig)
      previous.perPlayerCount[2].lives = twoPlayerLives
      for (const count of [1, 2, 3, 4] as const) {
        previous.perPlayerCount[count].shootMult = config.perPlayerCount[count].shootMult
      }
      const { arc, ...rest } = config
      expect(arc).toBeDefined()
      expect(rest).toEqual({ ...previous, name })
    }
  })

  it('ship-v4 changes only the solo opening from ship-v3', () => {
    const previous = BUILTIN_CONFIGS['ship-v3'] as DifficultyConfig
    expect(BUILTIN_CONFIGS['ship-v4']).toEqual({
      ...previous,
      name: 'ship-v4',
      waveRamp: { ...previous.waveRamp, soloStartCols: 7 },
    })
  })

  it('ship-v3 changes only the name and halves the extra alien fire per teammate from ship-v2', () => {
    const previous = structuredClone(BUILTIN_CONFIGS['ship-v2'] as DifficultyConfig)
    expect(previous.name).toBe('ship-v2')
    for (const count of [2, 3, 4] as const) {
      const entry = previous.perPlayerCount[count]
      expect(entry.shootMult).toBe(1 + (count - 1) * 0.5)
      entry.shootMult = 1 + (entry.shootMult - 1) / 2
    }
    expect(BUILTIN_CONFIGS['ship-v3']).toEqual({ ...previous, name: 'ship-v3' })
  })
})

// ─── Initial state ────────────────────────────────────────────────────────────

describe('buildInitialSimState', () => {
  it('produces a valid GameState in wipe_hold with barriers from the config', () => {
    const state = buildInitialSimState(DEFAULT_DIFFICULTY, 1, 1234)
    expect(validateGameState(state)).toEqual([])
    expect(state.status).toBe('wipe_hold')
    expect(state.rngSeed).toBe(1234)
    expect(getBarriers(state.entities)).toHaveLength(3)

    const state4 = buildInitialSimState(DEFAULT_DIFFICULTY, 4, 1234)
    expect(Object.keys(state4.players)).toHaveLength(4)
    expect(getBarriers(state4.entities)).toHaveLength(4)
    expect(state4.maxLives).toBe(5)
  })
})

// ─── Determinism (spec §3.7) ──────────────────────────────────────────────────

describe('sim determinism', () => {
  it('same seed/config/policy twice → deep-equal GameResult (solo novice)', () => {
    const opts = { difficulty: DEFAULT_DIFFICULTY, playerCount: 1, policy: 'novice' as const, seed: 7, tickCap: 2500 }
    expect(runSimGame(opts)).toEqual(runSimGame(opts))
  })

  it('same seed/config/policy twice → deep-equal GameResult (2p competent)', () => {
    const opts = {
      difficulty: DEFAULT_DIFFICULTY,
      playerCount: 2,
      policy: 'competent' as const,
      seed: 42,
      tickCap: 2500,
    }
    expect(runSimGame(opts)).toEqual(runSimGame(opts))
  })
})

// ─── Skill ordering + wave progression (spec §3.7) ────────────────────────────

it('waits for a dodged shot to pass before drifting back towards an alien', () => {
  const state = buildInitialSimState(DEFAULT_DIFFICULTY, 1, 42)
  state.status = 'playing'
  const x = state.players['bot-1'].x
  const bullet = createTestBullet('shot', x + 4, LAYOUT.PLAYER_Y, null, 1)
  state.entities = [createTestAlien('target', x + 6, 10), bullet]
  expect(BOT_POLICIES.novice(state, 1, 42).input).toEqual({ left: false, right: false })
  bullet.y += LAYOUT.COLLISION_V
  expect(BOT_POLICIES.novice(state, 1, 42).input.right).toBe(true)
})

it('steps out from behind a shelter and leads its shots to finish the bonus round', () => {
  for (const players of [1, 2, 4]) {
    let state = buildInitialSimState(DEFAULT_DIFFICULTY, players, 7)
    state.wave = 6
    let playing = 0
    while (state.wave === 6 && state.tick < 1500) {
      if (state.status === 'playing') {
        playing++
        for (const p of Object.values(state.players)) {
          const { input, shoot } = BOT_POLICIES.competent(state, p.slot, 7)
          state = gameReducer(state, { type: 'PLAYER_INPUT', playerId: p.id, input }).state
          if (shoot) state = gameReducer(state, { type: 'PLAYER_SHOOT', playerId: p.id }).state
        }
      }
      state = gameReducer(state, { type: 'TICK' }).state
    }
    expect(state.wave).toBe(7)
    expect(playing).toBeLessThan(600)
  }
})

describe('bot skill ordering on the solo default', () => {
  const SEEDS = 20
  const TICK_CAP = 12000 // games that outlive the cap count as survivalTicks = cap

  const byPolicy = new Map<BotPolicyName, GameResult[]>()
  for (const policy of ['random', 'novice', 'competent'] as const) {
    const results: GameResult[] = []
    for (let seed = 1; seed <= SEEDS; seed++) {
      results.push(runSimGame({ difficulty: DEFAULT_DIFFICULTY, playerCount: 1, policy, seed, tickCap: TICK_CAP }))
    }
    byPolicy.set(policy, results)
  }

  it('median survivalTicks: competent > novice > random', () => {
    const med = (p: BotPolicyName) => median(byPolicy.get(p)!.map((r) => r.survivalTicks))
    const random = med('random')
    const novice = med('novice')
    const competent = med('competent')
    expect(novice).toBeGreaterThan(random)
    expect(competent).toBeGreaterThan(novice)
  })

  it('competent clears wave 1 at least sometimes (waves actually progress)', () => {
    const competent = byPolicy.get('competent')!
    const clearedWave1 = competent.filter((r) => r.finalWave >= 2)
    expect(clearedWave1.length).toBeGreaterThan(0)
    // And the per-wave instrumentation recorded the clear.
    const sample = clearedWave1[0]
    expect(sample.waveClearTicks[1]).toBeGreaterThan(0)
    expect(sample.barrierHpAtWaveStart[1]).toBeGreaterThan(0)
  })

  it('aggregation + report cover the cells without NaN', () => {
    const aggregates = (['random', 'novice', 'competent'] as const).map((p) => aggregateCell(byPolicy.get(p)!))
    for (const cell of aggregates) {
      expect(cell.games).toBe(SEEDS)
      expect(Number.isFinite(cell.finalWave.median)).toBe(true)
      expect(Number.isFinite(cell.survivalTicks.median)).toBe(true)
      expect(cell.outcomes.defeat + cell.outcomes.cap).toBe(SEEDS)
      expect(cell.defeatBeforeWave2Rate).toBeGreaterThanOrEqual(0)
      expect(cell.defeatBeforeWave2Rate).toBeLessThanOrEqual(1)
    }
    const markdown = formatMarkdownReport(aggregates)
    expect(markdown).toContain('## Config: ship-v7')
    expect(markdown).toContain('| 1 | competent | 20 |')
    expect(markdown).not.toContain('NaN')
  })
})
