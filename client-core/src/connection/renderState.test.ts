import { describe, expect, it } from 'bun:test'
import { createDefaultGameState } from '../../../shared/state-defaults'
import { compactSync, decodeCompactSync, packSync } from '../../../shared/sync'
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
  it('spreads confirmed steering across frames without accumulating prediction or delaying a reversal', () => {
    const { prev, next } = pair()
    const right = { ...still, right: true }
    next.players.me.inputState = right
    const sample = createRenderSampler(next, prev, 'me')
    expect([0, 0.25, 0.5, 0.75, 1, 2].map((t) => sample(right, t).players.me.x)).toEqual([
      51, 51.25, 51.5, 51.75, 52, 52,
    ])
    expect(sample(left, 0.25).players.me.x).toBe(50)
    expect(sample(still, 0.5).players.me.x).toBe(51)
    expect(next.players.me.x).toBe(51)
    for (const before of [null, { ...prev, tick: prev.tick - 1 }, { ...prev, wave: 9 }]) {
      expect(createRenderSampler(next, before, 'me')(right, 0.5).players.me.x).toBe(52)
    }
    prev.players.me.alive = false
    expect(createRenderSampler(next, prev, 'me')(right, 0.5).players.me.x).toBe(52)
  })
  it('agrees with the terminal at the end of every step, independent of redraw count or packet format', () => {
    const { prev, next } = pair()
    const right = { ...still, right: true }
    next.players.me.inputState = right
    const original = structuredClone(next)
    const compact = compactSync(next)
    const terminal = createRenderSampler(next, prev, 'me')(right, 1)
    expect(terminal.players.me.x).toBe(52)
    expect(terminal.players.friend.x).toBe(next.players.friend.x)
    expect(terminal.entities).toBe(next.entities)
    for (const packet of [compact, packSync(compact)]) {
      const state = decodeCompactSync(JSON.parse(JSON.stringify(packet)), next)
      const browser = createRenderSampler(state, prev, 'me')
      for (const draws of [1, 2, 4]) {
        for (let i = 0; i < draws; i++) {
          const frame = browser(right, i / draws)
          expect(frame.players.me.x).toBe(51 + i / draws)
          expect(frame.players.friend.x).toBe(10 + i / draws)
        }
        expect(browser(right, 1)).toEqual(terminal)
      }
      expect(state).toEqual(original)
    }
    expect(next).toEqual(original)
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
