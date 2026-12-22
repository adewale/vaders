// The paths and paint order use the original film.cjs artwork's local coordinates.
export const INK = '#100e25'
export const WHITE = '#fffef1'
export const YELLOW = '#ffeb62'

/** Face and shade of each player's colour. */
export const CEL_CHIPS = {
  1: ['#56eeef', '#1f90bb'],
  2: ['#ffbe39', '#e97d17'],
  3: ['#ff83d8', '#b03c90'],
  4: ['#b6fb66', '#52ad43'],
} as const

type Paint = string | CanvasGradient

// Parse only the fixed artwork, once, on first paint (never at module load).
const paths = new Map<string, Path2D>()

export function artwork(d: string): Path2D {
  let path = paths.get(d)
  if (!path) {
    path = new Path2D(d)
    paths.set(d, path)
  }
  return path
}

export function paint(ctx: CanvasRenderingContext2D, d: string | Path2D, fill: Paint, stroke = 0, edge = INK): void {
  const path = typeof d === 'string' ? artwork(d) : d
  ctx.fillStyle = fill
  ctx.fill(path)
  if (stroke) {
    ctx.strokeStyle = edge
    ctx.lineWidth = stroke
    ctx.stroke(path)
  }
}

export function spark(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, color: string): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(radius, radius)
  paint(ctx, 'M-1 0 L-.24 -.24 0 -1.45 .24 -.24 1 0 .24 .24 0 1.45 -.24 .24Z', color)
  ctx.restore()
}

// The six outlines at their film offsets, combined so each paint pass needs one path.
const WORD = [
  'M0 0 H14 L22 28 30 0 H44 L29 42 H13Z',
  'M42 42 L53 0 H76 L87 42 H73 L71 33 H57 L55 42Z M59 23 H69 L64 7Z',
  'M90 0 H120 L131 10 V32 L121 42 H90Z M104 11 V31 H114 L118 27 V15 L114 11Z',
  'M135 0 H173 V10 H149 V16 H167 V25 H149 V32 H173 V42 H135Z',
  'M177 0 H211 L218 7 V21 L210 28 221 42 H205 L194 28 H191 V42 H177Z M191 10 V19 H204 V10Z',
  'M223 7 L230 0 H263 V11 H236 V15 L257 17 264 23 V35 L257 42 H223 V31 H251 V27 L230 25 223 19Z',
].join(' ')

/** Centred on (cx, cy). Including wings and ink the mark spans 406 × 54 units. */
export function drawCelLogo(ctx: CanvasRenderingContext2D, cx: number, cy: number, width: number): void {
  const word = artwork(WORD)
  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(width / 406, width / 406)
  ctx.translate(0, -25) // top rim at -2, bottom of the drop shadow at 52
  ctx.lineJoin = 'round'
  for (const side of [-1, 1]) {
    ctx.save()
    ctx.scale(side, 1)
    paint(ctx, 'M128 7 L203 8 L141 15 135 18 186 18 131 25 125 29 159 30 128 35Z', '#ffbe27')
    spark(ctx, 174, 22, 5, WHITE)
    ctx.restore()
  }

  ctx.transform(1, 0, -0.21, 1, -125, 0)
  ctx.translate(0, 5)
  paint(ctx, word, '#9a2540', 10)
  ctx.translate(0, -5)
  paint(ctx, word, '#b32233', 4, '#b32233')
  paint(ctx, word, '#fff7bc', 2.8, '#fff7bc')

  const sun = ctx.createLinearGradient(0, 0, 0, 42)
  sun.addColorStop(0, '#fff8ac')
  sun.addColorStop(1 / 3, '#ffda33')
  sun.addColorStop(2 / 3, '#ff9827')
  sun.addColorStop(1, '#f94526')
  paint(ctx, word, sun)
  ctx.clip(word)
  ctx.fillStyle = '#ffeda2'
  ctx.fillRect(0, 19, 264, 2)
  ctx.fillStyle = WHITE
  ctx.fillRect(0, 2, 264, 1.5)
  ctx.restore()
}

/** Exo 2 Black Italic, cut like the logo. art/cel/type holds it, with even figures. */
export const CEL_TYPE = '"Exo 2", "Liberation Sans", Arial, sans-serif'
const LEAN = 0.14 // the slant already in the letters

interface Lettering {
  fill?: Paint
  stroke?: number
  edge?: string
  slant?: number
  stretch?: number
}

/** Centre the capitals (including the shear), keeping long scores inside their column. */
export function label(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  width: number,
  { fill = WHITE, stroke = 0, edge = INK, slant = 0.18, stretch = 1 }: Lettering = {},
): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.transform(stretch, 0, (LEAN - slant) * stretch, 1, 0, 0)
  ctx.font = `italic 900 ${size}px ${CEL_TYPE}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  const baseline = size * 0.35
  if (stroke) {
    ctx.strokeStyle = edge
    ctx.lineWidth = stroke
    ctx.strokeText(text, 0, baseline, width / stretch)
  }
  ctx.fillStyle = fill
  ctx.fillText(text, 0, baseline, width / stretch)
  ctx.restore()
}
