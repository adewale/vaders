import { describe, expect, it } from 'vitest'
import {
  batteryPorts,
  chapterBanner,
  chapterWave,
  COMMIT_TICKS,
  diveLock,
  fleetRush,
  lastStand,
  matchHighlight,
  TRACK_TICKS,
  waveTitle,
} from '../../../shared/chapter'
import { compactSync, decodeCompactSync, packSync } from '../../../shared/sync'
import {
  createBarrierSegments,
  DEFAULT_DIFFICULTY,
  getAliens,
  getBarriers,
  getBullets,
  LAYOUT,
  WIPE_TIMING,
  type AlienEntity,
  type GameState,
} from '../../../shared/types'
import { buildInitialSimState } from '../sim/runner'
import { createTestBullet } from '../test-utils'
import { getScaledConfig } from './scaling'
import { gameReducer } from './reducer'

function ticks(s: GameState, n = 1) {
  for (let i = 0; i < n; i++) s = gameReducer(s, { type: 'TICK' }).state
  return s
}

function wave(number: number, count = 1) {
  const s = buildInitialSimState(DEFAULT_DIFFICULTY, count, 109)
  s.wave = number
  s.wipeWaveNumber = number
  s.alienShootingDisabled = true
  s.entities = []
  return ticks(s, WIPE_TIMING.HOLD_TICKS + WIPE_TIMING.REVEAL_TICKS)
}

function strike(s: GameState, a: AlienEntity, id = 'bot-1') {
  s.entities.push(createTestBullet(`shot-${a.id}`, a.x + 3, a.y + 1, id, -1))
  return ticks(s)
}

function snapshot(s: GameState) {
  return decodeCompactSync(JSON.parse(JSON.stringify(packSync(compactSync(s)))), s)
}

describe('first invasion', () => {
  it('plays all eight encounters and returns to the full-width opening on wave nine', () => {
    let state = wave(1)
    const names = new Set<string>()
    for (let i = 1; i <= 8; i++) {
      names.add(waveTitle(i))
      expect(state).toMatchObject({ status: 'playing', wave: i })
      const fleet = getAliens(state.entities)
      expect(fleet.length).toBe([35, 45, 55, 55, 55, 18, 55, 19][i - 1])
      expect(fleet.some((a) => !!a.role)).toBe(i > 3)
      expect(snapshot(state)).toStrictEqual(state)
      for (const a of fleet) a.alive = false
      state = ticks(state, 1 + WIPE_TIMING.EXIT_TICKS + WIPE_TIMING.HOLD_TICKS + WIPE_TIMING.REVEAL_TICKS)
    }
    expect(names.size).toBe(8)
    expect(chapterWave(state.wave)).toBe(1)
    expect(state.chapter).toBeUndefined()
    expect(getAliens(state.entities)).toHaveLength(55)
  })

  it('telegraphs a dive, takes just one life on impact and returns to the moving slot', () => {
    const warning = ticks(wave(4), 45)
    const diver = getAliens(warning.entities).find((a) => a.flight)!
    expect(diver.flight).toMatchObject({ phase: 'warning', target: 1 })
    const original = structuredClone(warning)
    const attack = ticks(warning, 50)
    expect(warning).toEqual(original)
    const a = getAliens(attack.entities).find((a) => a.id === diver.id)!
    expect(a.flight?.phase).toBe('dive')
    expect(a.y).toBeGreaterThan(diver.y)
    const hit = ticks(attack, 27)
    expect(hit.status).toBe('playing')
    expect(hit.players['bot-1']).toMatchObject({ lives: 2, alive: false })
    const returned = ticks(hit, 50)
    expect(returned).toStrictEqual(ticks(snapshot(attack), 77))
    const fleet = getAliens(returned.entities)
    const home = fleet.find((a) => a.id === diver.id)!
    expect(home.flight).toBeUndefined()
    expect(home.x).toBe(fleet.find((a) => a.col === home.col)!.x)
    expect(home.y).toBe(fleet.find((a) => a.row === home.row)!.y)
    expect(returned.players['bot-1']).toMatchObject({ lives: 2, alive: true })
  })

  it('hits only as far off centre as the drawings meet', () => {
    const attack = ticks(wave(4), 110)
    const { aim } = getAliens(attack.entities).find((a) => a.flight?.phase === 'dive')!.flight!
    for (const [off, lives] of [
      [-4, 3],
      [-3, 2],
      [3, 2],
      [4, 3],
    ]) {
      const s = structuredClone(attack)
      s.players['bot-1'].x = aim + 3 + off
      expect(ticks(s, 27).players['bot-1'].lives, `${off} columns off`).toBe(lives)
    }
  })

  it('lets the target dodge and respects respawn shields', () => {
    for (const change of [{ x: 100 }, { invulnerableUntilTick: 999 }]) {
      const attack = ticks(wave(4), 95)
      Object.assign(attack.players['bot-1'], change)
      const escaped = ticks(attack, 40)
      expect(escaped.players['bot-1'].lives).toBe(3)
    }
  })

  it('shows a fixed hunter lane only after tracking, including on a low approach', () => {
    const raid = ticks(wave(5), 67)
    const hunter = getAliens(raid.entities).find((a) => a.flight && a.role === 'hunter')!
    raid.entities = [hunter]
    hunter.y = hunter.flight!.fromY = 27
    const tracking = ticks(raid, TRACK_TICKS - 1)
    expect(diveLock(getAliens(tracking.entities)[0], tracking.tick)).toBeUndefined()
    const player = tracking.players['bot-1']
    player.x = LAYOUT.PLAYER_MAX_X
    let locked = ticks(tracking)
    const x = player.x - 3
    expect(diveLock(getAliens(locked.entities)[0], locked.tick)).toEqual({ x, committed: false })
    locked.players['bot-1'].x = LAYOUT.PLAYER_MIN_X
    locked = ticks(snapshot(locked), COMMIT_TICKS - TRACK_TICKS)
    const attacker = getAliens(locked.entities)[0]
    expect(diveLock(attacker, locked.tick)).toEqual({ x, committed: true })
    expect(attacker.x).toBe(x)
    expect(attacker.y).toBeLessThanOrEqual(LAYOUT.PLAYER_Y - 3)
    locked.players['bot-1'].x = LAYOUT.PLAYER_MAX_X
    const beforeImpact = ticks(locked, 6)
    expect(beforeImpact.players['bot-1'].lives).toBe(3)
    const impact = ticks(beforeImpact)
    expect(impact.players['bot-1'].lives).toBe(2)
    expect(diveLock(getAliens(impact.entities)[0], impact.tick)).toBeUndefined()
  })

  it('leaves a flyable gap on both sides of a hunter using held movement', () => {
    const locked = ticks(wave(5), 67 + TRACK_TICKS)
    const attackers = getAliens(locked.entities).filter((a) => a.flight)
    const x = locked.players['bot-1'].x
    expect(attackers.map((a) => a.flight!.aim + 3)).toEqual([x - 16, x, x + 16])
    for (const side of ['left', 'right'] as const) {
      const player = locked.players['bot-1']
      player.inputState = { left: side === 'left', right: side === 'right' }
      const dodge = ticks(locked, 8)
      dodge.players['bot-1'].inputState = { left: false, right: false }
      expect(ticks(dodge, 25).players['bot-1'].lives).toBe(3)
    }
    const corner = wave(5)
    corner.players['bot-1'].x = LAYOUT.PLAYER_MIN_X
    const edge = ticks(corner, 67 + TRACK_TICKS)
    expect(
      getAliens(edge.entities)
        .filter((a) => a.flight)
        .map((a) => a.flight!.aim),
    ).toEqual([0, 16])
  })

  it('recalls a flanker when a hunter tracks into its lane', () => {
    const raid = ticks(wave(5), 67)
    raid.players['bot-1'].inputState.right = true
    const tracked = ticks(raid, TRACK_TICKS)
    expect(
      getAliens(tracked.entities)
        .filter((a) => a.flight)
        .map((a) => a.flight?.phase),
    ).toEqual(['dive', 'dive', 'return'])
  })

  it('hits the visible diver when it crosses a stationary alien', () => {
    const raid = ticks(wave(4), 67)
    const diver = getAliens(raid.entities).find((a) => a.flight)!
    const behind = { ...diver, id: 'behind', flight: undefined, role: undefined }
    raid.entities = [behind, diver]
    const hit = strike(raid, diver)
    expect(
      getAliens(hit.entities)
        .filter((a) => a.alive)
        .map((a) => a.id),
    ).toEqual(['behind'])
  })

  it('only awards a teammate for intercepting a committed threat', () => {
    const hit = (age: number, shooter = 'bot-2', dodged = false) => {
      const state = ticks(wave(4, 2), age)
      if (dodged) state.players['bot-1'].x = 100
      return strike(state, getAliens(state.entities).find((a) => a.flight)!, shooter)
    }
    const saved = hit(112)
    expect(saved.score).toBe(80)
    expect(chapterBanner(saved)).toBe('P2 SAVED P1  +50')
    expect(matchHighlight(saved.players['bot-2'])).toContain('GUARDIAN')
    expect(ticks(saved, 60).players['bot-1'].lives).toBe(4)
    for (const other of [hit(112, 'bot-1'), hit(112, 'bot-2', true), hit(95)]) {
      expect(other.score).toBe(30)
      expect(chapterBanner(other)).toBe('')
    }
  })

  it('hunts in groups, then breaks off when the commander falls', () => {
    let state = ticks(wave(5), 68)
    const raid = getAliens(state.entities).filter((a) => a.flight)
    expect(raid.map((a) => a.role)).toEqual(['escort', 'hunter', 'escort'])
    state.players['bot-1'].x += 10
    state = ticks(state, 2)
    expect(getAliens(state.entities).find((a) => a.role === 'hunter' && a.flight)?.flight?.aim).toBe(67)
    const commander = getAliens(state.entities).find((a) => a.role === 'commander')!
    state = strike(state, commander)
    expect(getAliens(state.entities).filter((a) => a.flight?.phase === 'return')).toHaveLength(3)
    state.alienShootingDisabled = false
    state.difficulty.base.alienShootRate = 1
    state = ticks(state, 89)
    expect(getBullets(state.entities)).toHaveLength(0)
    expect(getBullets(ticks(state).entities).length).toBeGreaterThan(0)
  })

  it('keeps the wave open while the two smaller attackers are alive', () => {
    const state = wave(5)
    const splitter = getAliens(state.entities).find((a) => a.role === 'splitter')!
    state.entities = [splitter]
    const next = strike(state, splitter)
    expect(next.finalHit).toBeUndefined()
    expect(next.status).toBe('playing')
    const shards = getAliens(next.entities)
    expect(shards.map((a) => a.role)).toEqual(['shard', 'shard'])
    expect(shards[0].id).not.toBe(shards[1].id)
    expect(shards[0].x + LAYOUT.ALIEN_WIDTH).toBeLessThanOrEqual(shards[1].x)
  })

  it('sweeps in bounds for a full Gauntlet cycle, with no shots, UFOs or life bonus', () => {
    let state = wave(6, 2)
    state.alienShootingDisabled = false
    const xs = new Set<number>()
    for (let i = 0; i < 210; i++) {
      state = ticks(state)
      expect(
        state.entities.every(
          (a) =>
            a.kind === 'alien' &&
            a.role === 'weaver' &&
            a.x >= 0 &&
            a.x + 7 <= 120 &&
            a.y > 0 &&
            a.y + 2 < LAYOUT.BARRIER_Y,
        ),
      ).toBe(true)
      xs.add(getAliens(state.entities)[0].x)
    }
    expect(xs.size).toBeGreaterThan(50)
    for (const a of getAliens(state.entities)) a.alive = false
    const clear = ticks(state)
    expect(clear.wave).toBe(7)
    expect(Object.values(clear.players).map((p) => p.lives)).toEqual([4, 4])
  })

  it('locks the announced guns through armour loss, packed sync and the faster barrage', () => {
    const opening = wave(8)
    opening.alienShootingDisabled = false
    opening.entities = getAliens(opening.entities).filter((a) => a.hp)
    const quiet = ticks(opening, 38)
    expect(quiet.chapter?.salvo).toBeUndefined()
    const charging = ticks(quiet)
    const first = charging.chapter!.salvo!
    expect(first).toEqual({ at: charging.tick + 15, outer: false, fan: false })
    const fleet = getAliens(charging.entities)
    expect(fleet.filter((a) => batteryPorts(a, first).length).map((a) => a.col)).toEqual([1, 2, 3])
    charging.entities = fleet.filter((a) => a.col > 1)
    const synced = snapshot(charging)
    const fired = ticks(synced, 15)
    expect(fired.chapter?.salvo).toBeUndefined()
    expect(getBullets(fired.entities).map((b) => b.x)).toEqual(
      getAliens(fired.entities)
        .filter((a) => a.col !== 4)
        .map((a) => a.x + 3),
    )
    const fan = ticks(fired, 3)
    expect(fan.chapter?.salvo).toEqual({ at: fan.tick + 15, outer: true, fan: true })
    const barrage = ticks(fan, 15)
    const [core, , outer] = getAliens(barrage.entities)
    expect(
      getBullets(barrage.entities)
        .filter((b) => b.id.startsWith(`ab_${barrage.tick}_`))
        .map((b) => b.x),
    ).toEqual([core.x, core.x + 3, core.x + 6, outer.x + 3])
  })

  it('discards a charged volley if everyone is respawning at the deadline', () => {
    const state = wave(8)
    state.alienShootingDisabled = false
    state.entities = getAliens(state.entities).filter((a) => a.hp)
    const charged = ticks(state, 53)
    expect(charged.chapter?.salvo?.at).toBe(charged.tick + 1)
    Object.assign(charged.players['bot-1'], { alive: false, respawnAtTick: charged.tick + 2 })
    const missed = ticks(charged)
    expect(missed.chapter?.salvo).toBeUndefined()
    expect(getBullets(ticks(missed).entities)).toHaveLength(0)
  })

  it('fires alternating flagship batteries, then a faster core barrage after losing wings', () => {
    const opening = wave(8)
    opening.alienShootingDisabled = false
    opening.entities = getAliens(opening.entities).filter((a) => !!a.hp)
    const volley = ticks(opening, 54)
    expect(getBullets(volley.entities)).toHaveLength(3)
    const core = getAliens(opening.entities).find((a) => a.role === 'core')!
    opening.entities = [core]
    const phaseTwo = ticks(opening, 36)
    expect(new Set(getBullets(phaseTwo.entities).map((b) => b.x)).size).toBe(3)
    let state = opening
    expect(core).toMatchObject({ hp: 11, maxHp: 11 })
    for (let i = 10; i > 0; i--) {
      state = strike(state, getAliens(state.entities)[0])
      expect(getAliens(state.entities)[0]).toMatchObject({ hp: i, hitTick: state.tick })
      expect(state.finalHit).toBeUndefined()
      expect(snapshot(state)).toStrictEqual(state)
      expect(state.score).toBe(0)
    }
    const clear = strike(state, getAliens(state.entities)[0])
    expect(clear).toMatchObject({ score: 500, wave: 9, status: 'wipe_exit' })
    expect(clear.finalHit?.id).toBe(core.id)
    expect(clear.players['bot-1'].kills).toBe(1)
  })
})

describe('abduction', () => {
  it('locks the lane and gives a solo ship a chance to escape', () => {
    const locked = ticks(wave(7), 122)
    const captor = getAliens(locked.entities).find((a) => a.beamUntil)!
    expect(captor.beamUntil).toBeGreaterThan(locked.tick)
    const escaped = ticks(
      gameReducer(locked, { type: 'PLAYER_INPUT', playerId: 'bot-1', input: { left: true, right: false } }).state,
      40,
    )
    expect(escaped.players['bot-1'].lives).toBe(3)
    expect(ticks(locked, 40).players['bot-1']).toMatchObject({ lives: 2, alive: false })
    expect(ticks(locked, 75).players['bot-1'].alive).toBe(true)
  })

  it('prevents captive fire, supports mid-capture rejoin and allows rescue on the last kill', () => {
    let state = snapshot(ticks(wave(7, 2), 200))
    const captive = state.players['bot-1']
    expect(captive.captured).toBe(true)
    expect(lastStand(state)).toBeUndefined()
    expect(gameReducer(state, { type: 'PLAYER_SHOOT', playerId: captive.id }).state).toBe(state)
    const captor = getAliens(state.entities).find((a) => a.captive)!
    state.entities = [captor]
    state = strike(state, captor, 'bot-2')
    const impact = state.finalHit
    expect(impact).toMatchObject({ id: captor.id, tick: state.tick })
    expect(chapterBanner(state)).toBe('P2 RESCUED P1')
    expect(state.players['bot-1'].rescueY).toBeDefined()
    expect(state.players['bot-2'].rescues).toBe(1)
    state = ticks(state, state.players['bot-1'].respawnAtTick! - state.tick)
    expect(state).toMatchObject({ wave: 8, status: 'wipe_exit' })
    expect(state.finalHit).toEqual(impact)
    expect(state.players['bot-1']).toMatchObject({ alive: true, lives: 4 })
    expect(state.teamStats?.lastPlayerSaves).toBe(0)
  })

  it('cannot strand a captive when the rescuer leaves, dies, or runs out of time', () => {
    const captured = ticks(wave(7, 2), 200)
    const left = gameReducer(captured, { type: 'PLAYER_LEAVE', playerId: 'bot-2' }).state
    const expired = ticks(captured, 260)
    for (const result of [ticks(left), expired]) {
      const player = result.players['bot-1']
      expect(player.captured).toBeUndefined()
      expect(player.lives).toBe(3)
      expect(player.respawnAtTick).not.toBeNull()
    }
    captured.players['bot-1'].lives = 1
    captured.players['bot-2'].lives = 1
    captured.entities.push(createTestBullet('fatal', captured.players['bot-2'].x, LAYOUT.PLAYER_Y - 1, null, 1))
    expect(ticks(captured).status).toBe('game_over')
  })
})

describe('last stand', () => {
  it('returns eliminated seats with one life while preserving the survivor and announcing their slot', () => {
    const s = wave(2, 4)
    const [hero, ...crew] = Object.values(s.players)
    for (const p of crew) Object.assign(p, { alive: false, lives: 0 })
    expect(lastStand(s)).toBe(hero)
    expect(chapterBanner(s)).toContain('P1')
    const last = getAliens(s.entities)[0]
    s.entities = [last]
    const saved = strike(s, last)
    expect(chapterBanner(saved)).toBe('P1 SAVED THE SQUAD')
    expect(matchHighlight(saved.players[hero.id])).toBe('LAST STAND  W2')
    const next = ticks(saved, WIPE_TIMING.EXIT_TICKS + WIPE_TIMING.HOLD_TICKS + WIPE_TIMING.REVEAL_TICKS)
    expect(chapterBanner(next)).toBe('')
    expect(next.players[hero.id].lives).toBe(5)
    for (const p of crew) {
      expect(next.players[p.id]).toMatchObject({ lives: 1, alive: true })
      expect(next.players[p.id].invulnerableUntilTick).toBeGreaterThan(next.tick)
    }
  })

  it('does not count a pending respawn or a missing connection as elimination', () => {
    const s = wave(4, 2)
    const other = s.players['bot-2']
    Object.assign(other, { alive: false, lives: 2, respawnAtTick: 200 })
    expect(lastStand(s)).toBeUndefined()
    Object.assign(other, { lives: 0, respawnAtTick: null, rejoinUntil: 1234 })
    expect(lastStand(s)).toBeUndefined()
    s.entities = []
    expect(ticks(s).players[other.id].lives).toBe(0)
  })
})

describe('readability and timing', () => {
  it('shows remaining rescue time until the final tick and removes the warning on expiry', () => {
    const state = ticks(wave(7, 2), 220)
    const captor = getAliens(state.entities).find((a) => a.captive)!
    expect(chapterBanner(state)).toBe('FREE P1 IN 8s  /  SHOOT THE CAPTOR')
    const last = ticks(state, captor.captiveUntil! - state.tick - 1)
    expect(chapterBanner(last)).toContain('IN 1s')
    expect(chapterBanner(ticks(last))).toContain('RESCUE FAILED')
  })

  it('retains no stray shots while a final rescue is landing', () => {
    const state = ticks(wave(7, 2), 200)
    const captor = getAliens(state.entities).find((a) => a.captive)!
    state.entities = [captor, createTestBullet('late', state.players['bot-2'].x, 25, null, 1)]
    const freed = strike(state, captor, 'bot-2')
    expect(getBullets(freed.entities)).toHaveLength(0)
    expect(ticks(freed, 20).players['bot-2'].lives).toBe(4)
  })

  it('treats a shot on the beam deadline as a kill before capture', () => {
    const locked = ticks(wave(7, 2), 125)
    const captor = getAliens(locked.entities).find((a) => a.beamUntil)!
    const last = ticks(locked, captor.beamUntil! - locked.tick - 1)
    const result = strike(last, captor, 'bot-2')
    expect(result.players['bot-1']).toMatchObject({ alive: true, lives: 4 })
    expect(result.players['bot-2'].rescues).toBeUndefined()
    expect(result.players['bot-2'].interceptions).toBeUndefined()
  })

  it('will not credit an overlapping pilot for saving themselves', () => {
    const raid = ticks(wave(4, 2), 112)
    raid.players['bot-2'].x = raid.players['bot-1'].x
    const diver = getAliens(raid.entities).find((a) => a.flight)!
    expect(strike(raid, diver, 'bot-1').players['bot-1'].interceptions).toBeUndefined()
  })
})

describe('chapter arc', () => {
  /** Ticks at which the formation stepped over the next n ticks. */
  function steps(s: GameState, n: number) {
    const at: number[] = []
    for (let i = 0; i < n; i++) {
      const before = getAliens(s.entities)[0]
      s = ticks(s)
      const after = getAliens(s.entities)[0]
      if (after.x !== before.x || after.y !== before.y) at.push(s.tick)
    }
    return at.slice(1).map((t, i) => t - at[i])
  }

  function thin(s: GameState, left: number) {
    // Keep commander-free back-row aliens, so only the count changes.
    s.entities = getAliens(s.entities)
      .filter((a) => !a.role)
      .slice(0, left)
    return s
  }

  it('keeps a steady march in the opening, however few aliens are left', () => {
    for (const number of [1, 2, 3]) {
      const state = wave(number)
      expect(state.march).toBeUndefined()
      expect(new Set(steps(thin(state, 1), 120))).toEqual(new Set([18]))
    }
  })

  it('quickens from wave four as the fleet thins, without a double step', () => {
    const full = wave(7)
    expect(full.march?.fleet).toBe(55)
    expect(fleetRush(full)).toBe(0)
    const half = fleetRush(thin(wave(7), 27))
    const last = fleetRush(thin(wave(7), 1))
    expect(half).toBeLessThan(last / 3)

    // Thin the fleet right after each step, the worst case for a cadence
    // counted from tick zero, and check no two steps bunch up.
    let state = wave(7)
    const gaps: number[] = []
    let previous: number | undefined
    for (let i = 0; i < 400; i++) {
      const x = getAliens(state.entities).find((a) => !a.role)!.x
      state = ticks(state)
      const moved = getAliens(state.entities).find((a) => !a.role)!.x !== x
      if (!moved) continue
      if (previous !== undefined) gaps.push(state.tick - previous)
      previous = state.tick
      thin(state, Math.max(1, getAliens(state.entities).length - 6))
    }
    const quickest = getScaledConfig(1, 7, DEFAULT_DIFFICULTY, true, last).alienMoveIntervalTicks
    expect(Math.min(...gaps)).toBe(quickest)
    expect(quickest).toBeLessThan(12)
  })

  it('survives a snapshot in the middle of a quickened march', () => {
    const state = ticks(thin(wave(7), 4), 30)
    expect(ticks(snapshot(state), 90)).toStrictEqual(ticks(state, 90))
  })

  it('rebuilds every shelter after a flagship and at no other time', () => {
    for (const [number, repaired] of [
      [5, false],
      [8, true],
    ] as const) {
      const state = wave(number)
      const shelters = getBarriers(buildInitialSimState(DEFAULT_DIFFICULTY, 1, 1).entities)
      for (const seg of shelters[0].segments) seg.health = 0
      state.entities = [...shelters]
      const clear = ticks(state)
      expect(clear.march).toBeUndefined()
      const held = ticks(clear, WIPE_TIMING.EXIT_TICKS)
      const expected = repaired ? createBarrierSegments() : shelters[0].segments
      expect(getBarriers(held.entities)[0].segments).toEqual(expected)
    }
  })

  it('brings another rank of escorts to each later flagship, up to the two that still fit', () => {
    for (const [number, rows] of [
      [8, 2],
      [16, 3],
      [24, 4],
      [32, 4],
    ]) {
      const fleet = getAliens(wave(number, 4).entities).filter((a) => !a.hp)
      expect(fleet).toHaveLength(7 * rows)
      const front = Math.max(...fleet.map((a) => a.row))
      expect(front).toBe(rows + 1)
      expect(fleet.every((a) => a.role === (a.row === front ? 'hunter' : 'escort'))).toBe(true)
      expect(Math.max(...fleet.map((a) => a.y)) + LAYOUT.ALIEN_HEIGHT).toBeLessThan(LAYOUT.BARRIER_Y)
    }
  })

  it('leaves saved matches from before ship-v5 on their original rules', () => {
    const difficulty = structuredClone(DEFAULT_DIFFICULTY)
    delete difficulty.arc
    const old = buildInitialSimState(difficulty, 1, 109)
    old.wave = 8
    old.entities = []
    const state = ticks(old, WIPE_TIMING.HOLD_TICKS + WIPE_TIMING.REVEAL_TICKS)
    expect(state.march).toBeUndefined()
    expect(getAliens(state.entities).flatMap((a) => a.hp ?? [])).toEqual([3, 3, 6, 3, 3])
  })
})
