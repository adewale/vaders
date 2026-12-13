import { describe, expect, it } from 'bun:test'
import { createDefaultGameState } from '../../../shared/state-defaults'
import { LAYOUT, type AlienEntity, type Player } from '../../../shared/types'
import { createRenderSampler } from './renderState'

const still = { left: false, right: false }
const left = { ...still, left: true }
function ship(id: string, x: number): Player {
  return {
    id,
    name: id,
    slot: 1,
    color: 'cyan',
    x,
    alive: true,
    lives: 3,
    respawnAtTick: null,
    invulnerableUntilTick: null,
    kills: 0,
    lastShotTick: 0,
    inputState: still,
  }
}
function alien(id: string, x: number): AlienEntity {
  return { kind: 'alien', type: 'squid', id, x, y: 5, alive: true, entering: false, points: 30, row: 0, col: 0 }
}
function pair() {
  const prev = createDefaultGameState('ARCADE')
  prev.status = 'playing'
  prev.players = { me: ship('me', 50), friend: ship('friend', 10) }
  prev.entities = [alien('gone', 4), alien('moving', 20), alien('still', 31)]
  const next = structuredClone(prev)
  next.tick++
  next.players.me.x++
  next.players.friend.x++
  next.entities = [alien('still', 31), alien('new', 8), { ...alien('moving', 22), y: 7 }]
  return { prev, next }
}

describe('render sampler', () => {
  it('pairs reordered aliens by id, copies only moving parts and leaves prior samples intact', () => {
    const { prev, next } = pair()
    const original = structuredClone(next)
    const sample = createRenderSampler(next, prev, 'me')
    const mid = sample(still, 0.5)
    expect(mid.entities[0]).toBe(next.entities[0])
    expect(mid.entities[1]).toBe(next.entities[1])
    expect(mid.entities[2]).toMatchObject({ x: 21, y: 6 })
    expect(mid.players.friend.x).toBe(10.5)
    expect(mid.players.me).toBe(next.players.me)
    expect(mid.config).toBe(next.config)
    expect(sample(still, -1).players.friend.x).toBe(10)
    expect(sample(still, 2)).toBe(next)
    expect(mid.players.friend.x).toBe(10.5)
    expect(next).toEqual(original)
  })
  it('samples press, reversal and release between syncs without accumulating motion', () => {
    const { prev, next } = pair()
    const sample = createRenderSampler(next, prev, 'me')
    expect(sample(left, 0).players.me.x).toBe(50)
    expect(sample(left, 0.25).players.me.x).toBe(50)
    expect(sample({ ...still, right: true }, 0.5).players.me.x).toBe(52)
    expect(sample(still, 0.75).players.me.x).toBe(51)
    expect(sample(left, 1).entities).toBe(next.entities)
  })
  it('snaps across reconnects, deaths and wave changes, and respects the edge', () => {
    const { prev, next } = pair()
    next.players.me.x = LAYOUT.PLAYER_MIN_X
    expect(createRenderSampler(next, null, 'me')(left, 0)).toBe(next)
    prev.tick -= 5
    expect(createRenderSampler(next, prev, 'me')(left, 0.5)).toBe(next)
    prev.tick += 5
    prev.players.friend.alive = false
    next.players.me.alive = false
    expect(createRenderSampler(next, prev, 'me')({ ...still, right: true }, 0).players).toBe(next.players)
    next.status = 'wipe_exit'
    expect(createRenderSampler(next, prev, 'me')(left, 0)).toBe(next)
  })
})
