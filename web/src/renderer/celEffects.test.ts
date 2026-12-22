import { afterEach, expect, it, vi } from 'vitest'
import { COLORS } from '../../../client-core/src/sprites/colors'
import { drawCelBeam, drawCelBolt, drawCelExplosion } from './celEffects'

afterEach(() => vi.unstubAllGlobals())

// Exercise the vector fallback without a DOM canvas. Record the geometry in
// local units so the checks are independent of the display's pixel density.
function record(draw: (ctx: CanvasRenderingContext2D) => void) {
  const rings: number[][] = []
  const clips: number[][] = []
  const colors: string[] = []
  class Path {
    bounds: number[] = []
    rect(...args: number[]) {
      this.bounds = args
    }
    ellipse(...args: number[]) {
      rings.push(args)
    }
    moveTo() {}
    lineTo() {}
    closePath() {}
  }
  vi.stubGlobal('Path2D', Path)
  vi.stubGlobal('OffscreenCanvas', undefined)
  const gradient = () => ({ addColorStop: (_offset: number, color: string) => colors.push(color) })
  const ctx = {
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    rotate() {},
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    clip: (path: Path) => clips.push(path.bounds),
    fill() {
      if (typeof ctx.fillStyle === 'string') colors.push(ctx.fillStyle)
    },
    stroke: () => colors.push(ctx.strokeStyle),
    fillRect() {},
    createRadialGradient: gradient,
    createLinearGradient: gradient,
  }
  draw(ctx as unknown as CanvasRenderingContext2D)
  expect(ctx.restore).toHaveBeenCalledTimes(ctx.save.mock.calls.length)
  return { rings, clips, colors, shifts: ctx.translate.mock.calls, scales: ctx.scale.mock.calls }
}

it('keeps the exact fatal lane visible and stationary as the rings rise', () => {
  const frame = (tick: number) => record((ctx) => drawCelBeam(ctx, 80, 368, 56, 128, tick))
  const still = frame(0)
  expect(still.shifts[0]).toEqual([108, 368])
  expect(still.clips).toEqual([[-28, 0, 56, 128]])
  expect(frame(1).rings[0][1]).toBeLessThan(still.rings[0][1])
  expect(frame(24).clips).toEqual(still.clips)
  expect(frame(0)).toEqual(still)
})

it('holds the seeded clouds while shrapnel flies, cools the fire to smoke and clears the final frame', () => {
  const frame = (progress: number, seed = 123) => record((ctx) => drawCelExplosion(ctx, 167, 105, progress, 37, seed))
  const hot = frame(0.23)
  expect(hot.colors).toContain('#ff8638')
  expect(hot.colors).toContain('#fffef1')
  expect(hot.rings).toHaveLength(2)
  expect(frame(0.23, 789).shifts).not.toEqual(hot.shifts)
  const cool = frame(0.7)
  expect(cool.colors).toContain('#554055')
  expect(cool.colors).not.toContain('#ff8638')
  expect(frame(0.23)).toEqual(hot)
  // One move each for the blast and its light, then sixteen shards, then ten clouds on twos.
  const next = frame(0.24)
  expect(next.shifts.slice(2, 18)).not.toEqual(hot.shifts.slice(2, 18))
  expect(next.shifts.slice(18, 28)).toEqual(hot.shifts.slice(18, 28))
  expect(frame(1).colors).toHaveLength(0)
})

it('distinguishes four pilots and two threats without moving their cell centers on small screens', () => {
  const shot = (color: string | null, heavy = false, small = false) =>
    record((ctx) => drawCelBolt(ctx, 109.5, 96.25, color, heavy, small))
  const pilots = Object.values(COLORS.player).map((color) => shot(color).colors.join())
  expect(new Set(pilots).size).toBe(4)
  expect(shot(null, true).colors).not.toEqual(shot(null).colors)
  for (const color of [null, ...Object.values(COLORS.player)]) {
    const mobile = shot(color, false, true)
    expect(mobile.shifts[0]).toEqual([109.5, 96.25])
    expect(mobile.scales[0][0]).toBeGreaterThan(shot(color).scales[0][0])
  }
})
