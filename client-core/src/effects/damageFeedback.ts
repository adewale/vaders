// client-core/src/effects/damageFeedback.ts
// Shared rules for local damage feedback (screen shake + flash) and the
// reduce-motion preference that gates it. Pure functions only; each frontend
// owns how the shake and flash are drawn.

import type { GameState } from '../../../shared/types'

/**
 * True when the LOCAL player lost a life between two server states.
 *
 * Co-op shares a life pool, so gating on `state.lives` would flash every
 * player's screen when a teammate is hit. Gate on the local player's own
 * `lives` instead. With no playerId (spectator / pre-join) fall back to the
 * shared pool so single-player harnesses still see feedback.
 */
export function detectLocalDamage(
  prev: Pick<GameState, 'lives' | 'players'> | null | undefined,
  curr: Pick<GameState, 'lives' | 'players'>,
  playerId: string | null | undefined,
): boolean {
  if (!prev) return false
  if (playerId !== null && playerId !== undefined) {
    const before = prev.players[playerId]
    const after = curr.players[playerId]
    return before != null && after != null && after.lives < before.lives
  }
  return curr.lives < prev.lives
}

/**
 * Reduce-motion: screen shake is the effect most likely to cause discomfort,
 * so it is switched off entirely. Flashes stay (they are the damage signal),
 * because they are short, low-contrast and not full-screen strobes.
 */
export function motionScale(reduceMotion: boolean): number {
  return reduceMotion ? 0 : 1
}

/** Parse a reduce-motion environment variable such as VADERS_REDUCE_MOTION. */
export function parseReduceMotionEnv(value: string | undefined): boolean {
  if (value === undefined) return false
  const v = value.trim().toLowerCase()
  return v !== '' && v !== '0' && v !== 'false' && v !== 'no' && v !== 'off'
}
