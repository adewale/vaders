// Native renderer check, like App.render-check.tsx. Run separately with
// bun test ./client/src/components/GameScreen.render-check.tsx (also with VADERS_ASCII=1).
import { expect, mock, test } from 'bun:test'
import { createTestRenderer } from '@opentui/core/testing'
import { createRoot } from '@opentui/react'
import { act } from 'react'
import { GAME_STATE_DEFAULTS } from '../../../shared/state-defaults'
import { createTeamStats } from '../../../shared/team'
import {
  LAYOUT,
  PLAYER_COLORS,
  STANDARD_HEIGHT,
  STANDARD_WIDTH,
  type GameState,
  type Player,
} from '../../../shared/types'
import { TerminalSizeProvider } from '../hooks/useTerminalSize'
import { getSprites } from '../sprites'
import { supportsBraille } from '../terminal'

// Reproducible debris across the shots, player and marker. No timer or random scatter.
mock.module('../hooks/useDissolveEffects', () => ({
  useDissolveEffects: () => ({
    cells: [
      [20, 25],
      [21, 25],
      [22, 25],
      [3, 31],
      [3, 33],
      [0, 34],
    ].map(([x, y]) => ({
      x,
      y,
      char: '#',
      color: '#ffffff',
    })),
  }),
}))
const { GameScreen } = await import('./GameScreen')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function game(x: number): GameState {
  const players: Record<string, Player> = {}
  for (const slot of [4, 3, 2, 1] as const) {
    const id = `p${slot}`
    players[id] = {
      id,
      x,
      slot,
      name: 'LongPlayer12',
      color: PLAYER_COLORS[slot],
      alive: true,
      lives: 5,
      respawnAtTick: null,
      invulnerableUntilTick: null,
      kills: 123,
      lastShotTick: 0,
      inputState: { left: false, right: false },
    }
  }
  return {
    ...GAME_STATE_DEFAULTS,
    roomCode: 'ABC123',
    players,
    mode: 'coop',
    status: 'playing',
    maxLives: 5,
    score: 123,
    tick: 10,
    entities: [
      { kind: 'barrier', id: 'wall', x: 20, segments: [{ offsetX: 0, offsetY: 0, health: 4 }] },
      { kind: 'bullet', id: 'enemy', x: 20, y: 25, dy: 1, ownerId: null },
      { kind: 'bullet', id: 'crossing', x: 20, y: 25, dy: -1, ownerId: 'p1' },
      { kind: 'bullet', id: 'friendly', x: 21, y: 25, dy: -1, ownerId: 'p2' },
      { kind: 'bullet', id: 'past', x, y: 33, dy: 1, ownerId: null },
    ],
  }
}

type Screen = Awaited<ReturnType<typeof createTestRenderer>>

async function withScreen(run: (render: (state: GameState) => Promise<string[]>, screen: Screen) => Promise<void>) {
  const screen = await createTestRenderer({ width: STANDARD_WIDTH, height: STANDARD_HEIGHT })
  const root = createRoot(screen.renderer)
  try {
    await run(async (state) => {
      act(() => {
        root.render(
          <TerminalSizeProvider>
            <GameScreen state={state} currentPlayerId="p2" isMuted isMusicMuted />
          </TerminalSizeProvider>,
        )
      })
      await act(() => screen.renderOnce())
      return screen.captureCharFrame().split('\n')
    }, screen)
  } finally {
    act(() => root.unmount())
    screen.renderer.destroy()
  }
}

test('at the minimum size, danger wins over effects and friendly fire, four IDs fit and neither HUD row is clipped', async () => {
  for (const x of [LAYOUT.PLAYER_MIN_X, 60, LAYOUT.PLAYER_MAX_X]) {
    await withScreen(async (render, screen) => {
      const lines = await render(game(x))
      expect(lines[0]).toMatch(/VADERS.*4P CO-OP.*YOU \^P2.*SFX OFF.*MUSIC OFF.*SCORE:000123.*WAVE:1.*LIVES/)
      expect(lines[26].slice(20, 23)).toBe(supportsBraille() ? '▼║#' : 'V|#')
      // OpenTUI resolves INVERSE into the actual cell colours. Only the danger cell should light up.
      const { bg, fg } = screen.renderer.currentRenderBuffer.buffers
      const red = 4 * (26 * STANDARD_WIDTH + 20)
      expect(bg[red] - fg[red]).toBeGreaterThan(0.8)
      expect(fg[red + 4] - bg[red + 4]).toBeGreaterThan(0.8)
      expect(lines[33].slice(x - 3, x + 4)).toBe(getSprites().player.a[1])
      expect(lines[34].indexOf('^P2')).toBe(x)
      expect(lines[34].match(/P[1-4]/g)?.sort()).toEqual(['P1', 'P2', 'P3', 'P4'])
      expect(lines[35]).toMatch(/Arrows Move SPACE Shoot.*Q Quit.*P1.* \^P2.* P3.* P4/)
      expect(lines[35].match(/:123 [*♥]5/g)).toHaveLength(4)
      if (process.env.VADERS_ASCII === '1') expect(lines.join('')).not.toMatch(/[^ -~]/)
    })
  }
})

test('respawn, shield and expiry keep a steady marker through a live re-render', async () => {
  await withScreen(async (render) => {
    const state = game(3)
    const me = state.players.p2
    const dead = { ...me, alive: false, respawnAtTick: 40 }
    const shield = { ...me, invulnerableUntilTick: 55 }
    const frame = (tick: number, p2: Player) => render({ ...state, players: { p2 }, tick })
    const waiting = await frame(10, dead)
    expect(waiting[0]).toContain('RESPAWN 1.0s')
    expect(waiting[33]).toContain('- + -')
    expect(waiting[34].indexOf('^P2')).toBe(3)
    for (const tick of [40, 45, 50, 54]) {
      const lines = await frame(tick, shield)
      expect(lines[0]).toContain('SHIELD')
      expect(lines[32].slice(0, 7)).toBe(`[${getSprites().player.a[0].slice(1, -1)}]`)
      expect(lines[34].indexOf('^P2')).toBe(3)
    }
    const active = await frame(55, shield)
    expect(active[0]).not.toContain('SHIELD')
    expect(active[32].slice(0, 7)).toBe(getSprites().player.a[0])
    expect(active[34].indexOf('^P2')).toBe(3)
    const out = await frame(56, { ...me, alive: false, lives: 0 })
    expect(out[0]).toContain('OUT')
    expect(out[34]).not.toContain('P2')
  })
})

test('the terminal shows a wave clear only during the exit, including with reduced motion', async () => {
  await withScreen(async (render) => {
    const state = game(60)
    const lines = await render({
      ...state,
      status: 'wipe_exit',
      wave: 2,
      wipeWaveNumber: 2,
      wipeTicksRemaining: 28,
      entities: [],
    })
    expect(lines[18]).toContain('WAVE CLEARED!')
    expect(lines[19]).not.toContain('PERFECT WAVE!')
    for (const kind of ['perfect', 'save'] as const) {
      const award = await render({
        ...state,
        status: 'wipe_exit',
        wave: 2,
        wipeTicksRemaining: 28,
        entities: [],
        teamStats: { ...createTeamStats(), lastAward: { wave: 1, kind } },
      })
      expect(award[18]).toContain('WAVE CLEARED!')
      expect(award[19]).toContain(kind === 'perfect' ? 'PERFECT WAVE!' : 'LAST PLAYER SAVE!')
      expect(award[34]).toContain('^P2')
    }
    const sky = lines
      .slice(2, 17)
      .map((line) => line.slice(1, -1))
      .join('')
    if (process.env.VADERS_REDUCE_MOTION === '1') expect(sky).not.toContain('*')
    else expect(sky).toContain('*')
    const active = await render({ ...state, status: 'playing', wave: 2 })
    expect(active.join('')).not.toContain('WAVE CLEARED!')
  })
})
