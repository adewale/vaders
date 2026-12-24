import { describe, expect, test } from 'bun:test'
import { createHeldKeysTracker } from './heldKeys'

const left = { type: 'key', key: 'left' } as const
const right = { type: 'key', key: 'right' } as const

describe('createHeldKeysTracker', () => {
  test('the newest key wins, and the older one takes over when it lifts', () => {
    const keys = createHeldKeysTracker()
    expect(keys.onPress(left)).toBe(true)
    expect(keys.onPress(right)).toBe(true)
    expect(keys.held).toEqual({ left: false, right: true })
    expect(keys.onRelease(right)).toBe(true)
    expect(keys.held).toEqual({ left: true, right: false })
    expect(keys.onRelease(left)).toBe(true)
    expect(keys.held).toEqual({ left: false, right: false })
  })

  test('rolling from one key to the next never stands still', () => {
    const keys = createHeldKeysTracker()
    for (const [older, newer] of [
      [left, right],
      [right, left],
    ] as const) {
      keys.reset()
      keys.onPress(older)
      keys.onPress(newer)
      expect(keys.held[newer.key]).toBe(true)
      // The older key lifts late. Nothing changes.
      expect(keys.onRelease(older)).toBe(false)
      expect(keys.held[newer.key]).toBe(true)
    }
  })

  test('key repeat does not change which key is newest', () => {
    const keys = createHeldKeysTracker()
    keys.onPress(left)
    keys.onPress(right)
    expect(keys.onPress(left)).toBe(false)
    expect(keys.held).toEqual({ left: false, right: true })
  })

  test('reset lets go of both keys and says whether the ship was moving', () => {
    const keys = createHeldKeysTracker()
    expect(keys.reset()).toBe(false)
    keys.onPress(left)
    keys.onPress(right)
    expect(keys.reset()).toBe(true)
    expect(keys.onRelease(right)).toBe(false)
    expect(keys.held).toEqual({ left: false, right: false })
  })
})
