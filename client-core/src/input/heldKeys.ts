// client-core/src/input/heldKeys.ts
// Platform-agnostic held-key state tracker

import type { VadersKey } from './types'

type Direction = 'left' | 'right'

export interface HeldKeys {
  left: boolean
  right: boolean
}

/**
 * Track the arrow keys and say which way to steer. The newest key wins, so
 * rolling from one arrow to the other never leaves the ship standing still.
 * Letting go of the newest key returns to the older one if it is still down.
 *
 * @param timeoutMs - Key release timeout in ms. When > 0, keys auto-release
 *   after this duration (for terminals without native key-release support).
 *   When 0 (default), timeout fallback is disabled.
 */
export function createHeldKeysTracker(timeoutMs: number = 0): {
  /** The way to steer. Never both. */
  held: HeldKeys
  onPress: (key: VadersKey) => boolean // Returns true if the steering changed
  onRelease: (key: VadersKey) => boolean
  /** Let go of everything. Returns true if the ship was being steered. */
  reset: () => boolean
  cleanup: () => void // Call to clear timeouts
  usesTimeoutFallback: boolean // Whether timeout-based release is used
} {
  const useTimeoutFallback = timeoutMs > 0
  const held: HeldKeys = { left: false, right: false }
  // Oldest first. Key repeat must not change the order.
  let down: Direction[] = []
  const timeouts: Partial<Record<Direction, ReturnType<typeof setTimeout>>> = {}

  const directionOf = (key: VadersKey): Direction | null =>
    key.type === 'key' && (key.key === 'left' || key.key === 'right') ? key.key : null

  function steer(): boolean {
    const newest = down.at(-1)
    const changed = held.left !== (newest === 'left') || held.right !== (newest === 'right')
    held.left = newest === 'left'
    held.right = newest === 'right'
    return changed
  }

  function letGo(direction: Direction): boolean {
    clearTimeout(timeouts[direction])
    delete timeouts[direction]
    down = down.filter((d) => d !== direction)
    return steer()
  }

  function onPress(key: VadersKey): boolean {
    const direction = directionOf(key)
    if (!direction) return false
    if (useTimeoutFallback) {
      clearTimeout(timeouts[direction])
      timeouts[direction] = setTimeout(() => letGo(direction), timeoutMs)
    }
    if (!down.includes(direction)) down.push(direction)
    return steer()
  }

  function onRelease(key: VadersKey): boolean {
    const direction = directionOf(key)
    return direction ? letGo(direction) : false
  }

  function cleanup() {
    clearTimeout(timeouts.left)
    clearTimeout(timeouts.right)
  }

  function reset() {
    cleanup()
    down = []
    return steer()
  }

  return { held, onPress, onRelease, reset, cleanup, usesTimeoutFallback: useTimeoutFallback }
}
