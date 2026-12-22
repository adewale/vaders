import { afterEach, expect, it, vi } from 'vitest'
import layout from '../../../art/cel/layers.json'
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

it('holds at tick zero, varies the hue by wave, and twinkles without sliding the sky', async () => {
  const { preloadCelBackdrop, frame } = await setup()
  await preloadCelBackdrop(1)
  const still = frame(1)
  expect(frame(2).colors).not.toEqual(still.colors)
  for (const tick of [157, 471, 1_000_000]) {
    const moving = frame(1, tick)
    // A flat picture that sways looks flat. Only its light may change.
    expect(moving.image).toEqual(still.image)
    expect(moving.sparks).toEqual(still.sparks)
    expect(moving.colors).not.toEqual(still.colors)
  }
  expect(frame(1)).toEqual(still)
  expect(frame(9)).toEqual(still)
})

it('fills the board with every painting and never seats a star on a planet or a rock', async () => {
  const { SKY_VIEW } = await import('./celSky')
  for (const name of ['blue', 'red', 'station'] as const) {
    const [x, y, w, h] = SKY_VIEW[name]
    expect(Math.min(x, y)).toBeGreaterThanOrEqual(0)
    expect(x + w).toBeLessThanOrEqual(layout.width)
    expect(y + h).toBeLessThanOrEqual(layout.height)
    // Squash is invisible under 3%. More would make the moons eggs.
    expect(Math.abs(w / h / (960 / 576) - 1)).toBeLessThan(0.03)
    const planet = name === 'red' ? undefined : layout.planets[name]
    const pieces = name === 'blue' ? [] : layout.sprites[name].filter((s) => s[2] - s[0] < 200)
    for (const [sx, sy] of layout.stars[name]) {
      if (planet) expect(Math.hypot(sx - planet.cx, sy - planet.cy)).toBeGreaterThan(planet.r)
      for (const [x0, y0, x1, y1] of pieces) expect(sx > x0 && sx < x1 && sy > y0 && sy < y1).toBe(false)
    }
  }
})

it('floats rocks gently, holds the ground and leans the foreground within a few pixels', async () => {
  const { spritePose } = await import('./celSky')
  const rocks = layout.sprites.red
  for (let seconds = 0; seconds < 600; seconds += 7.3) {
    rocks.forEach((rock, i) => {
      const [dx, dy, turn] = spritePose('red', i, rock, seconds, 0)
      expect(Math.hypot(dx, dy)).toBeLessThan(9)
      expect(Math.abs(turn)).toBeLessThan(0.17)
      const [leaned] = spritePose('red', i, rock, seconds, 1)
      expect(leaned - dx).toBeGreaterThan(0)
      expect(leaned - dx).toBeLessThan(15)
    })
    expect(spritePose('red', rocks.length - 1, rocks[rocks.length - 1], seconds, 0)).toEqual([0, 0, 0, 0])
  }
})

it('fetches the painting when a graphics reset takes the moving sky away', async () => {
  let alive = true
  vi.doMock('./celSky', async (original) => ({
    ...(await original<typeof import('./celSky')>()),
    preloadSky: async () => alive,
    skyAlive: () => alive,
    drawSky: () => (alive ? 'living' : undefined),
  }))
  try {
    const { decode, preloadCelBackdrop, frame } = await setup()
    await preloadCelBackdrop(1)
    expect(frame(1).image[0]).toBe('living')
    expect(decode).not.toHaveBeenCalled()

    alive = false
    expect(frame(1).image).toBeUndefined()
    frame(1)
    await preloadCelBackdrop(1)
    expect(decode.mock.calls).toEqual([[blue]])
    expect(frame(1).image[0].src).toBe(blue)

    alive = true
    expect(frame(1).image[0]).toBe('living')
  } finally {
    vi.doUnmock('./celSky')
  }
})
