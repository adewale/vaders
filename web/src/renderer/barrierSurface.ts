import { COLORS } from '../../../client-core/src/sprites/colors'
import type { BarrierSegment } from '../../../shared/types'
import type { DrawCommand } from './canvasRenderer'

// A digit is the health at which that pixel fractures. Later hits extend
// the same fissure. The + marks a bright lip beside the first crack.
const patterns = [
  ['.13..1', '..33.1', '1..3+.', '.12332', '22.1.2', '1..211', '..21..', '1.2..1'],
  ['1...21', '.122..', '11.2.1', '.3+21.', '13.22.', '.33.21', '..31.1', '.13.1.'],
]

// Merge neighbouring pixels once, outside the frame loop. Mirroring the
// patterns gives adjacent segments distinct but stable damage.
function fracture(rows: string[], health: number) {
  const runs: { col: number; row: number; length: number }[] = []
  const cracked = new RegExp(`[${health}-3]+`, 'g')
  let lip = { col: 0, row: 0 }
  for (const [row, line] of rows.entries()) {
    const col = line.indexOf('+')
    if (col >= 0) lip = { col, row }
    for (const match of line.matchAll(cracked)) {
      runs.push({ col: match.index, row, length: match[0].length })
    }
  }
  return { runs, lip }
}

const surfaces = patterns.flatMap((rows) =>
  [rows, rows.map((line) => [...line].reverse().join(''))].map((face) => ({
    3: fracture(face, 3),
    2: fracture(face, 2),
    1: fracture(face, 1),
  })),
)

// Even deep fractures retain colour. Only a destroyed segment is empty.
const recess = { 3: '#826009', 2: '#772807', 1: '#640d22' }

// Keep a little of the original pitted texture on pristine green panels.
const pits = [
  [5, 8, 1.5],
  [16, 5, 1],
  [17, 20, 1.5],
  [9, 25, 1],
] as const

export function emitBarrierSurface(
  commands: DrawCommand[],
  x: number,
  y: number,
  width: number,
  height: number,
  health: Exclude<BarrierSegment['health'], 0>,
) {
  commands.push({ type: 'rect', x, y, width, height, fill: COLORS.barrier[health], kind: 'barrier-segment' })
  const variant = (Math.floor(x / width) + 3 * Math.floor(y / height)) % surfaces.length
  if (health === 4) {
    for (const [px, py, radius] of pits) {
      commands.push({
        type: 'circle',
        cx: x + (variant & 1 ? width - px : px),
        cy: y + (variant & 2 ? height - py : py),
        radius,
        fill: radius === 1 ? '#556b2f' : '#2a3a1a',
        alpha: 0.24,
        kind: 'barrier-noise',
      })
    }
    commands.push(
      { type: 'rect', x, y, width, height: 1, fill: '#aaffaa', kind: 'barrier-highlight' },
      { type: 'rect', x, y, width, height: 2, fill: '#ccffcc', alpha: 0.35, kind: 'barrier-rim-top' },
      { type: 'rect', x, y, width: 1, height, fill: '#ccffcc', alpha: 0.55, kind: 'barrier-rim-left' },
      { type: 'rect', x, y, width: 4, height: 4, fill: '#ffffff', alpha: 0.35, kind: 'barrier-bevel-highlight' },
    )
  } else {
    const { runs, lip } = surfaces[variant][health]
    const w = width / 6
    const h = height / 8
    for (const run of runs) {
      commands.push({
        type: 'rect',
        x: x + run.col * w,
        y: y + run.row * h,
        width: w * run.length,
        height: h,
        fill: recess[health],
        kind: 'barrier-crack',
      })
    }
    commands.push({
      type: 'rect',
      x: x + lip.col * w,
      y: y + lip.row * h,
      width: w,
      height: h,
      fill: '#ffed98',
      alpha: 0.75,
      kind: 'barrier-heat-glow',
    })
  }

  // Thin shaded seams separate neighbouring live cells at phone scale.
  commands.push(
    {
      type: 'rect',
      x: x + width - 2,
      y,
      width: 2,
      height,
      fill: '#000000',
      alpha: 0.28,
      kind: 'barrier-bevel-shadow',
    },
    {
      type: 'rect',
      x,
      y: y + height - 2,
      width: width - 2,
      height: 2,
      fill: '#000000',
      alpha: 0.28,
      kind: 'barrier-bevel-shadow',
    },
  )
}
