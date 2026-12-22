import blueUrl from '../../../art/cel/sky-blue.webp'
import redUrl from '../../../art/cel/sky-red.webp'
import stationUrl from '../../../art/cel/sky-station.webp'
import { waveColors } from '../../../client-core/src/animation/waveTheme'
import { chapterWave } from '../../../shared/chapter'
import layout from '../../../art/cel/layers.json'
import { drawSky, preloadSky, SKY_VIEW, skyAlive, type SkyName } from './celSky'

const WIDTH = 960
const HEIGHT = 576

interface Sky {
  name: SkyName
  url: string
  filmWave: number
  ready?: Promise<void>
  image?: HTMLImageElement
  /** Loaded as moving layers, so the painting was never fetched. */
  living?: boolean
}

const blue: Sky = { name: 'blue', url: blueUrl, filmWave: 5 }
const red: Sky = { name: 'red', url: redUrl, filmWave: 7 }
const station: Sky = { name: 'station', url: stationUrl, filmWave: 8 }

function skyFor(stage: number): Sky {
  if (stage <= blue.filmWave) return blue
  if (stage <= red.filmWave) return red
  return station
}

async function decode(sky: Sky) {
  // The whole painting is only needed where its layers cannot move.
  sky.living = await preloadSky(sky.name)
  if (sky.living) return
  const image = new Image()
  image.src = sky.url
  await image.decode()
  sky.image = image
}

function load(sky: Sky) {
  // A graphics reset can take the moving layers away for good. Fetch the painting then.
  if (sky.living && !skyAlive()) {
    sky.living = false
    sky.ready = undefined
  }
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

function paintSky(ctx: CanvasRenderingContext2D, sky: Sky, tick: number, lean: number): boolean {
  ctx.imageSmoothingEnabled = true
  const density = Math.min(2, Math.max(0.5, (ctx.canvas?.width ?? WIDTH) / WIDTH))
  try {
    const living = drawSky(sky.name, tick, lean, density)
    if (living) {
      ctx.drawImage(living, 0, 0, WIDTH, HEIGHT)
      return true
    }
    if (!sky.image) {
      if (sky.living) void load(sky)
      return false
    }
    // The same framing, held still. Sliding a flat picture gives it away.
    const [x, y, w, h] = SKY_VIEW[sky.name]
    ctx.drawImage(sky.image, x, y, w, h, 0, 0, WIDTH, HEIGHT)
    return true
  } catch {
    // A discarded image should never interrupt the rest of the frame.
    sky.image = undefined
    sky.ready = undefined
    return false
  }
}

function seed(n: number) {
  const v = Math.sin(n * 125.2113 + 5.2) * 39863.015
  return v - Math.floor(v)
}

const spark =
  typeof Path2D === 'undefined'
    ? undefined
    : new Path2D('M-1 0 L-.125 -.125 0 -1.45 .125 -.125 1 0 .125 .125 0 1.45 -.125 .125 Z')

/**
 * Stars are far away: they twinkle but never travel. Each seat was checked
 * against the painting, so no star can shine through a moon or a rock.
 */
function drawStars(ctx: CanvasRenderingContext2D, sky: Sky, seconds: number, tint: string) {
  const [left, top, w, h] = SKY_VIEW[sky.name]
  const phase = Math.floor(seconds * 12) / 12
  const glow = spark && ctx.createRadialGradient(0, 0, 0, 0, 0, 2.2)
  glow?.addColorStop(0, '#2ebdf878')
  glow?.addColorStop(0.24, '#2ebdf842')
  glow?.addColorStop(1, '#2ebdf800')
  ctx.globalCompositeOperation = 'lighter'
  layout.stars[sky.name].forEach(([px, py], i) => {
    const x = ((px - left) / w) * WIDTH
    const y = ((py - top) / h) * HEIGHT
    // Most stars hold steady. Each of the others keeps its own time.
    const restless = i % 3 === 0 ? 0.34 : 0.08
    const light = 0.62 + restless * Math.sin(phase * (0.8 + seed(i) * 1.9) + i * 2.4)
    // Few bright stars, many faint ones.
    const size = 0.3 + 0.75 * seed(i * 2 + 8) ** 2.4
    ctx.globalAlpha = light
    if (i % 13 === 2 && spark && glow) {
      const r = (0.75 + size) * (0.8 + light * 1.3)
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
      ctx.fillStyle = i % 5 === 0 ? '#fff8db' : i % 4 === 0 ? tint : '#bce9ff'
      ctx.fillRect(x - size, y - size, size * 2, size * 2)
    }
  })
}

/**
 * Draw in logical pixels. A zero tick holds the entire sky still. `lean` is
 * the player's place, -1 to 1, and slides the foreground a little against it.
 */
export function drawCelBackdrop(ctx: CanvasRenderingContext2D, wave: number, tick: number, lean = 0): void {
  const stage = chapterWave(wave)
  const sky = skyFor(stage)
  const [hue, tint] = waveColors(wave)
  ctx.save()
  try {
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = 1
    if (!paintSky(ctx, sky, tick, lean)) {
      ctx.fillStyle = '#080a1b'
      ctx.fillRect(0, 0, WIDTH, HEIGHT)
    } else if (stage !== sky.filmWave) {
      // Keep the three original shots colour-true. Tint their lead-in waves.
      ctx.fillStyle = hue
      ctx.globalAlpha = 0.025
      ctx.fillRect(0, 0, WIDTH, HEIGHT)
    }
    drawStars(ctx, sky, tick / 30, tint)
  } finally {
    ctx.restore()
  }
}
