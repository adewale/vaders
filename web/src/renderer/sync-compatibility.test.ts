import { expect, it } from 'vitest'
import { compactSync, decodeCompactSync, packSync } from '../../../shared/sync'
import { createAlienFormation, createBarrierSegments, type GameState } from '../../../shared/types'
import { coopBullet, coopState } from '../testing/coopFixture'
import { buildDrawCommands, resetEffects } from './canvasRenderer'

it('draws the same four-player frame from full, legacy compact and packed snapshots', ({ onTestFinished }) => {
  onTestFinished(resetEffects)
  const [target, survivor] = createAlienFormation(11, 1)
  const before = coopState(4, { tick: 99, entities: [target, survivor] })
  const segments = createBarrierSegments()
  segments[0].health = 2
  const after = coopState(4, {
    tick: 100,
    entities: [
      { ...survivor, x: survivor.x + 2 },
      { kind: 'ufo', id: 'u', x: 15, y: 1, direction: 1, alive: true, points: 100 },
      { kind: 'barrier', id: 'b', x: 10, segments },
      coopBullet(2, { id: 'friendly' }),
      coopBullet(3, { id: 'enemy', ownerId: null, dy: 1 }),
    ],
  })
  after.players['player-2'].invulnerableUntilTick = 107
  const draw = (decode: (s: GameState) => GameState) => {
    resetEffects()
    const prev = decode(before)
    const state = decode(after)
    const saved = JSON.stringify([prev, state])
    const commands = buildDrawCommands(state, 'player-2', prev, 0.38)
    expect(JSON.stringify([prev, state])).toBe(saved)
    return commands
  }
  const full = draw((s) => JSON.parse(JSON.stringify(s)))
  expect(draw((s) => decodeCompactSync(JSON.parse(JSON.stringify(compactSync(s))), s))).toEqual(full)
  expect(draw((s) => decodeCompactSync(JSON.parse(JSON.stringify(packSync(compactSync(s)))), s))).toEqual(full)
})
