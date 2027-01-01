import { type FinalHitFrame, HIT_RAYS } from '../../../client-core/src/animation/finalHit'
import type { DrawCommand } from './canvasRenderer'

/** A rim in the outgoing wave's colour around the game's own explosion. */
export function emitFinalHit(
  commands: DrawCommand[],
  hit: FinalHitFrame,
  cel: boolean,
  cellWidth: number,
  cellHeight: number,
) {
  const cx = hit.x * cellWidth
  const cy = hit.y * cellHeight
  // Cel already paints a white flare. Classic gets a stepped four-point star
  // through the hot centre of its debris. Hold a small glint for reduced motion.
  if (!cel || hit.reduced) {
    const light = hit.reduced ? 0.34 : Math.max(0, 1 - 3 * hit.progress)
    if (light) {
      for (const [span, thickness] of [
        [86, 2],
        [44, 5],
        [24, 10],
        [16, 14],
      ]) {
        for (const horizontal of [true, false]) {
          const w = Math.ceil((horizontal ? span : thickness) * light)
          const h = Math.ceil((horizontal ? thickness : span) * light)
          commands.push({
            type: 'rect',
            kind: 'final-hit-core',
            x: cx - w,
            y: cy - h,
            width: 2 * w,
            height: 2 * h,
            fill: '#fffde8',
          })
        }
      }
    }
  }
  if (hit.reduced) return
  const radius = hit.radius * cellWidth
  commands.push({
    type: 'radial',
    kind: 'final-hit-ring',
    cx,
    cy,
    radius,
    stops: [
      { offset: 0.62, color: hit.color, alpha: 0 },
      { offset: 0.91, color: hit.color, alpha: hit.alpha * 0.24 },
      { offset: 0.96, color: '#fffde8', alpha: hit.alpha * 0.86 },
      { offset: 0.978, color: hit.color, alpha: hit.alpha },
      { offset: 1, color: hit.color, alpha: 0 },
    ],
  })
  for (const { dx, dy, bright } of HIT_RAYS) {
    const x = cx + dx * radius
    const y = cy + dy * radius
    const size = (bright ? 10 : 6) * hit.alpha
    const color = bright ? '#fffde8' : hit.color
    if (cel) commands.push({ type: 'cel', kind: 'glint', x, y, size, color })
    else
      commands.push({
        type: 'rect',
        kind: 'final-hit-spark',
        x: x - size / 2,
        y: y - size / 2,
        width: size,
        height: size,
        fill: color,
      })
  }
}
