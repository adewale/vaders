import { afterEach, expect, it, vi } from 'vitest'
import blue from '../../../art/cel/sky-blue.webp'
import red from '../../../art/cel/sky-red.webp'
import station from '../../../art/cel/sky-station.webp'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

async function setup() {
  const decode = vi.fn((_url: string) => Promise.resolve())
  vi.stubGlobal(
    'Image',
    class {
      src = ''
      decode() {
        return decode(this.src)
      }
    },
  )
  vi.stubGlobal('Path2D', class {})
  const { drawCelBackdrop, preloadCelBackdrop } = await import('./celBackdrop')
  const drawImage = vi.fn()

  function frame(wave: number, tick = 0) {
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      createRadialGradient: () => ({ addColorStop() {} }),
      fillStyle: '',
      globalAlpha: 1,
      fill: vi.fn(),
      fillRect: vi.fn(() => [typeof ctx.fillStyle === 'string' ? ctx.fillStyle : 'glow', ctx.globalAlpha]),
      drawImage: drawImage.mockClear(),
    }
    drawCelBackdrop(ctx as unknown as CanvasRenderingContext2D, wave, tick)
    expect(ctx.restore).toHaveBeenCalledTimes(ctx.save.mock.calls.length)
    return {
      image: ctx.drawImage.mock.calls[0],
      dots: ctx.fillRect.mock.calls,
      colors: ctx.fillRect.mock.results.map((r) => r.value),
      sparks: ctx.translate.mock.calls,
    }
  }
  return { decode, drawImage, preloadCelBackdrop, frame }
}

it('decodes each sky once, looking ahead only when the next wave changes the painting', async () => {
  const { decode, preloadCelBackdrop, frame } = await setup()
  expect(decode).not.toHaveBeenCalled()
  await Promise.all([preloadCelBackdrop(1), preloadCelBackdrop(1), preloadCelBackdrop(4)])
  expect(decode.mock.calls).toEqual([[blue]])
  await preloadCelBackdrop(5)
  expect(decode.mock.calls).toEqual([[blue], [red]])
  await preloadCelBackdrop(7)
  await preloadCelBackdrop(8)
  expect(decode.mock.calls).toEqual([[blue], [red], [station]])

  for (const wave of [5, 13]) expect(frame(wave).image[0].src).toBe(blue)
  for (const wave of [7, 15]) expect(frame(wave).image[0].src).toBe(red)
  for (const wave of [8, 16]) expect(frame(wave).image[0].src).toBe(station)
})

it('keeps dark stars on a late join during decode and after failure, then retries on preload', async () => {
  const { decode, preloadCelBackdrop, frame } = await setup()
  decode.mockRejectedValueOnce(new Error('unavailable'))
  const loading = preloadCelBackdrop(7)
  const waiting = frame(7)
  expect(waiting.image).toBeUndefined()
  expect(waiting.dots[0]).toEqual([0, 0, 960, 576])
  expect(waiting.colors[0]).toEqual(['#080a1b', 1])
  expect(waiting.sparks.length).toBeGreaterThan(0)
  await loading
  expect(frame(7)).toEqual(waiting)
  expect(decode.mock.calls).toEqual([[red], [station]])
  await preloadCelBackdrop(7)
  expect(frame(7).image[0].src).toBe(red)
  expect(decode.mock.calls).toEqual([[red], [station], [red]])
})

it('falls back if the canvas rejects a decoded image and warms the new chapter on the flagship', async () => {
  const { decode, drawImage, preloadCelBackdrop, frame } = await setup()
  await preloadCelBackdrop(8)
  expect(decode.mock.calls).toEqual([[station], [blue]])
  drawImage.mockImplementationOnce(() => {
    throw new Error('image unavailable')
  })
  expect(frame(8).colors[0]).toEqual(['#080a1b', 1])
  expect(frame(8).image).toBeUndefined()
  expect(frame(9).image[0].src).toBe(blue)
})

it('holds at tick zero, varies the hue by wave and keeps long-running drift within the margins', async () => {
  const { preloadCelBackdrop, frame } = await setup()
  await preloadCelBackdrop(1)
  const still = frame(1)
  expect(frame(2).colors).not.toEqual(still.colors)
  for (const tick of [157, 471, 1_000_000]) {
    const moving = frame(1, tick)
    expect(moving.sparks).not.toEqual(still.sparks)
    expect(moving.image).not.toEqual(still.image)
    const [, x, y, w, h] = moving.image
    expect(x).toBeLessThanOrEqual(0)
    expect(y).toBeLessThanOrEqual(0)
    expect(x + w).toBeGreaterThanOrEqual(960)
    expect(y + h).toBeGreaterThanOrEqual(576)
  }
  expect(frame(1)).toEqual(still)
  expect(frame(9)).toEqual(still)
})
