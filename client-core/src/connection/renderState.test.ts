import { describe, expect, it } from 'bun:test'
import { createDefaultGameState } from '../../../shared/state-defaults'
import { COMMIT_TICKS } from '../../../shared/chapter'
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

describe('curved flight', () => {
  // Play real encounters and compare every drawn position with the server's.
  async function flights(wave: number, policy: 'novice' | 'competent') {
    const { buildInitialSimState } = await import('../../../worker/src/sim/runner')
    const { BOT_POLICIES } = await import('../../../worker/src/sim/bot')
    const { gameReducer } = await import('../../../worker/src/game/reducer')
    const { DEFAULT_DIFFICULTY } = await import('../../../shared/types')
    let state = buildInitialSimState(DEFAULT_DIFFICULTY, 2, 5)
    state.wave = wave
    state.wipeWaveNumber = wave
    const states = [state]
    for (let i = 0; i < 900 && state.status !== 'game_over'; i++) {
      if (state.status === 'playing') {
        for (const p of Object.values(state.players)) {
          if (!p.alive) continue
          const { input } = BOT_POLICIES[policy](state, p.slot, 5)
          state = gameReducer(state, { type: 'PLAYER_INPUT', playerId: p.id, input }).state
        }
      }
      state = gameReducer(state, { type: 'TICK' }).state
      states.push(state)
    }
    return states
  }

  it.each([4, 5, 6, 7])('keeps wave %i hulls within half a cell of the server, and free of steps', async (wave) => {
    const states = await flights(wave, 'novice')
    const seen = new Map<string, number[]>()
    let airborne = 0
    let worst = 0
    for (let i = 1; i < states.length; i++) {
      const [prev, next] = [states[i - 1], states[i]]
      if (next.status !== 'playing' || prev.status !== 'playing') continue
      const sample = createRenderSampler(next, prev, null)
      expect(sample(still, 1)).toBe(next)
      const drawn = sample(still, 1, true)
      next.entities.forEach((to, k) => {
        const at = drawn.entities[k]
        if (to.kind !== 'alien' || at.kind !== 'alien') return
        expect(Math.abs(at.x - to.x)).toBeLessThanOrEqual(0.51)
        expect(Math.abs(at.y - to.y)).toBeLessThanOrEqual(0.51)
        // The path has one deliberate corner, where a diver locks its lane.
        const f = to.flight
        const smooth = to.role === 'weaver' || (f?.phase === 'dive' && next.tick - f.start <= COMMIT_TICKS)
        if (!to.alive || !smooth || to.beamUntil != null) {
          seen.delete(to.id)
          return
        }
        airborne++
        const track = [...(seen.get(to.id) ?? []), at.x].slice(-3)
        seen.set(to.id, track)
        // A hunter may change its mind while tracking. Everyone else glides.
        if (track.length === 3 && to.role !== 'hunter') {
          worst = Math.max(worst, Math.abs(track[2] - 2 * track[1] + track[0]))
        }
      })
    }
    expect(airborne).toBeGreaterThan(100)
    // Rounding alone jerks by a whole cell. The curve bends far more gently.
    expect(worst).toBeLessThan(0.4)
  })

  it('slides the saucer between ticks and lands it exactly on its hitbox', () => {
    const { prev, next } = pair()
    const saucer = { kind: 'ufo' as const, id: 'u', x: 10, y: 1, alive: true, direction: 1 as const, points: 100 }
    prev.entities.push(saucer)
    next.entities.push({ ...saucer, x: 11 })
    const sample = createRenderSampler(next, prev, 'me')
    expect(sample(still, 0.25).entities.at(-1)).toMatchObject({ x: 10.25, y: 1 })
    expect(sample(still, 1, true).entities.at(-1)).toMatchObject({ x: 11, y: 1 })
  })
})
