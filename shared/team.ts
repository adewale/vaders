import type { GameState, TeamStats } from './types'

/** Began with teammates, even if only one is left. */
export function isTeamGame(state: GameState): boolean {
  return state.mode === 'coop' || !!state.teamStats
}

export function createTeamStats(): TeamStats {
  return {
    shotsFired: 0,
    hits: 0,
    perfectWaves: 0,
    lastPlayerSaves: 0,
    deathsThisWave: 0,
    departureThisWave: false,
    lastAward: null,
  }
}

export function teamSummary(state: GameState): string {
  if (state.status !== 'game_over' || !state.teamStats) return ''
  const { shotsFired, hits, perfectWaves, lastPlayerSaves } = state.teamStats
  const accuracy = shotsFired ? Math.round((100 * hits) / shotsFired) : 0
  let summary = `TEAM ACCURACY ${accuracy}%`
  if (perfectWaves) summary += ` | PERFECT ${perfectWaves}`
  if (lastPlayerSaves) summary += ` | SAVES ${lastPlayerSaves}`
  return summary
}

export function waveAward(state: GameState): string {
  const award = state.teamStats?.lastAward
  // The reducer advances the wave on the clear tick, before the exit animation.
  if (state.status !== 'wipe_exit' || !award || award.wave !== state.wave - 1) return ''
  if (award.kind === 'perfect') return 'PERFECT WAVE!'
  return award.kind === 'save' ? 'LAST PLAYER SAVE!' : ''
}
