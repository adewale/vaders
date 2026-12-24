import type { GameState } from '../../../shared/types'

// Two octaves of a major pentatonic would climb out of the mix. Stop at an
// octave and a third, where the ping is still a note and not a squeak.
const STEPS = [0, 2, 4, 7, 9, 12, 14, 16]
export const STREAK_TOP = STEPS.length
/** About a second. Long enough to line up the next alien, short enough to lose. */
export const STREAK_TICKS = 30

/** The pitch of the nth quick kill, in Hz. The first kill of a streak has no ping. */
export function streakHz(streak: number): number {
  return 523.25 * 2 ** (STEPS[Math.min(streak - 1, STREAK_TOP) - 1] / 12)
}

/**
 * Count your own kills that come close together. Teammates' kills neither add
 * to your streak nor end it.
 */
export function createKillStreak() {
  let streak = 0
  let last = 0
  return {
    /** The length of the streak if this update added to it, or 0. */
    next(prev: GameState | null, state: GameState, playerId: string | null): number {
      const kills = (s: GameState | null) => (playerId && s?.players[playerId]?.kills) || 0
      const gained = kills(state) - kills(prev)
      if (!prev || state.tick < last || state.status === 'game_over') streak = 0
      if (!prev || gained <= 0) return 0
      streak = state.tick - last <= STREAK_TICKS ? streak + gained : gained
      last = state.tick
      return streak
    },
  }
}
