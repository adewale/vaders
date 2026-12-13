import type { DrawCommand } from './canvasRenderer'

// Four fixed slot hues and one enemy glow. Position and pulse are applied
// at draw time so even a busy volley shares the same five small images.
const glows = new Map<string | null, OffscreenCanvas>()

export function bulletGlow(cx: number, cy: number, slotColor: string | null, alpha: number): DrawCommand {
  const color = slotColor ?? '#ff431e'
  const radius = slotColor ? 12 : 18
  const kind = 'bullet-glow'
  const compositeOp = 'lighter'
  if (typeof OffscreenCanvas !== 'undefined') {
    let image = glows.get(slotColor)
    if (!image) {
      const canvas = new OffscreenCanvas(radius * 2, radius * 2)
      const ctx = canvas.getContext('2d')
      if (ctx) {
        const gradient = ctx.createRadialGradient(radius, radius, 0, radius, radius, radius)
        gradient.addColorStop(0, color)
        gradient.addColorStop(1, `${color}00`)
        ctx.fillStyle = gradient
        ctx.fillRect(0, 0, canvas.width, canvas.height)
        glows.set(slotColor, canvas)
        image = canvas
      }
    }
    if (image) return { type: 'image', x: cx - radius, y: cy - radius, image, alpha, kind, compositeOp }
  }
  return {
    type: 'radial',
    cx,
    cy,
    radius,
    stops: [
      { offset: 0, color, alpha },
      { offset: 1, color, alpha: 0 },
    ],
    kind,
    compositeOp,
  }
}
