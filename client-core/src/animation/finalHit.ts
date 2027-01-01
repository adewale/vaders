import { type GameState, LAYOUT, STANDARD_WIDTH } from '../../../shared/types'
import { displayedWave, IMPACT_TICKS, waveColors } from './waveTheme'

const BURST_TICKS = 20

/** Distances in columns. A terminal row is twice as tall as a column is wide. */
export function finalHitFrame(state: GameState, reduced: boolean, fraction = 0) {
  const hit = state.finalHit
  if (!hit || (state.status !== 'wipe_exit' && state.status !== 'playing')) return null
  const age = state.tick - hit.tick + (reduced ? 0 : fraction)
  if (age < 0 || age >= (reduced ? IMPACT_TICKS : BURST_TICKS)) return null
  const t = reduced ? 0 : age / BURST_TICKS
  return {
    x: hit.x + LAYOUT.ALIEN_WIDTH / 2,
    y: hit.y + LAYOUT.ALIEN_HEIGHT / 2,
    color: waveColors(displayedWave(state))[1],
    progress: t,
    radius: reduced ? 4 : 5 + 27 * (1 - (1 - t) ** 3),
    alpha: (1 - t * t) ** 2,
    reduced,
  }
}

export type FinalHitFrame = NonNullable<ReturnType<typeof finalHitFrame>>

// The same sixteen alternating long and short spokes in all three renderers.
export const HIT_RAYS = Array.from({ length: 16 }, (_, i) => {
  const angle = (i * Math.PI) / 8
  const length = i % 2 ? 0.73 : 1
  return { dx: length * Math.cos(angle), dy: length * Math.sin(angle), bright: i % 2 === 0 }
})

// The terminal and its workshop preview use the same single-column glyphs.
// Clip before drawing to preserve the border, ship lanes and pilot numbers.
export function finalHitCells(hit: FinalHitFrame, tint = hit.color) {
  const cells: { key: string; x: number; y: number; text: string; color: string }[] = []
  const cx = Math.floor(hit.x)
  const cy = Math.round(hit.y)
  function draw(key: string, x: number, y: number, text: string, color = '#ffffff') {
    if (y < 1 || y >= LAYOUT.PLAYER_Y || x >= STANDARD_WIDTH - 1 || x + text.length <= 1) return
    const start = Math.max(1, x)
    cells.push({ key, x: start, y, text: text.slice(start - x, STANDARD_WIDTH - 1 - x), color })
  }
  if (!hit.reduced) {
    for (const [i, { dx, dy, bright }] of HIT_RAYS.entries()) {
      const mark = hit.alpha < 0.45 ? '.' : bright ? '*' : '+'
      const tail = '-\\|/'[Math.round(i / 2) % 4]
      const x = dx * hit.radius
      const y = (dy * hit.radius) / 2
      draw(`tail-${i}`, cx + Math.round(x * 0.85), cy + Math.round(y * 0.85), tail, tint)
      draw(`ray-${i}`, cx + Math.round(x), cy + Math.round(y), mark, bright ? '#ffffff' : tint)
    }
  }
  if (hit.progress < 0.45) {
    draw('north', cx - 2, cy - 1, '\\ | /', tint)
    draw('south', cx - 2, cy + 1, '/ | \\', tint)
    draw('core', cx - 3, cy, '-=*#*=-')
  }
  return cells
}
