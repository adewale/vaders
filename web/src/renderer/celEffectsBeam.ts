import { CREAM, glow, MILK, noise, paint, stroke, TAU } from './celEffectsInk'

const motes = Array.from({ length: 22 }, (_, i) => ({
  phase: noise(i * 8),
  offset: noise(5 * i + 6) * 2 - 1,
  length: 4 + noise(i * 8.3) * 10,
}))

function drawRings(ctx: CanvasRenderingContext2D, radius: number, height: number, seconds: number): void {
  const hoops = new Path2D()
  const highlights = new Path2D()
  for (let i = 0; i < 6; i++) {
    const z = 1 - ((seconds * 1.2 + i / 6) % 1)
    const y = height * z
    const rx = radius * (0.3 + 0.68 * z)
    const ry = rx * 0.18
    hoops.moveTo(rx, y)
    hoops.ellipse(0, y, rx, ry, 0, 0, TAU)
    highlights.moveTo(rx, y)
    highlights.ellipse(0, y, rx, ry, 0, 0, Math.PI)
  }
  stroke(ctx, hoops, '#f479ff', 2.2)
  stroke(ctx, highlights, '#ffe9ff', 1.1)
}

function drawMotes(ctx: CanvasRenderingContext2D, radius: number, height: number, seconds: number): void {
  const streaks = new Path2D()
  const glints = new Path2D()
  for (const [i, mote] of motes.entries()) {
    const z = 1 - ((seconds * 0.58 + mote.phase) % 1)
    const x = mote.offset * radius * (0.22 + 0.64 * z)
    const y = z * height
    streaks.moveTo(x, y)
    streaks.lineTo(x, y + mote.length)
    if (i % 3 !== 0) continue
    glints.moveTo(x, y - 3)
    glints.lineTo(x + 0.6, y - 0.6)
    glints.lineTo(x + 2, y)
    glints.lineTo(x + 0.6, y + 0.6)
    glints.lineTo(x, y + 3)
    glints.lineTo(x - 0.6, y + 0.6)
    glints.lineTo(x - 2, y)
    glints.lineTo(x - 0.6, y - 0.6)
    glints.closePath()
  }
  stroke(ctx, streaks, '#ffdfffcc', 0.85)
  paint(ctx, glints, CREAM)
}

/** The whole lane is fatal. Keep the film's tapered light inside fixed, bright boundaries. */
export function drawCelBeam(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tick: number,
): void {
  if (w <= 0 || h <= 0) return
  const r = w / 2
  const seconds = tick / 30
  ctx.save()
  try {
    ctx.translate(x + r, y)
    const lane = new Path2D()
    lane.rect(-r, 0, w, h)
    ctx.clip(lane)

    const light = ctx.createLinearGradient(-r, 0, r, 0)
    light.addColorStop(0, '#ffd9ffbc')
    light.addColorStop(0.25, '#ca4dffc2')
    light.addColorStop(0.5, '#6a24b065')
    light.addColorStop(0.75, '#c748ffb8')
    light.addColorStop(1, '#ffe0ffce')
    ctx.fillStyle = light
    ctx.fill(lane)
    stroke(ctx, lane, '#ff95ff', 3)

    const funnel = new Path2D()
    for (const side of [-1, 1]) {
      funnel.moveTo(side * r * 0.22, 0)
      funnel.lineTo(side * r * 0.86, h)
    }
    stroke(ctx, funnel, '#ed72ff', 2.6)
    stroke(ctx, funnel, MILK, 1.1)
    drawMotes(ctx, r, h, seconds)
    drawRings(ctx, r, h, seconds)
    glow(ctx, 0, 0, r * 1.1, '#ee56fe', 0.8, 0.8)
    glow(ctx, 0, h, r * 1.6, '#c540ff', 0.8, 0.3)
  } finally {
    ctx.restore()
  }
}
