// client/src/hooks/useDamageFeedback.ts
// Local damage feedback for the terminal: a brief one-cell screen shake and a
// red playfield border when the LOCAL player loses a life. Mirrors the web
// renderer's damage shake + flash (web/src/renderer/canvasRenderer.ts) using
// the shared detector in client-core.
//
// Presentation only: reads server state, never writes it.
//
// Terminal translation of the technique (skill: platforms §1):
//   - Shake is a whole-cell horizontal offset; cells are ~2x taller than
//     wide, so 1 column is the smallest visible step. It cannot fade in
//     amplitude, so it is kept short instead.
//   - The flash is the border colour, not a full-screen fill, to stay subtle
//     in co-op (design intent: damage feedback must not feel jarring).
//   - Effects shorter than ~3 frames may never be drawn in a terminal, so the
//     border flash lasts longer than the web's 3-tick overlay.

import { useRef } from 'react'
import type { GameState } from '../../../shared/types'
import { detectLocalDamage, motionScale, parseReduceMotionEnv } from '../../../client-core/src/effects/damageFeedback'

/** Column offset per tick after a hit (≈133ms at 30Hz). */
export const TUI_DAMAGE_SHAKE_PATTERN: readonly number[] = [1, -1, 1, -1]
/** Ticks the playfield border stays red after a hit (≈200ms at 30Hz). */
export const TUI_DAMAGE_FLASH_TICKS = 6

export interface DamageFeedbackFrame {
  /** Horizontal offset in columns for the playfield. */
  shakeDx: number
  /** Whether the playfield border should show the damage colour. */
  flash: boolean
}

const NO_FEEDBACK: DamageFeedbackFrame = { shakeDx: 0, flash: false }

/** Pure: the feedback to draw `ticksSinceHit` ticks after a hit. */
export function damageFeedbackFrame(ticksSinceHit: number | null, reduceMotion: boolean): DamageFeedbackFrame {
  if (ticksSinceHit === null || ticksSinceHit < 0) return NO_FEEDBACK
  const shake = TUI_DAMAGE_SHAKE_PATTERN[ticksSinceHit] ?? 0
  return {
    shakeDx: shake * motionScale(reduceMotion),
    flash: ticksSinceHit < TUI_DAMAGE_FLASH_TICKS,
  }
}

/** Reduce-motion for the terminal: `--reduce-motion` or VADERS_REDUCE_MOTION=1. */
export function isReduceMotionEnabled(): boolean {
  return parseReduceMotionEnv(process.env.VADERS_REDUCE_MOTION)
}

export function useDamageFeedback(
  state: GameState,
  prevState: GameState | null,
  playerId: string | null,
): DamageFeedbackFrame {
  const hitTickRef = useRef<number | null>(null)
  const checkedRef = useRef<GameState | null>(null)

  // Check once per server tick; renders between ticks reuse the result.
  // Two ticks can arrive between renders, so compare with the last one checked.
  const last = checkedRef.current
  if (last?.tick !== state.tick) {
    checkedRef.current = state
    const before = last && last.roomCode === state.roomCode && last.tick < state.tick ? last : prevState
    if (detectLocalDamage(before, state, playerId)) hitTickRef.current = state.tick
  }

  if (state.status !== 'playing' || hitTickRef.current === null) return NO_FEEDBACK
  return damageFeedbackFrame(state.tick - hitTickRef.current, isReduceMotionEnabled())
}
