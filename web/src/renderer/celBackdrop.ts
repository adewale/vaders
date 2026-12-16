import blueUrl from '../../../art/cel/sky-blue.webp'
import redUrl from '../../../art/cel/sky-red.webp'
import stationUrl from '../../../art/cel/sky-station.webp'
import { waveColors } from '../../../client-core/src/animation/waveTheme'
import { chapterWave } from '../../../shared/chapter'

const WIDTH = 960
const HEIGHT = 576

interface Sky {
  url: string
  filmWave: number
  ready?: Promise<void>
  image?: HTMLImageElement
}

const blue: Sky = { url: blueUrl, filmWave: 5 }
const red: Sky = { url: redUrl, filmWave: 7 }
const station: Sky = { url: stationUrl, filmWave: 8 }

function skyFor(stage: number): Sky {
  if (stage <= blue.filmWave) return blue
  if (stage <= red.filmWave) return red
  return station
}

async function decode(sky: Sky) {
  const image = new Image()
  image.src = sky.url
  await image.decode()
  sky.image = image
}

function load(sky: Sky) {
  sky.ready ??= decode(sky).catch(() => {
    // Retry at the next preload, never on every animation frame.
    sky.ready = undefined
  })
  return sky.ready
}

/** Wait for the current painting only. Give the next one a wave's head start. */
export function preloadCelBackdrop(wave: number): Promise<void> {
  if (typeof Image === 'undefined') return Promise.resolve()
  const current = skyFor(chapterWave(wave))
  const ready = load(current)
  const next = skyFor(chapterWave(wave + 1))
  if (next !== current) void load(next)
  return ready
}

function paintSky(ctx: CanvasRenderingContext2D, sky: Sky, seconds: number): boolean {
  if (!sky.image) return false
  // Bounded overscan keeps both the small moon and the sunrise in frame.
  const dx = Math.sin(seconds * 0.3) * (sky === blue ? 7 : -5.6)
  const dy = Math.sin(seconds * 0.1) * 2.5
  ctx.imageSmoothingEnabled = true
  try {
    ctx.drawImage(sky.image, dx - 16, dy - 10, WIDTH + 32, HEIGHT + 20)
    return true
  } catch {
    // A discarded image should never interrupt the rest of the frame.
    sky.image = undefined
    sky.ready = undefined
    return false
  }
}

// Reuse the film's star positions, sizes and depth order on every client.
function seed(n: number) {
  const v = Math.sin(n * 125.2113 + 5.2) * 39863.015
  return v - Math.floor(v)
}

const stars = Array.from({ length: 172 }, (_, i) => ({
  x: seed(i * 3 + 2) * WIDTH,
  y: seed(i + 187) * HEIGHT,
  radius: 0.24 + seed(i * 2 + 8) * 0.875,
  dx: (4 + (i % 15)) / 2,
  dy: (6 + 7 * (i % 4)) / 2,
}))

const spark =
  typeof Path2D === 'undefined'
    ? undefined
    : new Path2D('M-1 0 L-.125 -.125 0 -1.45 .125 -.125 1 0 .125 .125 0 1.45 -.125 .125 Z')

function drawStars(ctx: CanvasRenderingContext2D, seconds: number, tint: string) {
  // Twinkle on twos at 24 fps, with continuous drift between cels.
  const phase = Math.floor(seconds * 12) * 0.21
  const glow = spark && ctx.createRadialGradient(0, 0, 0, 0, 0, 2.2)
  glow?.addColorStop(0, '#2ebdf878')
  glow?.addColorStop(0.24, '#2ebdf842')
  glow?.addColorStop(1, '#2ebdf800')
  ctx.globalCompositeOperation = 'lighter'
  for (let i = 0; i < stars.length; i++) {
    const star = stars[i]
    const x = (star.x + seconds * star.dx) % WIDTH
    const y = (star.y + seconds * star.dy) % HEIGHT
    const light = 0.54 + 0.39 * Math.sin(i + phase)
    ctx.globalAlpha = light
    if (i % 12 === 2 && spark && glow) {
      const r = star.radius * (1.2 + light * 2.3)
      ctx.save()
      try {
        ctx.translate(x, y)
        ctx.scale(r, r)
        ctx.fillStyle = glow
        ctx.fillRect(-2.2, -2.2, 4.4, 4.4)
        ctx.fillStyle = '#afffff'
        ctx.fill(spark)
      } finally {
        ctx.restore()
      }
    } else {
      // A subpixel dab with the same area as the film's round dot.
      const r = star.radius * 0.886
      ctx.fillStyle = i % 5 === 0 ? '#fff8db' : i % 3 === 0 ? tint : '#bce9ff'
      ctx.fillRect(x - r, y - r, r * 2, r * 2)
    }
  }
}

/** Draw in logical pixels. A zero tick holds the entire sky still. */
export function drawCelBackdrop(ctx: CanvasRenderingContext2D, wave: number, tick: number): void {
  const stage = chapterWave(wave)
  const sky = skyFor(stage)
  const seconds = tick / 30
  const [hue, tint] = waveColors(wave)
  ctx.save()
  try {
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = 1
    if (!paintSky(ctx, sky, seconds)) {
      ctx.fillStyle = '#080a1b'
      ctx.fillRect(0, 0, WIDTH, HEIGHT)
    } else if (stage !== sky.filmWave) {
      // Keep the three original shots colour-true. Tint their lead-in waves.
      ctx.fillStyle = hue
      ctx.globalAlpha = 0.025
      ctx.fillRect(0, 0, WIDTH, HEIGHT)
    }
    drawStars(ctx, seconds, tint)
  } finally {
    ctx.restore()
  }
}
