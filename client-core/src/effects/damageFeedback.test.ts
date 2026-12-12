import { describe, test, expect } from 'bun:test'
import { detectLocalDamage, motionScale, parseReduceMotionEnv } from './damageFeedback'

const p = (lives: number) => ({ lives }) as never

describe('detectLocalDamage', () => {
  test('fires when the local player loses a life', () => {
    expect(detectLocalDamage({ lives: 5, players: { a: p(3) } }, { lives: 5, players: { a: p(2) } }, 'a')).toBe(true)
  })

  test('ignores a teammate losing a life (co-op)', () => {
    const prev = { lives: 5, players: { a: p(3), b: p(3) } }
    const curr = { lives: 4, players: { a: p(3), b: p(2) } }
    expect(detectLocalDamage(prev, curr, 'a')).toBe(false)
  })

  test('falls back to the shared pool without a playerId', () => {
    expect(detectLocalDamage({ lives: 3, players: {} }, { lives: 2, players: {} }, null)).toBe(true)
    expect(detectLocalDamage({ lives: 3, players: {} }, { lives: 3, players: {} }, null)).toBe(false)
  })

  test('no previous state means no damage', () => {
    expect(detectLocalDamage(null, { lives: 1, players: { a: p(1) } }, 'a')).toBe(false)
  })

  test('a gained life (new game) is not damage', () => {
    expect(detectLocalDamage({ lives: 0, players: { a: p(0) } }, { lives: 3, players: { a: p(3) } }, 'a')).toBe(false)
  })
})

describe('motionScale', () => {
  test('reduce-motion removes shake', () => {
    expect(motionScale(true)).toBe(0)
    expect(motionScale(false)).toBe(1)
  })
})

describe('parseReduceMotionEnv', () => {
  test.each([
    [undefined, false],
    ['', false],
    ['0', false],
    ['false', false],
    ['off', false],
    ['1', true],
    ['true', true],
    ['yes', true],
  ] as Array<[string | undefined, boolean]>)('%p → %p', (value: string | undefined, expected: boolean) => {
    expect(parseReduceMotionEnv(value)).toBe(expected)
  })
})
