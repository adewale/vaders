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

/**
 * The whole lane is fatal, so its walls stay bright and upright. Only the hood
 * at the top narrows, to join the light to the lens that throws it.
 */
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

    const inset = r - 1.5
    const wall = `L${inset} ${h}`
    const hood = `C${r * 0.42} 9 ${inset} 6 ${inset} 25`
    const column = new Path2D(
      `M${r * 0.3} -4 ${hood} ${wall} H${-inset} L${-inset} 25 C${-inset} 6 ${-r * 0.42} 9 ${-r * 0.3} -4Z`,
    )
    const light = ctx.createLinearGradient(-r, 0, r, 0)
    light.addColorStop(0, '#f3a6ffa8')
    light.addColorStop(0.2, '#a63df094')
    light.addColorStop(0.5, '#6a24b04a')
    light.addColorStop(0.8, '#a63df094')
    light.addColorStop(1, '#f3a6ffa8')
    ctx.fillStyle = light
    ctx.fill(column)

    // Shafts from the lens, crossing slowly like a lighthouse seen from below.
    for (let i = 0; i < 3; i++) {
      const sway = Math.sin(seconds * 1.3 + i * 2.1) * r * 0.55
      ctx.fillStyle = '#ffd6ff2e'
      ctx.fill(new Path2D(`M${-r * 0.1} 0 H${r * 0.1} L${sway + r * 0.3} ${h} H${sway - r * 0.3}Z`))
    }
    const walls = new Path2D(
      `M${r * 0.3} -4 ${hood} ${wall} M${-r * 0.3} -4 C${-r * 0.42} 9 ${-inset} 6 ${-inset} 25 V${h}`,
    )
    stroke(ctx, walls, '#e85cff', 3.4)
    stroke(ctx, walls, MILK, 1.2)
    drawMotes(ctx, r, h, seconds)
    drawRings(ctx, r, h, seconds)
    glow(ctx, 0, 0, r * 0.8, '#ee56fe', 0.8, 1)
    glow(ctx, 0, h, r * 1.6, '#e07bff', 0.9, 0.3)
  } finally {
    ctx.restore()
  }
}
