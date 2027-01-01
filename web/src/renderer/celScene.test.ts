import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { compactSync, decodeCompactSync, packSync } from '../../../shared/sync'
import { createAlienFormation, createBarrierSegments, LAYOUT, type GameState } from '../../../shared/types'
import { coopBullet, coopState } from '../testing/coopFixture'
import { buildDrawCommands, CELL_H, CELL_W, resetEffects, setReduceMotion } from './canvasRenderer'
import * as actors from './celActors'
import { CEL_CHIPS } from './celHudArt'
import { PIXEL_ART } from '../../../client-core/src/sprites/bitmaps'

beforeEach(() => {
  vi.spyOn(actors, 'celActorsReady').mockReturnValue(true)
})
afterEach(() => {
  resetEffects()
  setReduceMotion(false)
  vi.restoreAllMocks()
})

const draw = (state: GameState, before?: GameState) => buildDrawCommands(state, 'player-2', before, 0.6, 0.25, 'cel')

it('keeps authoritative ship footprints, the full beam lane, overlapping badges and shield timing in all wire formats', () => {
  const [ship] = createAlienFormation(1, 1)
  const state = coopState(4, {
    tick: 133,
    wave: 7,
    entities: [
      { ...ship, role: 'captor', x: 34, y: 21, beamUntil: 149 },
      { kind: 'barrier', id: 'wall', x: 52, segments: createBarrierSegments() },
      coopBullet(3, { id: 'p3' }),
    ],
  })
  state.players['player-1'].x = state.players['player-2'].x
  state.players['player-2'].invulnerableUntilTick = 153
  const original = JSON.stringify(state)
  const classic = buildDrawCommands(state, 'player-2', null, 0.6)
  const bounds = (commands: typeof classic) =>
    commands
      .filter((c) => c.type === 'sprite' && !c.kind)
      .map((c) => c.type === 'sprite' && [c.x, c.y, c.width, c.height])
  const frame = draw(state)
  expect(bounds(frame)).toEqual(bounds(classic))
  expect(frame).toContainEqual({
    type: 'cel',
    kind: 'beam',
    x: 34 * CELL_W,
    y: 23 * CELL_H,
    width: LAYOUT.ALIEN_WIDTH * CELL_W,
    height: (LAYOUT.PLAYER_Y - 23) * CELL_H,
    tick: state.tick,
  })
  expect(frame.filter((c) => 'kind' in c && c.kind === 'player-overlap-number')).toHaveLength(2)
  for (const kind of ['player-local-marker', 'player-shield-label', 'tractor-time', 'bunkers']) {
    expect(frame.some((c) => 'kind' in c && c.kind === kind)).toBe(true)
  }
  expect(frame).toContainEqual(expect.objectContaining({ type: 'cel', kind: 'hud', local: 'player-2', small: true }))
  expect(JSON.stringify(state)).toBe(original)
  for (const snapshot of [compactSync(state), packSync(compactSync(state))]) {
    resetEffects()
    const decoded = draw(decodeCompactSync(JSON.parse(JSON.stringify(snapshot)), state))
    // Some fields that are omitted on the wire have defaults on decode.
    const visual = (commands: typeof frame) =>
      commands.map((c) => {
        if (c.type === 'cel' && (c.kind === 'hud' || c.kind === 'bunkers')) {
          return { ...c, state: [c.state.score, c.state.wave, c.state.entities, c.state.players] }
        }
        return c
      })
    expect(visual(decoded)).toEqual(visual(frame))
  }
})

it('interpolates shots with the existing clock and keeps hostile heads above the explosion', () => {
  const [target] = createAlienFormation(1, 1)
  const shot = coopBullet(2, { id: 'ab_49_e_6_-3', ownerId: null, dy: 1, y: 16 })
  const before = coopState(2, { wave: 8, tick: 50, entities: [{ ...target, role: 'core' }, shot] })
  const state = {
    ...before,
    tick: 51,
    entities: [{ ...shot, y: 18 }, { ...shot, id: 'ab_49_e_17', x: 23 }, coopBullet(2), coopBullet(1)],
  }
  const frame = draw(state, before)
  const bursts = frame.filter((c) => c.type === 'cel' && c.kind === 'burst')
  expect(bursts).toHaveLength(1)
  const index = frame.findIndex((c) => c.type === 'cel' && c.kind === 'bolt' && c.tint === null)
  expect(frame[index]).toMatchObject({ heavy: true, y: expect.closeTo(17.35 * CELL_H), small: true })
  expect(index).toBeGreaterThan(frame.indexOf(bursts[0]))
  expect(frame).toContainEqual(expect.objectContaining({ kind: 'bolt', tint: null, heavy: false, x: 23.5 * CELL_W }))
  const shots = frame.flatMap((c) => (c.type === 'cel' && c.kind === 'bolt' && c.tint ? [c.tint] : []))
  expect(new Set(shots).size).toBe(2)
  expect(draw(state, before).filter((c) => c.type === 'cel' && c.kind === 'burst')).toEqual(bursts)
  expect(draw({ ...state, tick: 1 }).some((c) => c.type === 'cel' && c.kind === 'burst')).toBe(false)
})

it('draws enemy fire at one speed although the server rests it one tick in five', () => {
  let y = 10
  let previous: GameState | undefined
  const seen: number[] = []
  for (let tick = 100; tick < 115; tick++) {
    if (tick % 5) y++
    const shot = coopBullet(2, { id: 'ab_7', ownerId: null, dy: 1, y })
    const state = coopState(2, { tick, entities: [shot] })
    if (previous) {
      const bolt = draw(state, previous).find((c) => c.type === 'cel' && c.kind === 'bolt') as { y: number }
      seen.push(bolt.y)
      // Never more than half a cell from the shot that hits.
      expect(Math.abs(bolt.y / CELL_H - 0.5 - y)).toBeLessThan(1.21)
    }
    previous = state
  }
  for (const [i, at] of seen.slice(1).entries()) expect(at - seen[i]).toBeCloseTo(0.8 * CELL_H)
})

it('keeps the old sky through wave exit and changes it behind the wipe, with a static reduced-motion version', () => {
  const state = coopState(2, { status: 'wipe_exit', wave: 9, wipeWaveNumber: 9, wipeTicksRemaining: 4, tick: 201 })
  const exit = draw(state)
  expect(exit[1]).toMatchObject({ kind: 'sky', wave: 8 })
  expect(exit.at(-1)).toMatchObject({ kind: 'wipe', progress: 0.5 })
  const hold = draw({ ...state, status: 'wipe_hold', wipeTicksRemaining: 45, tick: 205 })
  expect(hold[1]).toMatchObject({ kind: 'sky', wave: 9 })
  expect(hold.at(-1)).toMatchObject({ kind: 'wipe', progress: 1 })
  setReduceMotion(true)
  const still = draw({ ...state, status: 'wipe_hold', wipeTicksRemaining: 45, tick: 205 })
  expect(still[1]).toMatchObject({ kind: 'sky', tick: 0 })
  expect(still.at(-1)).toMatchObject({ kind: 'announce', wave: 9, tick: 0 })
})

it('sweeps the wave title in and has it off the board before play starts', () => {
  const state = coopState(2, { wave: 2, wipeWaveNumber: 2, tick: 205 })
  const away = (status: GameState['status'], wipeTicksRemaining: number, t: number) =>
    buildDrawCommands({ ...state, status, wipeTicksRemaining }, 'player-2', undefined, 1, t, 'cel').find(
      (c) => c.type === 'cel' && c.kind === 'announce',
    )
  expect(away('wipe_hold', 45, 0)).toMatchObject({ away: -1 })
  expect(away('wipe_hold', 20, 0.5)).toMatchObject({ away: -0 })
  expect(away('wipe_reveal', 45, 0)).toMatchObject({ away: 0 })
  expect(away('wipe_reveal', 5, 1)).toMatchObject({ away: 0.5 })
  expect(away('wipe_reveal', 1, 1)).toMatchObject({ away: 1 })
})

it('can play while the sheet is unavailable and upgrade on the next paint without a server update', () => {
  const state = coopState(2, { wave: 1, entities: createAlienFormation(1, 1) })
  const sprite = () => draw(state).find((c) => c.type === 'sprite')
  vi.mocked(actors.celActorsReady).mockReturnValue(false)
  expect(sprite()?.pixels).toBeDefined()
  expect(sprite()?.celActor).toBeUndefined()
  vi.mocked(actors.celActorsReady).mockReturnValue(true)
  expect(sprite()?.celActor).toBeDefined()
  expect(buildDrawCommands(state, null).some((c) => c.type === 'cel')).toBe(false)
})

it('only surrounds a shared hull with a shield if the local ship is protected', () => {
  const state = coopState(2, { tick: 50 })
  state.players['player-1'].invulnerableUntilTick = 100
  state.players['player-2'].x = state.players['player-1'].x
  const remote = draw(state)
  expect(remote.some((c) => c.type === 'cel' && c.kind === 'bubble')).toBe(false)
  expect(remote).toContainEqual(expect.objectContaining({ kind: 'player-overlap-number', rim: '#abfaff' }))
  state.players['player-2'].invulnerableUntilTick = 75
  expect(draw(state).filter((c) => c.type === 'cel' && c.kind === 'bubble')).toHaveLength(1)
})

it('banks divers only before they commit to a lane and retains their lock in reduced motion', () => {
  const [ship] = createAlienFormation(1, 1)
  const state = coopState(2, {
    wave: 5,
    tick: 36,
    entities: [
      {
        ...ship,
        role: 'hunter',
        flight: { phase: 'dive', start: 6, homeX: 15, homeY: 12, fromX: 15, fromY: 12, target: 2, aim: 62, bend: 8 },
      },
    ],
  })
  const enemy = () => draw(state).find((c) => c.type === 'sprite')
  expect(enemy()?.bank).toBeGreaterThan(0)
  state.tick = 50
  expect(enemy()?.bank).toBe(0)
  setReduceMotion(true)
  const frame = draw(state)
  expect(frame.some((c) => c.type === 'cel' && c.kind === 'wake')).toBe(false)
  expect(frame.some((c) => 'kind' in c && c.kind === 'dive-lock')).toBe(true)
})

it('drifts the painted sky between snapshots and freezes it for reduced motion', () => {
  const state = coopState(2, { tick: 42, wave: 5 })
  const sky = () => draw(state).find((c) => c.type === 'cel' && c.kind === 'sky')
  expect(sky()).toMatchObject({ tick: 42.25 })
  setReduceMotion(true)
  expect(sky()).toMatchObject({ tick: 0 })
})

it('keeps one steady score line on desktop, and lets the saucer cross in front of the larger phone figures', () => {
  const saucer = { kind: 'ufo' as const, id: 'u', x: 30, y: 1, alive: true, direction: 1 as const, points: 100 }
  const state = coopState(2, { entities: [] })
  const hud = (s: GameState, scale: number) => {
    const frame = buildDrawCommands(s, 'player-1', null, scale, 0, 'cel')
    const at = frame.findIndex((c) => c.type === 'cel' && c.kind === 'hud')
    return {
      command: { ...frame[at], state: null },
      at,
      ship: frame.findIndex((c) => c.type === 'sprite' && c.y === 16),
    }
  }
  for (const scale of [1.5, 0.5]) {
    const clear = hud(state, scale)
    const passing = hud({ ...state, entities: [saucer] }, scale)
    expect(passing.command).toEqual(clear.command)
    expect(passing.ship).toBeGreaterThan(-1)
    expect(passing.at > passing.ship).toBe(scale > 1)
  }
})

it('rings each covered ship in its own colour and never moves a hull to do it', () => {
  const state = coopState(4)
  const pilots = Object.values(state.players)
  const halos = (xs: number[]) => {
    pilots.forEach((p, i) => {
      p.x = xs[i]
    })
    const hulls = draw(state).filter((c) => c.type === 'sprite' && c.pixels === PIXEL_ART.player)
    expect(hulls).toHaveLength(4)
    return hulls.map((c) => (c.type === 'sprite' ? { x: c.x / CELL_W + 3, ...c.halo } : undefined))
  }
  expect(halos([10, 30, 50, 70]).every((h) => h?.width === undefined)).toBe(true)
  // Drawn 1, 3, 4, then the local ship 2 on top. The deeper the wider.
  const pile = halos([40, 40, 40, 40])
  expect(pile.map((h) => h?.x)).toEqual([40, 40, 40, 40])
  expect(pile.map((h) => h?.color)).toEqual([CEL_CHIPS[1][0], CEL_CHIPS[3][0], CEL_CHIPS[4][0], undefined])
  const widths = pile.slice(0, 3).map((h) => h?.width ?? 0)
  expect(widths[0]).toBeGreaterThan(widths[1])
  expect(widths[1]).toBeGreaterThan(widths[2])
  // Contact starts thin, so a ship passing by doesn't flash.
  expect(halos([46.9, 40, 80, 100])[0]?.width).toBeLessThan(0.3)
})

it('shares the top hull between ships parked together, but not with one flying through', () => {
  const at = (xs: number[]) => {
    const state = coopState(4)
    Object.values(state.players).forEach((p, i) => {
      p.x = xs[i]
    })
    return state
  }
  const crews = (now: number[], before: number[]) =>
    buildDrawCommands(at(now), 'player-2', at(before), 1, 0.5, 'cel').flatMap((c) =>
      c.type === 'sprite' && c.pixels === PIXEL_ART.player ? [c.crew?.length ?? 0] : [],
    )
  expect(crews([40, 40, 40, 40], [40, 40, 40, 40])).toEqual([0, 0, 0, 4])
  expect(crews([20, 40, 40, 80], [20, 40, 40, 80])).toEqual([0, 0, 0, 2])
  expect(crews([20, 40, 40, 80], [20, 39, 41, 80])).toEqual([0, 0, 0, 0])
})

it('replaces the ordinary kill with one anchored impact in either style, even without the previous frame', () => {
  const [alien] = createAlienFormation(1, 1)
  const before = coopState(2, {
    tick: 70,
    entities: [alien, { kind: 'ufo', id: 'passing', x: 10, y: 1, direction: 1, alive: true, points: 100 }],
  })
  const hit = { id: alien.id, x: 34, y: 14, tick: 71 }
  const exit = coopState(2, {
    status: 'wipe_exit',
    wave: 2,
    wipeTicksRemaining: 45,
    tick: 71,
    finalHit: hit,
    entities: [],
  })
  for (const style of ['classic', 'cel'] as const) {
    resetEffects()
    setReduceMotion(false)
    const frame = (age: number) =>
      buildDrawCommands(
        { ...exit, tick: 71 + age, wipeTicksRemaining: 45 - age },
        null,
        age ? null : before,
        0.45,
        0.5,
        style,
      )
    const kinds = (n: number) => frame(n).flatMap((c) => ('kind' in c ? [c.kind] : []))
    const first = frame(0)
    if (style === 'classic') expect(first).toContainEqual(expect.objectContaining({ kind: 'hud-wave', text: 'WAVE 1' }))
    else expect(first[1]).toMatchObject({ kind: 'sky', wave: 1 })
    const ring = first.find((c) => c.type === 'radial' && c.kind === 'final-hit-ring')
    expect(ring).toMatchObject({ cx: 37.5 * CELL_W, cy: 15 * CELL_H })
    expect(first.filter((c) => c.type === 'cel' && c.kind === 'burst')).toHaveLength(style === 'cel' ? 1 : 0)
    if (style === 'cel') expect(first).toContainEqual(expect.objectContaining({ kind: 'burst', radius: 140 }))
    else expect(kinds(3)).toContain('explosion-debris')
    const title = style === 'cel' ? 'clear' : 'wave-flash-cleared'
    const ringAt = (n: number) => frame(n).find((c) => c.type === 'radial' && c.kind === 'final-hit-ring')
    const inFlight = ringAt(3)
    expect(inFlight).toBeDefined()
    for (const sync of [compactSync(exit), packSync(compactSync(exit))]) {
      resetEffects()
      const joined = decodeCompactSync(JSON.parse(JSON.stringify(sync)), exit)
      const frame = buildDrawCommands({ ...joined, tick: 74, wipeTicksRemaining: 42 }, null, null, 1, 0.5, style)
      expect(frame.find((c) => c.type === 'radial' && c.kind === 'final-hit-ring')).toEqual(inFlight)
    }
    expect(kinds(3)).not.toContain(title)
    expect(kinds(6)).toContain(title)
    expect(kinds(20)).not.toContain('final-hit-ring')
    resetEffects()
    setReduceMotion(true)
    const still = kinds(1)
    expect(still).toContain('final-hit-core')
    for (const k of ['burst', 'final-hit-ring', 'final-hit-spark', 'glint']) expect(still).not.toContain(k)
    expect(kinds(6)).toContain(title)
  }
})
