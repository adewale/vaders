import { chapterComplete } from '../../../shared/chapter'
import { type GameState, WIPE_TIMING } from '../../../shared/types'

/** Per-wave rainbow color palette. Each entry is [borderColor, rippleColor]. */
export const WAVE_COLORS: readonly [string, string][] = [
  ['#ff0000', '#ff6666'], // Wave 1: Red
  ['#ff8800', '#ffbb44'], // Wave 2: Orange
  ['#ffff00', '#ffff88'], // Wave 3: Yellow
  ['#00ff00', '#66ff66'], // Wave 4: Green
  ['#00ffff', '#88ffff'], // Wave 5: Cyan
  ['#5555ff', '#8888ff'], // Wave 6: Blue
  ['#8800ff', '#bb66ff'], // Wave 7: Indigo
  ['#ff00ff', '#ff88ff'], // Wave 8: Magenta
]

export function waveColors(wave: number): readonly [string, string] {
  const n = WAVE_COLORS.length
  return WAVE_COLORS[(((wave - 1) % n) + n) % n]
}

// During the victory card the server has advanced already, but the sky and
// ships still belong to the wave that just ended.
export function displayedWave(state: GameState) {
  return Math.max(1, state.wave - Number(state.status === 'wipe_exit'))
}

// Give the impact six ticks alone. Fit the whole salute into the remaining
// exit, crediting any time already spent waiting for a rescued pilot to land.
export const IMPACT_TICKS = 6

export function inFinalImpact(state: GameState) {
  const hit = state.finalHit
  return !!hit && (state.status === 'playing' || state.status === 'wipe_exit') && state.tick - hit.tick < IMPACT_TICKS
}

export function clearCountdown(state: GameState): number | null {
  if (state.status !== 'wipe_exit' || inFinalImpact(state)) return null
  const total = WIPE_TIMING.EXIT_TICKS
  const remaining = state.wipeTicksRemaining ?? total
  if (!state.finalHit) return remaining
  const exitStart = state.tick - (total - remaining)
  const delay = Math.max(0, state.finalHit.tick + IMPACT_TICKS - exitStart)
  return (remaining * total) / (total - delay)
}

interface Spark {
  id: number
  // Coordinates and trail offsets in fractions of the whole playfield.
  x: number
  y: number
  dx: number
  dy: number
  color: string
  alpha: number
}

// Two salutes in the old colour, then a crown in the next wave's colour.
// The centre stays clear for the message. Derive everything from the server
// countdown so duplicate frames, late joins and missed ticks stay in phase.
export function waveClearFrame(nextWave: number, remaining: number | null, reducedMotion: boolean) {
  const age = WIPE_TIMING.EXIT_TICKS - (remaining ?? WIPE_TIMING.EXIT_TICKS)
  const previous = waveColors(nextWave - 1)
  const incoming = waveColors(nextWave)
  const finale = chapterComplete(nextWave)
  const sparks: Spark[] = []
  if (!reducedMotion) {
    for (const [i, x] of [0.17, 0.83, 0.5].entries()) {
      const t = (age - i * 5) / 30
      if (t < 0 || t >= 1) continue
      const palette = i === 2 ? incoming : previous
      const y = i === 2 ? 0.224 : 0.26
      for (let j = 0; j < 16; j++) {
        const angle = (j / 8 + i / 16) * Math.PI
        const radius = (j % 2 === 0 ? 0.083 : 0.053) * (1 - (1 - t) ** 3)
        const dx = Math.cos(angle) * radius
        const dy = Math.sin(angle) * radius * (5 / 3)
        sparks.push({
          id: i * 16 + j,
          x: x + dx,
          y: y + dy + 0.029 * t * t,
          dx,
          dy,
          color: finale ? WAVE_COLORS[Math.floor(j / 2)][j % 2] : palette[j % 2],
          alpha: 1 - t * t,
        })
      }
    }
  }
  return { sparks, color: previous[1], alpha: reducedMotion ? 1 : Math.max(0, Math.min(1, (39 - age) / 10)) }
}
