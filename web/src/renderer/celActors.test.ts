import { afterEach, expect, it, vi } from 'vitest'
import layout from '../../../art/cel/actors.json'
import sheetUrl from '../../../art/cel/actors.png'
import { type CelActor, celAlien, celPilot, celSaucer } from './celActors'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

it('accepts parade decorations and keeps every rank, special and slot distinct in both poses', () => {
  const actors = new Set<CelActor>()
  for (const pose of ['a', 'b'] as const) {
    for (const type of ['squid', 'crab', 'octopus'] as const) {
      const actor = celAlien({ type, col: 0 }, pose, 0)
      expect(celAlien({ type, col: 3 }, pose, 120)).toBe(actor)
      actors.add(actor)
    }
    for (const role of ['commander', 'diver', 'hunter', 'escort', 'weaver', 'splitter', 'shard', 'captor'] as const) {
      actors.add(celAlien({ type: 'crab', role, col: 0 }, pose, 0))
    }
    const captor = { type: 'crab', role: 'captor', col: 0 } as const
    const active = celAlien({ ...captor, beamUntil: 300 }, pose, 0)
    expect(celAlien({ ...captor, captive: 4 }, pose, 0)).toBe(active)
    actors.add(active)
  }
  expect(actors.size).toBe(24)
  for (const slot of [1, 2, 3, 4] as const) {
    actors.add(celPilot(slot, 0))
    actors.add(celPilot(slot, 3))
    expect(celPilot(slot, 6)).toBe(celPilot(slot, 0))
  }
  for (const tick of [0, 3, 6, 9]) actors.add(celSaucer(tick))
  expect(actors.size).toBe(36)
  expect([...actors]).not.toContain(undefined)
})

it('anchors flagship parts to their original columns and turns only the reactor', () => {
  const parts = [0, 1, 2, 3, 4].map((col) => {
    const role = col === 2 ? 'core' : 'wing'
    return (tick: number) => celAlien({ type: 'squid', role, col }, 'a', tick)
  })
  const atRest = parts.map((part) => part(0))
  expect(new Set(atRest).size).toBe(5)
  for (const col of [0, 1, 3, 4]) expect(parts[col](17)).toBe(atRest[col])
  const cycle = Array.from({ length: 40 }, (_, tick) => parts[2](tick))
  expect(new Set(cycle).size).toBe(16)
  expect(parts[2](40)).toBe(atRest[2])
})

function mockImage() {
  const decode = vi.fn(() => Promise.resolve())
  const size = { width: layout.tileWidth * layout.columns, height: layout.tileHeight * layout.rows }
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = size.width
      naturalHeight = size.height
      decode = decode
    },
  )
  return { decode, size }
}

it('keeps the fallback on failure or wrong dimensions and shares a retry across callers', async () => {
  const { celActorsReady, preloadCelActors, drawCelActor, celPilot } = await import('./celActors')
  const { decode, size } = mockImage()
  decode.mockRejectedValueOnce(new Error('offline'))
  const drawImage = vi.fn()
  const ctx = { drawImage } as unknown as CanvasRenderingContext2D
  await Promise.all([preloadCelActors(), preloadCelActors()])
  expect(decode).toHaveBeenCalledTimes(1)
  expect(celActorsReady()).toBe(false)
  size.width--
  await preloadCelActors()
  expect(celActorsReady()).toBe(false)
  size.width++
  const pending = preloadCelActors()
  drawCelActor(ctx, celPilot(1, 0), 10, 20, 56, 32)
  expect(drawImage).not.toHaveBeenCalled()
  await pending
  await preloadCelActors()
  expect(celActorsReady()).toBe(true)
  expect(decode).toHaveBeenCalledTimes(3)
  drawCelActor(ctx, celPilot(1, 0), 10.25, 20, 28, 16)
  // Half a pixel inside the tile, so its neighbour can't bleed in.
  const tile = [0.5, 192.5, 111, 63]
  expect(drawImage).toHaveBeenCalledWith(expect.objectContaining({ src: sheetUrl }), ...tile, 10.25, 20, 28, 16)
  drawImage.mockImplementationOnce(() => {
    throw new Error('image unavailable')
  })
  drawCelActor(ctx, celPilot(1, 0), 10, 20, 56, 32)
  expect(celActorsReady()).toBe(false)
})

it('reuses both shield flashes without changing the caller’s drawing state', async () => {
  const { preloadCelActors, drawCelActor, celPilot } = await import('./celActors')
  mockImage()
  const fillRect = vi.fn()
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return { drawImage: vi.fn(), fillRect }
      }
    },
  )
  await preloadCelActors()
  fillRect.mockClear()
  const drawImage = vi.fn()
  const ctx = { drawImage, globalAlpha: 0.6 } as unknown as CanvasRenderingContext2D
  for (const strength of [0.45, 0.25, 0.45]) drawCelActor(ctx, celPilot(4, 0), 0, 10, 56, 32, strength)
  expect(fillRect).toHaveBeenCalledTimes(2)
  expect(drawImage.mock.calls[0][0]).toBe(drawImage.mock.calls[2][0])
  expect(drawImage.mock.calls[0][0]).not.toBe(drawImage.mock.calls[1][0])
  expect(drawImage.mock.calls[0].slice(1)).toEqual([0, 10, 56, 32])
  expect(ctx.globalAlpha).toBe(0.6)
})
