import { afterEach, expect, it } from 'vitest'
import { formationPose } from '../../../client-core/src/animation/formation'
import { PIXEL_ART } from '../../../client-core/src/sprites/bitmaps'
import { chapterBitmap, CHAPTER_ART } from '../../../client-core/src/sprites/chapter'
import { COLORS } from '../../../client-core/src/sprites/colors'
import { waveBrief, waveTitle } from '../../../shared/chapter'
import { compactSync, decodeCompactSync, packSync } from '../../../shared/sync'
import { createTeamStats } from '../../../shared/team'
import { ALIEN_MOVE_STEP, createAlienFormation, LAYOUT, type AlienEntity, type Flight } from '../../../shared/types'
import { coopBullet, coopState } from '../testing/coopFixture'
import {
  _getFlashStateForTests,
  _getShakeStateForTests,
  buildDrawCommands,
  CELL_H,
  CELL_W,
  resetEffects,
  setReduceMotion,
  type DrawCommand,
} from './canvasRenderer'
import { getBitmapImage, getSpriteImage } from './spriteAtlas'

afterEach(() => {
  setReduceMotion(false)
  resetEffects()
})

function alien(props: Partial<AlienEntity>): AlienEntity {
  return { ...createAlienFormation(1, 1)[0], ...props }
}

function flight(phase: Flight['phase']): Flight {
  return { phase, start: 10, homeX: 30, homeY: 12, fromX: 30, fromY: 12, target: 2, aim: 45, bend: 9 }
}

function find(commands: DrawCommand[], kind: string) {
  return commands.find((c) => 'kind' in c && c.kind === kind)
}

function rects(commands: DrawCommand[], kind: string) {
  return commands.filter((c): c is Extract<DrawCommand, { type: 'rect' }> => c.type === 'rect' && c.kind === kind)
}

it('uses both shared poses for every role, with separate atlas entries and unchanged classic art', () => {
  for (const role of Object.keys(CHAPTER_ART) as (keyof typeof CHAPTER_ART)[]) {
    for (const x of [LAYOUT.ALIEN_MIN_X, LAYOUT.ALIEN_MIN_X + ALIEN_MOVE_STEP]) {
      const enemy = alien({ role, x })
      const state = coopState(2, { entities: [enemy] })
      const pose = formationPose(state.entities)
      const sprite = buildDrawCommands(state, null).find((c) => c.type === 'sprite')!
      expect(sprite.pixels).toBe(chapterBitmap(enemy, pose))
      expect(sprite).toMatchObject({ x: x * CELL_W, y: enemy.y * CELL_H, width: 56, height: 32 })
      const image = getBitmapImage(sprite.pixels, '#ffffff', '#888888')
      expect(image).toBeTruthy()
      expect(image).toBe(getSpriteImage(role, pose, '#ffffff', '#888888'))
    }
  }
  const plain = alien({})
  const state = coopState(2, { entities: [plain] })
  const sprite = buildDrawCommands(state, null).find((c) => c.type === 'sprite')!
  expect(sprite.pixels).toBe(PIXEL_ART[plain.type][formationPose(state.entities)])
})

it('samples debris from the last visible chapter mask and colours', () => {
  const state = coopState(2, { tick: 50, entities: [alien({ role: 'shard' })] })
  const sprite = buildDrawCommands(state, null).find((c) => c.type === 'sprite')!
  const dead = buildDrawCommands({ ...state, tick: 51, entities: [] }, null, state)
  const debris = rects(dead, 'explosion-debris')
  expect(debris.length).toBeGreaterThan(0)
  for (const piece of debris) {
    const row = (piece.y - sprite.y) / piece.height
    expect(sprite.pixels[row][(piece.x - sprite.x) / piece.width]).toBe(1)
    expect(piece.fill).toBe(row < 4 ? sprite.gradientColors!.bright : sprite.gradientColors!.dark)
  }
})

it('places warning arrows between rows, then keeps the diver above cover and below live shots', () => {
  const enemy = alien({ role: 'hunter', x: 30, y: 12, flight: flight('warning') })
  const state = coopState(2, { tick: 12, entities: [enemy] })
  const warnings = rects(buildDrawCommands(state, null, null, 0.38), 'dive-warning')
  expect(warnings.length).toBeGreaterThan(0)
  for (const mark of warnings) {
    expect(mark.y).toBeGreaterThanOrEqual((enemy.y + LAYOUT.ALIEN_HEIGHT) * CELL_H)
    expect(mark.y + mark.height).toBeLessThanOrEqual((enemy.y + LAYOUT.ALIEN_ROW_SPACING) * CELL_H)
  }
  enemy.flight = flight('dive')
  enemy.y = LAYOUT.BARRIER_Y
  state.entities.push(
    { kind: 'barrier', id: 'b', x: 30, segments: [{ health: 4, offsetX: 0, offsetY: 0 }] },
    coopBullet(2, { ownerId: null, dy: 1, x: 30, y: enemy.y }),
  )
  const commands = buildDrawCommands(state, null)
  expect(find(commands, 'dive-warning')).toBeUndefined()
  const diver = commands.findIndex(
    (c) => c.type === 'sprite' && c.pixels === chapterBitmap(enemy, formationPose([enemy])),
  )
  expect(diver).toBeGreaterThan(commands.indexOf(find(commands, 'barrier-segment')!))
  expect(diver).toBeLessThan(commands.indexOf(find(commands, 'bullet-enemy-core')!))
})

it('bounds the active beam to the captor lane, including on packed rejoin and reduced motion', () => {
  setReduceMotion(true)
  const enemy = alien({ role: 'captor', flight: flight('dive'), x: 45, y: 21, beamUntil: 81 })
  const state = coopState(2, { tick: 72, entities: [enemy] })
  const joined = decodeCompactSync(JSON.parse(JSON.stringify(packSync(compactSync(state)))), state)
  const cues = (tick: number) =>
    buildDrawCommands({ ...joined, tick }, null, null, 0.38).filter(
      (c) => 'kind' in c && c.kind?.startsWith('tractor-'),
    )
  const first = cues(72)
  const [beam] = rects(first, 'tractor-beam')
  expect(beam.width).toBe(7 * CELL_W)
  expect(beam.x + beam.width / 2).toBe((enemy.x + 3.5) * CELL_W)
  expect(beam.y).toBe((enemy.y + LAYOUT.ALIEN_HEIGHT) * CELL_H)
  expect(beam.y + beam.height).toBe(LAYOUT.PLAYER_Y * CELL_H)
  expect(rects(cues(80), 'tractor-scan')).toEqual(rects(first, 'tractor-scan'))
  expect(rects(cues(45), 'tractor-time')).toHaveLength(5)
  expect(rects(first, 'tractor-time')).toHaveLength(2)
  expect(rects(cues(80), 'tractor-time')).toHaveLength(1)
  expect(cues(81)).toEqual([])
})

it('shows a tethered captive, falling ship and restored controls without a false death or respawn timer', () => {
  const prev = coopState(2, { tick: 10 })
  const captor = alien({ role: 'captor', captive: 2, flight: flight('return'), y: 21 })
  const state = coopState(2, { tick: 11, entities: [captor] })
  const p = state.players['player-2']
  p.alive = false
  p.captured = true
  const captured = buildDrawCommands(state, p.id, prev, 0.38)
  expect(find(captured, 'explosion-fireball')).toBeUndefined()
  expect(find(captured, 'captive-tether')).toMatchObject({ y: (captor.y + LAYOUT.ALIEN_HEIGHT) * CELL_H })
  expect(find(captured, 'player-captive')).toMatchObject({ color: COLORS.player[2], width: 28 })
  expect(find(captured, 'player-captured-label')).toMatchObject({ text: 'CAPTURED' })
  const freed = {
    ...state,
    tick: 12,
    entities: [],
    players: { ...state.players, [p.id]: { ...p, captured: false, rescueY: 23, respawnAtTick: 20 } },
  }
  const falling = buildDrawCommands(freed, p.id, state, 0.38)
  expect(find(falling, 'player-returning')).toMatchObject({
    x: (p.x - 3) * CELL_W,
    y: 23 * CELL_H,
    color: COLORS.player[2],
  })
  expect(find(falling, 'player-returning-label')).toMatchObject({ text: 'RETURNING' })
  expect(find(falling, 'player-captive')).toBeUndefined()
  for (const frame of [captured, falling]) {
    expect(find(frame, 'player-respawn-label')).toBeUndefined()
    expect(find(frame, 'player-local-marker')).toBeUndefined()
    expect(rects(frame, 'player-cockpit')).toHaveLength(1)
  }
  const landed = buildDrawCommands({ ...prev, tick: 20 }, p.id, freed)
  expect(find(landed, 'player-local-marker')).toBeDefined()
  expect(find(landed, 'player-returning')).toBeUndefined()
})

it.each([
  { captured: true },
  { rescueY: 22 },
])('suppresses death feedback during %o even across a missed sync', (status) => {
  const prev = coopState(2, { tick: 10, lives: 3 })
  const state = coopState(2, { tick: 14, lives: 2 })
  const local = state.players['player-2']
  // Deliberately change both counters so the shared damage detector would
  // normally fire for either a local player or a spectator.
  Object.assign(local, status, { alive: false, lives: 2 })
  for (const id of [local.id, null]) {
    resetEffects()
    const commands = buildDrawCommands(state, id, prev)
    expect(_getFlashStateForTests().ticks).toBe(0)
    expect(_getShakeStateForTests().ticks).toBe(0)
    expect(commands.some((c) => 'kind' in c && c.kind?.startsWith('explosion-'))).toBe(false)
  }
  // A genuine death after landing must still produce both effects.
  const landed = coopState(2, { tick: 30 })
  buildDrawCommands(landed, local.id, state)
  const lost = coopState(2, { tick: 31 })
  Object.assign(lost.players[local.id], { alive: false, lives: 2 })
  expect(find(buildDrawCommands(lost, local.id, landed), 'explosion-fireball')).toBeDefined()
  expect(_getFlashStateForTests().ticks).toBeGreaterThan(0)
})

it('counts armour on each surviving flagship section', () => {
  const state = coopState(2, {
    entities: [
      alien({ id: 'wing', role: 'wing', x: 50, hp: 2 }),
      alien({ id: 'core', role: 'core', x: 57, hp: 6 }),
      alien({ id: 'lost', role: 'wing', x: 64, hp: 1, alive: false }),
    ],
  })
  const pips = rects(buildDrawCommands(state, null), 'flagship-hp')
  expect(pips.filter((p) => p.x < 57 * CELL_W)).toHaveLength(2)
  expect(pips.filter((p) => p.x >= 57 * CELL_W && p.x + p.width <= 64 * CELL_W)).toHaveLength(6)
  expect(pips).toHaveLength(8)
})

it('shares heavier armour between the pips, so the row empties steadily to the last hit', () => {
  const count = (hp: number) =>
    rects(
      buildDrawCommands(coopState(2, { entities: [alien({ id: 'core', role: 'core', x: 57, hp, maxHp: 30 })] }), null),
      'flagship-hp',
    ).length
  expect([30, 26, 25, 13, 2, 1].map(count)).toEqual([6, 6, 5, 3, 1, 1])
})

it('pulses under the last standing teammate only, with a static cue for reduced motion', () => {
  const state = coopState(2, { teamStats: createTeamStats() })
  const p = state.players['player-1']
  p.alive = false
  const pulse = (tick: number) => find(buildDrawCommands({ ...state, tick }, p.id), 'last-stand-pulse')
  expect(pulse(1)).toBeUndefined()
  p.lives = 0
  expect(pulse(2)).toMatchObject({ cx: (state.players['player-2'].x + 0.5) * CELL_W })
  expect(pulse(3)).not.toEqual(pulse(4))
  setReduceMotion(true)
  expect(pulse(5)).toEqual(pulse(6))
  p.rejoinUntil = 123
  expect(pulse(7)).toBeUndefined()
})

it.each(['wipe_hold', 'wipe_reveal'] as const)('frames every title and hint inside the phone board at %s', (status) => {
  for (let wave = 1; wave <= 9; wave++) {
    const state = coopState(4, { status, wipeWaveNumber: wave })
    const commands = buildDrawCommands(state, null, null, 0.38)
    const [frame] = rects(commands, 'wave-announce-border')
    expect(frame.x).toBeGreaterThan(0)
    expect(frame.x + frame.width).toBeLessThan(960)
    const title = find(commands, 'wave-title')
    const brief = find(commands, 'wave-brief')
    if (title?.type !== 'text' || brief?.type !== 'text') throw new Error('Missing chapter briefing')
    expect(title).toMatchObject({ text: waveTitle(wave), centered: true, x: 480 })
    expect(brief).toMatchObject({ text: waveBrief(wave), centered: true, x: 480 })
    for (const line of [title, brief]) {
      expect(line.maxWidth).toBeLessThan(frame.width)
      expect(line.y).toBeGreaterThan(frame.y)
      expect(line.y).toBeLessThan(frame.y + frame.height)
    }
    expect(title.y).toBeLessThan(288)
    expect(brief.y).toBeGreaterThan(288)
  }
})

it('closes the dive brackets inside the board at both edges and clears them on return', () => {
  setReduceMotion(true)
  for (const aim of [0, 113]) {
    const enemy = alien({ role: 'hunter', flight: { ...flight('dive'), aim } })
    const frame = (tick: number) => buildDrawCommands(coopState(2, { tick, entities: [enemy] }), null, null, 0.38)
    expect(find(frame(36), 'dive-lock')).toBeUndefined()
    const open = frame(37)
    expect(rects(open, 'dive-bracket').map((r) => r.x)).toEqual([aim * CELL_W, (aim + 7) * CELL_W - 5])
    const width = (commands: DrawCommand[]) => rects(commands, 'dive-lock').reduce((sum, r) => sum + r.width, 0)
    expect(width(open)).toBeLessThan(7 * CELL_W)
    expect(width(frame(51))).toBe(7 * CELL_W)
    enemy.flight = flight('return')
    expect(find(frame(52), 'dive-bracket')).toBeUndefined()
  }
})

it('keeps all five hull sections in the atlas and aligns charged ports to exact cells', () => {
  const fleet = Array.from({ length: 5 }, (_, col) =>
    alien({ role: col === 2 ? 'core' : 'wing', hp: 2, id: String(col), col, x: 30 + 7 * col }),
  )
  const state = coopState(2, {
    tick: 40,
    wave: 8,
    entities: fleet,
    alienShootingDisabled: false,
    chapter: { started: 0, salvo: { at: 54, fan: false, outer: false } },
  })
  for (const pose of ['a', 'b'] as const) {
    const parts = fleet.map((part) => chapterBitmap(part, pose)!)
    expect(new Set(parts).size).toBe(5)
    for (const part of parts) expect(getBitmapImage(part, '#ffffff', '#888888')).toBeTruthy()
    for (const row of [3, 4])
      expect(parts.flatMap((part) => part[row])).toEqual(parts.flatMap((part) => part[row]).reverse())
  }
  const ports = () =>
    rects(buildDrawCommands(state, null), 'flagship-charge')
      .filter((r) => r.width === 20)
      .map((r) => (r.x + r.width / 2) / CELL_W)
  expect(ports()).toEqual([40.5, 47.5, 54.5])
  state.chapter!.salvo = { at: 54, fan: true, outer: true }
  fleet[0].alive = false
  expect(ports()).toEqual([44.5, 47.5, 50.5, 61.5])
  state.tick = 54
  expect(ports()).toEqual([])
})

it('limits an armour hit to one section, honours reduced motion and marks the chapter finale', () => {
  const state = coopState(2, {
    tick: 50,
    entities: [alien({ role: 'core', hp: 4, hitTick: 50 }), alien({ role: 'wing', id: 'wing', hp: 2 })],
  })
  const colors = (tick: number) =>
    buildDrawCommands({ ...state, tick }, null)
      .filter((c) => c.type === 'sprite')
      .map((c) => c.gradientColors?.bright)
  expect(colors(51)[0]).toBe('#ffffff')
  expect(colors(51)[1]).not.toBe('#ffffff')
  expect(colors(54)[0]).not.toBe('#ffffff')
  setReduceMotion(true)
  expect(colors(51)[0]).not.toBe('#ffffff')
  for (const [wave, text] of [
    [8, 'WAVE CLEARED!'],
    [9, 'CHAPTER 1 CLEAR!'],
    [17, 'CHAPTER 2 CLEAR!'],
  ] as const) {
    const exit = buildDrawCommands({ ...state, wave, status: 'wipe_exit', wipeTicksRemaining: 25 }, null, null, 0.38)
    expect(find(exit, 'wave-flash-cleared')).toMatchObject({ text })
  }
})
