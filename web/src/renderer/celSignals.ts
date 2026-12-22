import { artwork, INK, label, paint, spark, WHITE } from './celHudArt'

// The small in-flight signs: where a diver will land, how long a tractor beam
// has left, how much armour a flagship section keeps and who is who. Each sits
// on an ink plate, so it reads over cloud, sky and explosion alike.

export type CelSignal =
  | { kind: 'dive-lock'; x: number; y: number; width: number; tint: string; committed: boolean; tick: number }
  | { kind: 'tractor-time'; x: number; y: number; width: number; left: number; tint: string }
  | { kind: 'flagship-hp'; x: number; y: number; count: number; tint: string }
  | { kind: 'rescue-trail'; x: number; y: number; tint: string }
  | { kind: 'snare'; x: number; y: number; tint: string; tick: number }
  | {
      kind: SignKind
      x: number
      y: number
      width: number
      size: number
      text: string
      tint: string
      dark: boolean
      rim?: string
      alpha?: number
    }

type SignKind =
  | 'player-overlap-number'
  | 'player-shield-label'
  | 'player-returning-label'
  | 'player-captured-label'
  | 'player-respawn-label'
  | 'wave-flash-fight'

/** A slanted plate around (0, 0), in the same shape as the player chips. */
function plate(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const lean = height * 0.16
  ctx.beginPath()
  ctx.moveTo(-width / 2 + lean, -height / 2)
  ctx.lineTo(width / 2 + lean, -height / 2)
  ctx.lineTo(width / 2 - lean, height / 2)
  ctx.lineTo(-width / 2 - lean, height / 2)
  ctx.closePath()
}

function drawLock(ctx: CanvasRenderingContext2D, c: Extract<CelSignal, { kind: 'dive-lock' }>) {
  ctx.translate(c.x, c.y)
  ctx.lineJoin = 'miter'
  const w = c.width / 2
  // Brackets mark the exact landing width. They close when the path is final.
  const reach = c.committed ? w : 13
  for (const [width, colour] of [
    [7, INK],
    [3.2, c.tint],
  ] as const) {
    ctx.strokeStyle = colour
    ctx.lineWidth = width
    ctx.beginPath()
    for (const side of [-1, 1]) {
      ctx.moveTo(side * (w - 1.6), -8)
      ctx.lineTo(side * (w - 1.6), 5)
      ctx.lineTo(side * (w - reach), 5)
    }
    ctx.stroke()
  }
  // An arrow falls into place on twos.
  ctx.translate(0, -9 + (Math.floor(c.tick / 4) % 3))
  ctx.lineJoin = 'round'
  paint(ctx, 'M-7 -3 H7 L0 6Z', c.tint, 3.4)
  ctx.fillStyle = c.tint
  ctx.fill(artwork('M-7 -3 H7 L0 6Z'))
}

// The beam meter counts down in fifths, like the terminal's.
const BEATS = 5

function drawTimer(ctx: CanvasRenderingContext2D, c: Extract<CelSignal, { kind: 'tractor-time' }>) {
  ctx.translate(c.x, c.y)
  plate(ctx, c.width, 13)
  ctx.fillStyle = INK
  ctx.fill()
  const pitch = (c.width - 6) / BEATS
  for (let i = 0; i < BEATS; i++) {
    ctx.save()
    ctx.translate((i - (BEATS - 1) / 2) * pitch, 0)
    plate(ctx, pitch - 2.2, 7.4)
    ctx.fillStyle = i < c.left ? c.tint : '#4b3166'
    ctx.fill()
    ctx.restore()
  }
}

function drawArmour(ctx: CanvasRenderingContext2D, c: Extract<CelSignal, { kind: 'flagship-hp' }>) {
  ctx.translate(c.x, c.y)
  plate(ctx, c.count * 7.4 + 4, 9)
  ctx.fillStyle = INK
  ctx.fill()
  for (let i = 0; i < c.count; i++) {
    ctx.save()
    ctx.translate((i - (c.count - 1) / 2) * 7.4, 0)
    plate(ctx, 5.2, 5)
    ctx.fillStyle = c.tint
    ctx.fill()
    ctx.restore()
  }
}

function drawTrail(ctx: CanvasRenderingContext2D, c: Extract<CelSignal, { kind: 'rescue-trail' }>) {
  ctx.translate(c.x, c.y)
  const fade = ctx.createLinearGradient(0, 0, 0, -44)
  fade.addColorStop(0, c.tint)
  fade.addColorStop(1, 'transparent')
  ctx.globalAlpha *= 0.7
  ctx.fillStyle = fade
  ctx.fill(artwork('M-2.4 0 L0 -44 2.4 0Z M-15 9 L-12 -26 -10 9Z M15 9 L12 -26 10 9Z'))
}

/** The leash of light a captor keeps its prisoner on. The captive hangs 5-21 units below. */
function drawSnare(ctx: CanvasRenderingContext2D, c: Extract<CelSignal, { kind: 'snare' }>) {
  ctx.translate(c.x, c.y)
  const cone = artwork('M-5 -5 H5 L21 25 Q0 32 -21 25Z')
  ctx.lineJoin = 'round'
  ctx.strokeStyle = INK
  ctx.lineWidth = 5
  ctx.stroke(cone)
  ctx.fillStyle = '#3c1c66'
  ctx.fill(cone)
  ctx.save()
  ctx.clip(cone)
  // Bands climb back to the hull, tightening as they go.
  for (let i = 0; i < 3; i++) {
    const down = 1 - ((c.tick / 26 + i / 3) % 1)
    const y = -5 + 32 * down
    ctx.beginPath()
    ctx.ellipse(0, y, 6 + 17 * down, 2 + 4 * down, 0, 0, Math.PI)
    ctx.strokeStyle = '#a94df0'
    ctx.lineWidth = 1.5 + 3 * down
    ctx.stroke()
  }
  ctx.restore()
  ctx.strokeStyle = c.tint
  ctx.lineWidth = 2
  ctx.stroke(cone)
  // The prisoner throws sparks at the walls.
  const kick = Math.floor(c.tick / 5)
  const side = kick % 2 ? 1 : -1
  spark(ctx, side * 17, 12 + ((kick * 5) % 9), 5, WHITE)
}

export function drawCelSignal(ctx: CanvasRenderingContext2D, c: CelSignal): void {
  switch (c.kind) {
    case 'dive-lock':
      drawLock(ctx, c)
      break
    case 'tractor-time':
      drawTimer(ctx, c)
      break
    case 'flagship-hp':
      drawArmour(ctx, c)
      break
    case 'rescue-trail':
      drawTrail(ctx, c)
      break
    case 'snare':
      drawSnare(ctx, c)
      break
    default:
      ctx.globalAlpha *= c.alpha ?? 1
      ctx.translate(c.x, c.y)
      ctx.lineJoin = 'round'
      plate(ctx, c.width, c.size)
      if (c.rim) {
        ctx.strokeStyle = c.rim
        ctx.lineWidth = 7
        ctx.stroke()
      }
      ctx.strokeStyle = INK
      ctx.lineWidth = 3.5
      ctx.stroke()
      ctx.fillStyle = c.dark ? '#161233' : c.tint
      ctx.fill()
      label(ctx, c.text, 0, 0, c.size * 0.82, c.width - 8, { fill: c.dark ? (c.tint ?? WHITE) : INK })
  }
}
