import { CREAM, glow, INK, MILK, noise, ORANGE, paint, shape, stamp, stroke, TAU, YELLOW } from './celEffectsInk'

// Original film.cjs boom() drawings. All coordinates below are in film pixels.
const RADIUS = 220
const PUFF =
  'M-39 6 Q-56 -16 -31 -23 Q-29 -43 -5 -37 Q15 -49 28 -27 Q47 -25 38 -3 Q52 10 29 21 Q26 41 6 34 Q-16 50 -27 26 Q-48 26 -39 6Z'
const cloud = shape(PUFF)
const cloudLight = shape(
  'M-38 3 Q-45 -14 -28 -19 Q-22 -38 -6 -32 Q9 -47 25 -24 Q39 -22 32 -6 Q39 2 20 14 Q14 3 2 15 Q-5 28 -16 13 Q-26 5 -31 14Z',
)
const cloudRim = shape('M-30 -10 Q-35 -14 -24 -20 Q-18 -31 -4 -25 Q8 -41 22 -22 Q6 -26 1 -12 Q-11 -21 -20 -6Z')
const chip = shape('M-12 0 L6 -6 13 5 -8 5Z')
const glint = shape('M-12 0 L6 -6 5 0Z')
const ember = shape('M-27 0 L-1 -4 10 0 2 4Z')
const flash = shape('M-144 0 L-35 -35 0 -209 35 -35 144 0 35 35 0 209 -35 35Z')

function cloudCel(hot: boolean) {
  return stamp(48, -46, 46, (ctx) => {
    paint(ctx, cloud(), hot ? '#df3925' : '#554055', 4.4)
    paint(ctx, cloudLight(), hot ? ORANGE : '#8d5d61')
    paint(ctx, cloudRim(), hot ? YELLOW : '#ffc076')
  })
}

const fire = cloudCel(true)
const smoke = cloudCel(false)

function star(points: number, radius: number, seed: number, valley = 0.3): Path2D {
  const path = new Path2D()
  for (let i = 0; i < points * 2; i++) {
    const angle = (i * Math.PI) / points + seed * 0.2 + ((noise(i + seed) - 0.5) * 0.8) / points
    const length = (0.56 + noise(4 * i + seed) * 0.6) * radius * (i % 2 ? valley : 1)
    path.lineTo(length * Math.cos(angle), length * Math.sin(angle))
  }
  path.closePath()
  return path
}

function makeBurst(seed: number) {
  const shards = Array.from({ length: 16 }, (_, i) => {
    const angle = (i * TAU) / 16 + 0.2 * noise(i + seed)
    const distance = 52 + 148 * noise(seed + i)
    return {
      angle,
      dx: distance * Math.cos(angle),
      dy: distance * Math.sin(angle),
      fall: Math.min(102, RADIUS - distance),
      size: 1 + Math.sin(i * 4) * 0.49,
    }
  })
  const lobes = Array.from({ length: 10 }, (_, i) => {
    const angle = (i * TAU) / 10
    const distance = (0.46 + noise(i * 17 + seed) * 0.36) * 76
    return {
      angle: angle * 0.1,
      dx: distance * Math.cos(angle),
      dy: distance * Math.sin(angle),
      size: 0.6 + noise(27 * i + seed) * 0.85,
      coolAt: 0.35 + noise(i + seed) * 0.22,
      goneAt: 0.76 + noise(i * 5 + seed) * 0.24,
      // Where a cooling puff comes apart, and how long each piece lasts.
      tufts: Array.from({ length: 5 }, (_, j) => {
        const turn = (j * TAU) / 5 + noise(i * 7 + j * 3 + seed)
        return {
          x: 23 * Math.cos(turn),
          y: 17 * Math.sin(turn),
          size: 0.5 + noise(i * 3 + j * 13 + seed) * 0.2,
          life: 0.55 + noise(i * 13 + j * 29 + seed) * 0.45,
        }
      }),
      drift: 0.6 + noise(i * 11 + seed) * 0.8,
    }
  })
  return {
    shards,
    lobes,
    rays: star(16, 188, seed, 0.29),
    gold: star(16, 169, seed),
    corona: star(13, 140, seed * 0.4, 0.45),
    core: star(9, 115, seed),
  }
}

type Burst = ReturnType<typeof makeBurst>
// Keep the geometry across cels, including repeated paints of a single tick.
// No animation clock or canvas is retained. A replay can start on any cel.
const bursts = new Map<number, Burst>()
function burstFor(seed: number): Burst {
  const cached = bursts.get(seed)
  if (cached) return cached
  if (bursts.size >= 32) bursts.delete(bursts.keys().next().value!)
  const burst = makeBurst(seed)
  bursts.set(seed, burst)
  return burst
}

function drawShockwave(ctx: CanvasRenderingContext2D, age: number, spread: number): void {
  const remaining = 1 - age
  glow(ctx, 0, 0, Math.min(RADIUS, 175 * (0.7 + spread)), ORANGE, 0.45 * remaining)
  const scale = 0.3 + spread * 0.9 + age * 0.6
  const lower = new Path2D()
  lower.ellipse(0, 0, 128 * scale, 128 * scale * 0.76, 0.3, 0.2, 2.5)
  stroke(ctx, lower, age < 0.15 ? MILK : ORANGE, 7 * remaining)
  const upper = new Path2D()
  upper.ellipse(0, 0, 145 * scale, 145 * scale * 0.76, 0.3, 3.5, 5.28)
  stroke(ctx, upper, YELLOW, 5 * remaining)
}

function drawShards(ctx: CanvasRenderingContext2D, burst: Burst, age: number, tint: string): void {
  const travel = 1 - (1 - age) ** 4
  for (let i = 0; i < burst.shards.length; i++) {
    const shard = burst.shards[i]
    const metal = i % 3 === 0
    const scale = (1 - age) ** 0.7 * shard.size * (metal ? 2.1 : 1.25)
    ctx.save()
    try {
      ctx.translate(shard.dx * travel, shard.dy * travel + shard.fall * age * age)
      ctx.rotate(metal ? shard.angle + age * (i % 2 ? 7 : -6) : shard.angle)
      ctx.scale(scale, scale)
      if (metal) {
        // Plating keeps its ship's colour, so you can see what you hit.
        paint(ctx, chip(), tint, 3.2)
        paint(ctx, glint(), CREAM)
      } else {
        paint(ctx, ember(), i % 2 ? YELLOW : MILK)
      }
    } finally {
      ctx.restore()
    }
  }
}

function drawClouds(ctx: CanvasRenderingContext2D, burst: Burst, age: number, spread: number): void {
  const swell = Math.min(1, Math.sin((Math.PI / 2) * Math.min(1, age / 0.3)))
  for (const lobe of burst.lobes) {
    if (age >= lobe.goneAt) continue
    const hot = age < lobe.coolAt
    // How far this puff has broken up, from whole to nothing.
    const worn = hot ? 0 : (age - lobe.coolAt) / (lobe.goneAt - lobe.coolAt)
    const scale = lobe.size * swell
    ctx.save()
    try {
      ctx.translate(lobe.dx * spread * (1 + age * 0.9), lobe.dy * spread * (1 + age * 0.3) - age * 92 * lobe.drift)
      ctx.rotate(lobe.angle + worn * 0.35 * (lobe.dx < 0 ? -1 : 1))
      ctx.scale(scale, scale)
      if (hot) fire(ctx)
      else if (worn < 0.16) smoke(ctx)
      else drawSmoke(ctx, lobe.tufts, (worn - 0.16) / 0.84)
    } finally {
      ctx.restore()
    }
  }
}

type Tuft = { x: number; y: number; size: number; life: number }

/** Smoke thins into tufts, which drift apart and shrink. They share one outline while they touch. */
function drawSmoke(ctx: CanvasRenderingContext2D, tufts: Tuft[], worn: number): void {
  const pass = (draw: () => void) => {
    for (const { x, y, size, life } of tufts) {
      const left = 1 - worn / life
      if (left <= 0.12) continue
      const scale = size * left ** 0.6 * 1.25
      ctx.save()
      ctx.translate(x * (1 + worn * 0.7), y * (1 + worn * 0.7))
      ctx.scale(scale, scale)
      draw()
      ctx.restore()
    }
  }
  pass(() => stroke(ctx, cloud(), INK, 7))
  pass(() => paint(ctx, cloud(), '#554055'))
  pass(() => paint(ctx, cloudLight(), '#8d5d61'))
  if (worn < 0.5) pass(() => paint(ctx, cloudRim(), '#c78a72'))
}

/** An inked blast, with size measured as the peak radius in logical pixels. */
export function drawCelExplosion(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  progress: number,
  size: number,
  seed: number,
  tint = '#53617b',
): void {
  if (progress < 0 || progress >= 1 || size <= 0) return
  const burst = burstFor(seed)
  // Clouds are held drawings. Light and shrapnel move on every frame.
  const cel = Math.floor(progress * 18) / 18
  const age = progress
  const reachAt = (time: number) => 1 - (1 - Math.min(1, time * 3.5)) ** 3
  const spread = reachAt(age)
  ctx.save()
  try {
    ctx.translate(x, y)
    ctx.scale(size / RADIUS, size / RADIUS)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'medium'
    if (age < 0.47) drawShockwave(ctx, age, spread)
    drawShards(ctx, burst, age, tint)
    if (age <= 0.38) {
      const scale = (0.63 + spread * 0.49) * (1 - age)
      ctx.save()
      try {
        ctx.rotate(0.125 + seed)
        ctx.scale(scale, scale)
        paint(ctx, burst.rays, ORANGE, 3.6, '#9a1625')
        paint(ctx, burst.gold, YELLOW)
      } finally {
        ctx.restore()
      }
    }
    if (cel > 0) drawClouds(ctx, burst, cel, reachAt(cel))
    if (age < 0.36) {
      const scale = 1 - age * 2.7
      ctx.save()
      try {
        ctx.rotate(seed)
        ctx.scale(scale, scale)
        paint(ctx, burst.corona, YELLOW, 1.5, ORANGE)
        paint(ctx, burst.core, CREAM)
        glow(ctx, 0, 0, 92, YELLOW, 0.9)
      } finally {
        ctx.restore()
      }
    }
    if (age < 0.13) {
      ctx.rotate(0.15)
      ctx.scale(1 - age * 4, 1 - age * 4)
      paint(ctx, flash(), CREAM)
    }
  } finally {
    ctx.restore()
  }
}
