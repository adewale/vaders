// Shared ink and light from the original Vaders film.cjs.
export const INK = '#100e25'
export const CREAM = '#fffef1'
export const MILK = '#fff8db'
export const YELLOW = '#ffeb62'
export const ORANGE = '#ff8638'
export const RED = '#ee3d37'
export const TAU = Math.PI * 2

export type Brush = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D

export function noise(n: number): number {
  const z = Math.sin(n * 125.2113 + 5.2) * 39863.015
  return z - Math.floor(z)
}

// Parse each fixed drawing once, on first paint. Importing the renderer in a
// non-browser environment doesn't require a canvas or a Path2D implementation.
export function shape(data: string): () => Path2D {
  let path: Path2D | undefined
  return () => {
    path ??= new Path2D(data)
    return path
  }
}

// One small surface per fixed drawing at film resolution, shared by all
// sizes and positions. Older browsers can paint the same paths directly.
export function stamp(halfWidth: number, top: number, bottom: number, draw: (ctx: Brush) => void) {
  let image: ImageBitmap | undefined
  return (ctx: CanvasRenderingContext2D) => {
    if (!image && typeof OffscreenCanvas === 'function') {
      const tile = new OffscreenCanvas(halfWidth * 2, bottom - top)
      const brush = tile.getContext('2d')
      if (brush) {
        brush.translate(halfWidth, -top)
        brush.lineJoin = 'round'
        brush.lineCap = 'round'
        draw(brush)
        image = tile.transferToImageBitmap()
      }
    }
    if (image) ctx.drawImage(image, -halfWidth, top)
    else draw(ctx)
  }
}

export function stroke(ctx: Brush, path: Path2D, color: string, width: number): void {
  ctx.lineWidth = width
  ctx.strokeStyle = color
  ctx.stroke(path)
}

export function paint(ctx: Brush, path: Path2D, color: string, width = 0, border = INK): void {
  ctx.fillStyle = color
  ctx.fill(path)
  if (width) stroke(ctx, path, border, width)
}

// Only the main light sources use gradients. The moving fragments use flat ink.
export function glow(
  ctx: Brush,
  x: number,
  y: number,
  radius: number,
  color: string,
  alpha: number,
  stretch = 1,
): void {
  const light = ctx.createRadialGradient(0, 0, 0, 0, 0, radius)
  light.addColorStop(0, color)
  if (/^#[\da-f]{6}$/i.test(color)) {
    light.addColorStop(0.24, `${color}96`)
    light.addColorStop(1, `${color}00`)
  } else {
    light.addColorStop(1, 'transparent')
  }
  ctx.save()
  try {
    ctx.translate(x, y)
    ctx.scale(1, stretch)
    ctx.globalAlpha *= alpha
    ctx.globalCompositeOperation = 'lighter'
    ctx.fillStyle = light
    ctx.fillRect(-radius, -radius, radius * 2, radius * 2)
  } finally {
    ctx.restore()
  }
}
