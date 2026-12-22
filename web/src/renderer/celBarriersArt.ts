import { CEL_TYPE } from './celHudArt'
import { type BarrierSegment, createBarrierSegments } from '../../../shared/types'

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
const INK = '#100e25'
const intactSegments = createBarrierSegments()

function path(ctx: Context, d: string, fill: string | null, width = 0, stroke = INK) {
  const shape = new Path2D(d)
  if (fill) {
    ctx.fillStyle = fill
    ctx.fill(shape)
  }
  if (width) {
    ctx.lineWidth = width
    ctx.strokeStyle = stroke
    ctx.stroke(shape)
  }
}

function rivet(ctx: Context, x: number, y: number, r: number) {
  const head = new Path2D()
  head.arc(x, y, r, 0, 2 * Math.PI)
  ctx.fillStyle = '#30334f'
  ctx.fill(head)
  ctx.strokeStyle = INK
  ctx.lineWidth = 1.4
  ctx.stroke(head)
  const glint = new Path2D()
  glint.ellipse(x - 0.7, y - 1, r * 0.5, r * 0.3, 0, 0, 2 * Math.PI)
  ctx.fillStyle = '#c6e8ec'
  ctx.fill(glint)
}

function flank(ctx: Context) {
  // Recessed armour behind the roof bevel and down the inside of the arch.
  path(ctx, 'M22 5 L32 16 V44 H22Z', '#4d5c94')
  path(ctx, 'M23 9 L26 14 V40 L23 43Z', '#b3c3ea')
  path(ctx, 'M26 24 H32 M26 29 H32 M26 34 H32', null, 2.3, '#2b3158')
  path(ctx, 'M42 -45 L54 -25 68 -14 68 25 M39 18 L67 16 M68 -14 L89 -18', null, 2.1, '#2b3158')
  path(ctx, 'M70 -12 L86 -15 86 5 78 8Z', '#b3c3ea')
  path(ctx, 'M36 25 L91 24 91 39 36 39Z', '#1d2739', 2.5)
  path(ctx, 'M38 37 L44 27 H54 L48 37Z M55 37 L61 27 H71 L65 37Z M72 37 L78 27 H88 L82 37Z', '#ffbe27')
  rivet(ctx, 76, 16, 2.8)
  rivet(ctx, 52, -13, 2.6)
  path(ctx, 'M55 -37 L67 -24 M51 -38 L58 -30 M82 10 L76 6', null, 1.5, '#5b678f')
}

const OUTLINE = 'M-93 -20 L-65 -48 H65 L93 -20 V48 H21 V-2 H-21 V48 H-93Z'

function plating(ctx: Context) {
  path(ctx, OUTLINE, '#262c52', 4.5)
  path(ctx, 'M-90 37 V-18 L-60 -47 H60 L90 -18 V37 H36 V15 L19 -6 H-19 L-36 15 V37Z', '#7f92c4', 3.5)
  path(ctx, 'M-86 -18 L-58 -45 H59 L83 -22 -62 -27 -86 -6Z', '#c3d2f3')
  path(ctx, 'M-84 -19 L-58 -45 H53 L-50 -40 -70 -25Z', '#f4f8ff')
  path(ctx, 'M-88 24 H-68 V-7 L-43 -21 H67 V24 H88 V35 H40 V13 L21 -9 H-21 L-40 13 V35 H-88Z', '#4d5c94')
  path(ctx, 'M-52 -23 H52 L66 -12 57 -7 H-57 L-66 -12Z', '#93a6d6')
  for (const side of [-1, 1]) {
    ctx.save()
    ctx.scale(side, 1)
    flank(ctx)
    ctx.restore()
  }

  path(ctx, 'M-28 -41 H28 L36 -29 24 -10 H-24 L-36 -29Z', '#232a55', 2.8)
}

// Damage, drawn on a 38 x 50 cell. A first hit gouges the paint. A second
// punches the plate in and sends out cracks. A third opens it to the dark
// frame behind, where its rim still smoulders. Four cuts, mirrored, avoid a stamp.
const HOLES = [
  'M-12 -4 L-8 -8 -3 -7 1 -11 6 -8 12 -7 11 -1 13 4 7 6 4 10 -3 8 -9 9 -10 3Z',
  'M-10 -8 L-2 -7 3 -11 8 -6 13 -3 10 2 11 8 4 7 -1 11 -6 7 -13 5 -11 -1Z',
  'M-13 1 L-10 -5 -5 -6 -2 -10 5 -9 7 -5 13 -2 10 3 7 9 1 8 -4 10 -8 6Z',
  'M-11 -5 L-5 -6 0 -10 4 -7 11 -8 12 -2 9 2 11 7 5 9 0 7 -5 10 -9 5 -13 2Z',
]
// Wedges that start wide at the hole and die to a point, as split metal does.
const CRACKS = [
  'M6 -9 L11 -14 10 -18 17 -23 12 -18 14 -14 9 -7Z M-9 5 L-15 7 -17 12 -13 9 -8 9Z M9 5 L15 9 21 9 15 11 6 8Z',
  'M-10 -6 L-15 -11 -20 -11 -14 -13 -7 -8Z M9 6 L12 13 10 19 15 13 12 5Z M9 -5 L16 -8 19 -13 17 -7 11 -2Z',
  'M4 -9 L4 -15 9 -21 7 -15 8 -8Z M-11 -1 L-18 -2 -22 -7 -19 0 -11 2Z M-4 9 L-7 15 -5 20 -4 15 0 8Z',
  'M-4 -8 L-9 -13 -8 -19 -6 -13 0 -9Z M11 -1 L17 1 21 -3 18 4 10 2Z M6 8 L9 14 15 17 7 16 2 8Z',
]

function scorch(ctx: Context, { offsetX: col, offsetY: row, health }: BarrierSegment, serial: number) {
  const roll = (serial * 7 + col * 5 + row * 3) % 8
  const cut = roll % 4
  const flip = roll > 3 ? -1 : 1
  ctx.save()
  if (col === 2 && row === 0) {
    // Chip the lower rim of the badge, leaving its digits legible.
    ctx.translate(flip * 20, -12)
    ctx.scale(0.6, 0.55)
  } else {
    ctx.translate((col - 2) * 38 + (roll % 3) * 4 - 4, row === 0 ? -23 : 13)
  }
  ctx.scale(flip, 1)
  if (health === 3) {
    ctx.rotate(cut * 0.4 - 0.9)
    path(ctx, 'M-12 1 L-4 -3 9 -2 13 0 5 3 -5 3Z', '#3a4678', 1.6)
    path(ctx, 'M-9 4.6 L-3 5 6 4.8 11 2.6 6 6.4 -4 6.8Z', '#f4f8ff')
    path(ctx, 'M-4 -7 L5 -8 9 -7 2 -6Z', '#3a4678')
  } else {
    const size = health === 2 ? 0.74 : 1.08
    ctx.scale(size, size)
    path(ctx, CRACKS[cut], INK)
    // A lit burr below the hole, then the wall of the plate, then the dark.
    ctx.translate(0.8, 1.8)
    path(ctx, HOLES[cut], health === 2 ? '#dbe6ff' : '#ff9436')
    ctx.translate(-0.8, -1.8)
    path(ctx, HOLES[cut], '#0f1b33', 1.8)
    ctx.clip(new Path2D(HOLES[cut]))
    if (health === 2) {
      ctx.translate(1.5, 4)
      path(ctx, HOLES[cut], '#2d3768')
    } else {
      path(ctx, cut % 2 ? 'M-15 5 L15 -4' : 'M-3 -14 L5 14', null, 3.6, '#2f4663')
      path(ctx, 'M-9 11 Q-5 4 -1 6 Q4 2 8 9 L4 13Z', '#d8452a')
      path(ctx, 'M-5 11 Q-2 7 1 8 Q4 6 5 10Z', '#ffb23c')
    }
  }
  ctx.restore()
}

function tornEdge(ctx: Context, col: number, row: number) {
  // The live-cell clip keeps only the outward half of these strokes.
  ctx.save()
  ctx.translate(col * 38 - 95, row * 50 - 50)
  const edge = 'M0 0 H11 L16 -3 19 0 H38 V17 L41 22 38 26 V50 H22 L19 53 14 50 H0 V36 L-3 28 0 25Z'
  path(ctx, edge, null, 9, '#2b3565')
  path(ctx, edge, null, 5)
  path(ctx, 'M7 -4 L16 -7 12 -4Z M41 27 L45 22 41 35Z M29 53 L19 57 23 53Z M-4 17 L-7 28 -4 24Z', '#b3c3ea')
  ctx.restore()
}

type Point = [number, number]

function chance(n: number): number {
  const z = Math.sin(n * 12.9898) * 43758.5453
  return z - Math.floor(z)
}

// One side of a missing cell, torn into its neighbour. Corners stay on the
// grid, so neighbouring holes join into a single opening.
function tear([x0, y0]: Point, [x1, y1]: Point, seed: number): Point[] {
  const length = Math.hypot(x1 - x0, y1 - y0)
  const [ux, uy] = [(x1 - x0) / length, (y1 - y0) / length]
  const points: Point[] = []
  let along = 0
  for (let i = 0; along < length; i++) {
    // Mostly long shallow cuts, now and then a deep notch.
    const deep = chance(seed + i * 7) > 0.65
    const out = i % 2 ? (deep ? 13 : 9) + 2 * chance(seed + i) : 4.5 + 2 * chance(seed + i * 3)
    points.push([x0 + ux * along + uy * out, y0 + uy * along - ux * out])
    along += 4 + 7 * chance(seed + i * 5)
  }
  points.push([x1 + uy * 5, y1 - ux * 5])
  return points
}

const trace = (points: Point[]) => points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')

/**
 * Open every missing cell. Only for a private surface, because it erases.
 * Seen from above, the plate shows its thickness below and right of a hole.
 */
function shear(ctx: Context, missing: BarrierSegment[], serial: number) {
  const gone = (col: number, row: number) => missing.some((s) => s.offsetX === col && s.offsetY === row)
  const standing = (col: number, row: number) =>
    intactSegments.some((s) => s.offsetX === col && s.offsetY === row) && !gone(col, row)
  let holes = ''
  for (const { offsetX: col, offsetY: row } of missing) {
    const [l, t] = [col * 38 - 95, row * 50 - 50]
    const corners: Point[] = [
      [l, t],
      [l + 38, t],
      [l + 38, t + 50],
      [l, t + 50],
    ]
    const beside = [
      [col, row - 1],
      [col + 1, row],
      [col, row + 1],
      [col - 1, row],
    ]
    const outline: Point[] = []
    for (let side = 0; side < 4; side++) {
      const [from, to] = [corners[side], corners[(side + 1) % 4]]
      if (!standing(beside[side][0], beside[side][1])) {
        // Nothing stands on this side. Cut well past it, so no crumb is left.
        const [out, over] = [Math.sign(to[1] - from[1]) * 12, Math.sign(from[0] - to[0]) * 12]
        outline.push([from[0] + out, from[1] + over], [to[0] + out, to[1] + over])
        continue
      }
      outline.push(...tear(from, to, serial * 101 + col * 31 + row * 17 + side * 7))
    }
    holes += `M${trace(outline)}Z`
  }
  ctx.save()
  path(ctx, holes, '#5a6aa3', 4)
  ctx.clip(new Path2D(holes))
  ctx.translate(-1.6, -6.4)
  path(ctx, holes, null, 3.6)
  ctx.globalCompositeOperation = 'destination-out'
  path(ctx, holes, INK)
  ctx.restore()
}

/** Cut the shoulders and feet off the block, so the silhouette is the bunker's own. */
function chamfer(ctx: Context) {
  ctx.save()
  ctx.globalCompositeOperation = 'destination-out'
  path(ctx, 'M-96 -51 H-64 L-96 -19Z M96 -51 H64 L96 -19Z M-96 51 V43 L-88 51Z M96 51 V43 L88 51Z', INK)
  ctx.restore()
}

// The film's wall is centred at the origin. On this 190 x 100 plate each
// column spans 38 units and the opening starts at (±19, 0).
export function drawShelter(
  ctx: Context,
  segments: BarrierSegment[],
  serial: number,
  width: number,
  height: number,
  isolated: boolean,
) {
  ctx.save()
  ctx.translate(width / 2, height / 2)
  ctx.scale(width / 190, height / 100)
  plating(ctx)
  for (const segment of segments) {
    if (segment.health > 0 && segment.health < 4) scorch(ctx, segment, serial)
  }
  ctx.save()
  ctx.transform(1.05, 0, 0.04, 1, -1, -16)
  ctx.fillStyle = '#ffe27a'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.font = `italic 900 28px ${CEL_TYPE}`
  ctx.fillText(String(serial).padStart(2, '0'), 0, 0)
  ctx.restore()
  // A missing segment and a zero-health segment leave the same torn rim.
  // The original arch is already finished and never gets a torn edge.
  const missing = intactSegments.filter(
    ({ offsetX, offsetY }) => !segments.some((s) => s.offsetX === offsetX && s.offsetY === offsetY && s.health > 0),
  )
  if (isolated) {
    // Damage never spills past the block's own outline.
    path(ctx, OUTLINE, null, 4.5)
    if (missing.length) shear(ctx, missing, serial)
    chamfer(ctx)
  } else {
    for (const { offsetX, offsetY } of missing) tornEdge(ctx, offsetX, offsetY)
  }
  ctx.restore()
}
