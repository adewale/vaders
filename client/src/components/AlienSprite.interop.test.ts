import { expect, test } from 'bun:test'
import { formationPose, didFormationStep } from '../../../client-core/src/animation/formation'
import { PIXEL_ART } from '../../../client-core/src/sprites/bitmaps'
import { CHAPTER_ART, chapterBitmap, WING_ART } from '../../../client-core/src/sprites/chapter'
import { compactSync, decodeCompactSync, packSync } from '../../../shared/sync'
import { ALIEN_MOVE_STEP, DEFAULT_DIFFICULTY, getAliens, type AlienEntity, type GameState } from '../../../shared/types'
import { gameReducer } from '../../../worker/src/game/reducer'
import { buildInitialSimState } from '../../../worker/src/sim/runner'
import { createTestBullet } from '../../../worker/src/test-utils'
import { ASCII_SPRITES } from '../sprites'
import { alienFrame } from './AlienSprite'

function tick(state: GameState) {
  return gameReducer(state, { type: 'TICK' }).state
}

// Let the reducer assign the real roles, classic fallback types and formation slots.
function reveal(wave: number) {
  const hold = buildInitialSimState(DEFAULT_DIFFICULTY, 1, 1)
  const state = tick({ ...hold, wave, wipeWaveNumber: wave, wipeTicksRemaining: 1 })
  expect(state.status).toBe('wipe_reveal')
  return state
}

function packedTick(state: GameState, joined: GameState) {
  return decodeCompactSync(JSON.parse(JSON.stringify(packSync(compactSync(state)))), joined)
}

// Read Unicode dots independently of the terminal encoder. The browser atlas
// looks up the original array by reference, while Braille must preserve every bit.
const dots = [
  [0, 3],
  [1, 4],
  [2, 5],
  [6, 7],
]

function checkMask(alien: AlienEntity, pose: 'a' | 'b', expected: number[][]) {
  const mask = chapterBitmap(alien, pose) ?? PIXEL_ART[alien.type][pose]
  expect(mask, `${alien.role ?? alien.type} col ${alien.col}, pose ${pose}`).toBe(expected)
  const lines = alienFrame(alien, pose, true)
  expect(lines.join('')).toMatch(/^[\u2800-\u28ff]+$/)
  const pixels = lines.flatMap((line) =>
    dots.map((bits) => [...line].flatMap((cell) => bits.map((bit) => (cell.charCodeAt(0) >> bit) & 1))),
  )
  expect(pixels).toEqual(expected)
}

const sections = [CHAPTER_ART.wing, WING_ART.port, CHAPTER_ART.core, WING_ART.starboard, WING_ART.tip]

test('packed ticks after reveal rejoins keep every role mask, including newly spawned shards', () => {
  const seen = new Set<string>()
  for (let wave = 3; wave <= 9; wave++) {
    const start = reveal(wave)
    const joined: GameState = JSON.parse(JSON.stringify(start))
    const playing = tick({ ...start, wipeTicksRemaining: 1 })
    const splitter = getAliens(playing.entities).find((a) => a.role === 'splitter')
    if (splitter) playing.entities.push(createTestBullet('hit', splitter.x + 3, splitter.y + 1, 'bot-1', -1))
    const server = tick(playing)
    const received = getAliens(packedTick(server, joined).entities)
    if (wave === 3 || wave === 9) expect(received.every((a) => !a.role)).toBe(true)
    for (const source of getAliens(server.entities)) {
      const key = source.role ?? source.type
      if (seen.has(key)) continue
      seen.add(key)
      const alien = received.find((a) => a.id === source.id)!
      expect(alien.type).toBe(source.type)
      const art =
        source.role === 'wing' ? sections[source.col] : source.role ? CHAPTER_ART[source.role] : PIXEL_ART[source.type]
      for (const pose of ['a', 'b'] as const) {
        checkMask(alien, pose, art[pose])
      }
    }
  }
  expect([...seen].sort()).toEqual(['squid', 'crab', 'octopus', ...Object.keys(CHAPTER_ART)].sort())
})

test('an unfamiliar role falls back to the classic type in both terminal modes and the shared bitmap lookup', () => {
  const joined = reveal(4)
  const packed = packSync(compactSync(joined))
  // A newer server can send an extended object alongside classic v1 tuples.
  const wire = JSON.stringify(packed, (key, value) => (key === 'role' ? 'future-role' : value))
  const received = decodeCompactSync(JSON.parse(wire), joined)
  const unknown = getAliens(received.entities).find((a) => a.role)!
  expect(unknown).toMatchObject({ role: 'future-role' })
  for (const pose of ['a', 'b'] as const) {
    checkMask(unknown, pose, PIXEL_ART[unknown.type][pose])
    expect(alienFrame(unknown, pose, false)).toBe(ASCII_SPRITES.alien[unknown.type][pose])
  }
})

test('a damaged flagship retains its original sections when the leading wing disappears', () => {
  const joined = reveal(8)
  const hull = getAliens(joined.entities).filter((a) => a.role === 'wing' || a.role === 'core')
  expect(hull.map((a) => a.col)).toEqual([0, 1, 2, 3, 4])
  const first = formationPose(hull)
  const ascii = hull.map((a) => alienFrame(a, first, false).join(''))
  expect(new Set(ascii).size).toBe(5)
  for (const a of hull) checkMask(a, first, sections[a.col][first])

  const playing = tick({ ...joined, wipeTicksRemaining: 1 })
  for (const step of [0, ALIEN_MOVE_STEP]) {
    const survivors = hull.slice(1).map((a) => ({ ...a, entering: false, x: a.x + step }))
    const state = packedTick({ ...playing, entities: survivors }, joined)
    const next = formationPose(state.entities)
    expect(next === first).toBe(step === 0)
    const parts = getAliens(state.entities)
    expect(parts.map((a) => a.col)).toEqual([1, 2, 3, 4])
    for (const a of parts) {
      checkMask(a, next, sections[a.col][next])
      if (a.role === 'wing') expect(alienFrame(a, next, false).join('')).toBe(ascii[a.col])
    }
  }
})

test('losing the final flagship section does not animate or sound a march for stationary escorts', () => {
  const start = tick({ ...reveal(8), wipeTicksRemaining: 1 })
  const escorts = getAliens(start.entities).filter((a) => a.role === 'escort' || a.role === 'hunter')
  expect(escorts.length).toBe(14)
  const after = { ...start, tick: start.tick + 1, entities: escorts }
  for (const ship of getAliens(start.entities)) expect(formationPose([ship])).toBe(formationPose(escorts))
  expect(didFormationStep(start, after)).toBe(false)
  const moved = escorts.map((a) => ({ ...a, x: a.x + ALIEN_MOVE_STEP }))
  expect(didFormationStep(start, { ...after, entities: moved })).toBe(true)
})
