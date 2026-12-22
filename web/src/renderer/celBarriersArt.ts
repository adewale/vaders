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
  path(ctx, 'M71 -45 H90 V-26Z M22 5 L32 16 V44 H22Z', '#238268')
  path(ctx, 'M74 -43 H88 V-40Z M23 9 L26 14 V40 L23 43Z', '#6fdd84')
  path(ctx, 'M26 24 H32 M26 29 H32 M26 34 H32', null, 2.3, '#21414a')
  path(ctx, 'M42 -45 L54 -25 68 -14 68 25 M39 18 L67 16 M68 -14 L89 -18', null, 2.1, '#21414a')
  path(ctx, 'M70 -12 L86 -15 86 5 78 8Z', '#6fdd84')
  path(ctx, 'M36 25 L91 24 91 39 36 39Z', '#1d2739', 2.5)
  path(ctx, 'M38 37 L44 27 H54 L48 37Z M55 37 L61 27 H71 L65 37Z M72 37 L78 27 H88 L82 37Z', '#ffbe27')
  rivet(ctx, 76, 16, 2.8)
  rivet(ctx, 52, -13, 2.6)
  path(ctx, 'M55 -37 L67 -24 M51 -38 L58 -30 M82 10 L76 6', null, 1.5, '#446753')
}

function plating(ctx: Context) {
  path(ctx, 'M-93 -48 H93 V48 H21 V-2 H-21 V48 H-93Z', '#183f4c', 4)
  path(ctx, 'M-90 37 V-18 L-60 -47 H60 L90 -18 V37 H36 V15 L19 -6 H-19 L-36 15 V37Z', '#3cba73', 3.5)
  path(ctx, 'M-86 -18 L-58 -45 H59 L83 -22 -62 -27 -86 -6Z', '#a4e672')
  path(ctx, 'M-84 -19 L-58 -45 H53 L-50 -40 -70 -25Z', '#e2ffac')
  path(ctx, 'M-88 24 H-68 V-7 L-43 -21 H67 V24 H88 V35 H40 V13 L21 -9 H-21 L-40 13 V35 H-88Z', '#238268')
  path(ctx, 'M-52 -23 H52 L66 -12 57 -7 H-57 L-66 -12Z', '#45bf70')
  for (const side of [-1, 1]) {
    ctx.save()
    ctx.scale(side, 1)
    flank(ctx)
    ctx.restore()
  }

  path(ctx, 'M-28 -41 H28 L36 -29 24 -10 H-24 L-36 -29Z', '#166062', 2.8)
}

// A hit deepens the same crater. Keep the hot core and the torn green lip
// opaque so even a one-hit segment reads differently from open space.
function scorch(ctx: Context, { offsetX: col, offsetY: row, health }: BarrierSegment) {
  ctx.save()
  const size = health === 3 ? 0.58 : health === 2 ? 0.84 : 1
  if (col === 2 && row === 0) {
    // Chip the lower rim of the badge, leaving its digits legible.
    ctx.translate(0, -10)
    ctx.scale(size * 0.85, size * 0.72)
  } else {
    ctx.translate((col - 2) * 38, row === 0 ? -28 : row * 50 - 31)
    ctx.rotate(((col + 3 * row) % 4) * 1.3 - 1.3)
    ctx.scale(size, size)
  }
  path(ctx, 'M-24 -5 L-11 -8 -13 -17 4 -10 12 -17 8 -5 23 0 10 3 6 16 1 8 -10 14 -9 4Z', '#164d4c')
  path(ctx, 'M-10 -4 L1 -10 10 -4 12 4 -3 9 -11 3Z', '#192237')
  path(ctx, 'M-9 3 L-4 10 5 8', null, 2, '#9ccd67')
  if (health === 1) {
    path(ctx, 'M-6 -5 L0 -8 9 -3 6 4 -5 6Z M4 -5 L16 -14 10 -5Z M-6 3 L-14 15 -11 5Z', '#ed5a29')
    path(ctx, 'M-4 -6 L5 -3 -4 2Z', '#ffeb62')
  } else if (health === 2) {
    path(ctx, 'M-6 -7 L8 -3 -5 5Z', '#ff9b29')
  } else {
    path(ctx, 'M-4 -6 L5 -3 -4 2Z', '#f59629')
  }
  ctx.restore()
}

function tornEdge(ctx: Context, col: number, row: number) {
  // The live-cell clip keeps only the outward half of these strokes.
  ctx.save()
  ctx.translate(col * 38 - 95, row * 50 - 50)
  const edge = 'M0 0 H11 L16 -3 19 0 H38 V17 L41 22 38 26 V50 H22 L19 53 14 50 H0 V36 L-3 28 0 25Z'
  path(ctx, edge, null, 9, '#164d4c')
  path(ctx, edge, null, 5)
  path(ctx, 'M7 -4 L16 -7 12 -4Z M41 27 L45 22 41 35Z M29 53 L19 57 23 53Z M-4 17 L-7 28 -4 24Z', '#9ccd67')
  ctx.restore()
}

// Teeth of sheared plate, deterministic for each cell so nothing shimmers.
function wound(col: number, row: number): string {
  const points: string[] = []
  const bite = (n: number) => {
    const z = Math.sin((n + col * 13 + row * 71) * 12.9898) * 43758.5453
    return z - Math.floor(z)
  }
  // Walk round the missing cell, reaching a few units into its neighbours.
  const walk = (steps: number, at: (t: number, out: number) => [number, number], salt: number) => {
    for (let i = 0; i < steps; i++) {
      const out = i % 2 ? 4.5 + 5 * bite(salt + i) : 0.5 + 1.5 * bite(salt + i)
      const t = (i + 0.25 + 0.5 * bite(salt + 40 + i)) / steps
      points.push(
        at(t, out)
          .map((v) => v.toFixed(1))
          .join(' '),
      )
    }
  }
  walk(6, (t, out) => [t * 38, -out], 1)
  walk(8, (t, out) => [38 + out, t * 50], 11)
  walk(6, (t, out) => [38 - t * 38, 50 + out], 21)
  walk(8, (t, out) => [-out, 50 - t * 50], 31)
  return `M${points.join('L')}Z`
}

/** Shear a jagged hole. Only for a private surface, because it erases. */
function shear(ctx: Context, col: number, row: number) {
  const edge = wound(col, row)
  ctx.save()
  ctx.translate(col * 38 - 95, row * 50 - 50)
  path(ctx, edge, null, 11, '#164d4c')
  path(ctx, edge, null, 7.5, '#8fd968')
  path(ctx, edge, null, 5.5)
  ctx.globalCompositeOperation = 'destination-out'
  path(ctx, edge, INK)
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
    if (segment.health > 0 && segment.health < 4) scorch(ctx, segment)
  }
  ctx.save()
  ctx.transform(1.05, 0, 0.04, 1, -1, -16)
  ctx.fillStyle = '#c2ff8c'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.font = `italic 900 28px ${CEL_TYPE}`
  ctx.fillText(String(serial).padStart(2, '0'), 0, 0)
  ctx.restore()
  // A missing segment and a zero-health segment leave the same torn rim.
  // The original arch is already finished and never gets a torn edge.
  for (const { offsetX, offsetY } of intactSegments) {
    if (!segments.some((s) => s.offsetX === offsetX && s.offsetY === offsetY && s.health > 0)) {
      if (isolated) shear(ctx, offsetX, offsetY)
      else tornEdge(ctx, offsetX, offsetY)
    }
  }
  ctx.restore()
}
