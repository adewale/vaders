import { describe, test, expect } from 'bun:test'
import fc from 'fast-check'
import {
  decideShot,
  createShotGate,
  shotGateTimingFromConfig,
  canLocalPlayerShoot,
  INITIAL_SHOT_GATE_STATE,
  type ShotGateState,
} from './shotGate'
import { FEEL } from '../../../shared/feel'
import { DEFAULT_CONFIG } from '../../../shared/types'

const timing = shotGateTimingFromConfig(DEFAULT_CONFIG) // 198ms cooldown, 132ms buffer

describe('shotGateTimingFromConfig', () => {
  test('converts ticks to milliseconds', () => {
    expect(timing.cooldownMs).toBe(DEFAULT_CONFIG.playerCooldownTicks * DEFAULT_CONFIG.tickIntervalMs)
    expect(timing.bufferMs).toBe(FEEL.shotBufferTicks * DEFAULT_CONFIG.tickIntervalMs)
  })
})

describe('decideShot', () => {
  test('the first press fires', () => {
    expect(decideShot(INITIAL_SHOT_GATE_STATE, 1000, timing).decision).toEqual({ kind: 'fire' })
  })

  test('a press after the cooldown fires', () => {
    const s: ShotGateState = { lastShotMs: 1000, queuedAtMs: null }
    expect(decideShot(s, 1000 + timing.cooldownMs, timing).decision).toEqual({ kind: 'fire' })
  })

  test('a press inside the buffer window is queued until the cooldown ends', () => {
    const s: ShotGateState = { lastShotMs: 1000, queuedAtMs: null }
    const now = 1000 + timing.cooldownMs - 50
    const r = decideShot(s, now, timing)
    expect(r.decision).toEqual({ kind: 'queued', delayMs: 50 })
    expect(r.state.queuedAtMs).toBe(1000 + timing.cooldownMs)
  })

  test('a press before the buffer window is dropped', () => {
    const s: ShotGateState = { lastShotMs: 1000, queuedAtMs: null }
    const now = 1000 + timing.cooldownMs - timing.bufferMs - 1
    expect(decideShot(s, now, timing).decision).toEqual({ kind: 'dropped' })
  })

  test('only one shot is queued at a time', () => {
    const s: ShotGateState = { lastShotMs: 1000, queuedAtMs: null }
    const first = decideShot(s, 1000 + timing.cooldownMs - 40, timing)
    expect(first.decision.kind).toBe('queued')
    const second = decideShot(first.state, 1000 + timing.cooldownMs - 20, timing)
    expect(second.decision).toEqual({ kind: 'dropped' })
  })

  test('the queued shot starts a new cooldown when it fires', () => {
    const s: ShotGateState = { lastShotMs: 1000, queuedAtMs: null }
    const queued = decideShot(s, 1000 + timing.cooldownMs - 40, timing)
    const fireAt = 1000 + timing.cooldownMs
    // Right after the queued shot fires, another press is too early to fire.
    expect(decideShot(queued.state, fireAt + 1, timing).decision.kind).not.toBe('fire')
    expect(decideShot(queued.state, fireAt + timing.cooldownMs, timing).decision).toEqual({ kind: 'fire' })
  })
})

describe('createShotGate', () => {
  test('reset forgets the cooldown', () => {
    const gate = createShotGate(() => timing)
    expect(gate.onPress(0).kind).toBe('fire')
    expect(gate.onPress(10).kind).toBe('dropped')
    gate.reset()
    expect(gate.onPress(20).kind).toBe('fire')
  })

  test('property: predicted shots are at least one cooldown apart and every sound is accounted for', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 400 }), { minLength: 1, maxLength: 60 }), (gaps) => {
        const gate = createShotGate(() => timing)
        let now = 0
        const shotTimes: number[] = []
        for (const gap of gaps) {
          now += gap
          const d = gate.onPress(now)
          if (d.kind === 'fire') shotTimes.push(now)
          if (d.kind === 'queued') {
            expect(d.delayMs).toBeGreaterThan(0)
            expect(d.delayMs).toBeLessThanOrEqual(timing.bufferMs)
            shotTimes.push(now + d.delayMs)
          }
        }
        for (let i = 1; i < shotTimes.length; i++) {
          expect(shotTimes[i] - shotTimes[i - 1]).toBeGreaterThanOrEqual(timing.cooldownMs)
        }
      }),
    )
  })
})

describe('canLocalPlayerShoot', () => {
  const alive = { id: 'p1', alive: true } as never
  const dead = { id: 'p1', alive: false } as never
  test('true only while playing and alive', () => {
    expect(canLocalPlayerShoot({ status: 'playing', players: { p1: alive } }, 'p1')).toBe(true)
    expect(canLocalPlayerShoot({ status: 'playing', players: { p1: dead } }, 'p1')).toBe(false)
    expect(canLocalPlayerShoot({ status: 'countdown', players: { p1: alive } }, 'p1')).toBe(false)
    expect(canLocalPlayerShoot({ status: 'playing', players: {} }, 'p1')).toBe(false)
    expect(canLocalPlayerShoot(null, 'p1')).toBe(false)
    expect(canLocalPlayerShoot({ status: 'playing', players: { p1: alive } }, null)).toBe(false)
  })
})
