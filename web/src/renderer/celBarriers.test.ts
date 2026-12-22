import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  type BarrierEntity,
  checkBarrierSegmentHit,
  createBarrierSegments,
  HITBOX,
  LAYOUT,
} from '../../../shared/types'
import { coopState } from '../testing/coopFixture'
import { drawCelBarriers } from './celBarriers'

// Record the actual clip passed to Canvas, independent of the decorative paths.
class Path {
  rect = vi.fn<(x: number, y: number, w: number, h: number) => void>()
  arc() {}
  ellipse() {}
}

function context() {
  return {
    clip: vi.fn<(_: Path) => void>(),
    fill: vi.fn(),
    stroke: vi.fn(),
    fillText: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    transform: vi.fn(),
    scale: vi.fn(),
    rotate: vi.fn(),
    clearRect: vi.fn(),
    drawImage: vi.fn(),
  }
}

function shelter(x: number): BarrierEntity {
  return { kind: 'barrier', id: String(x), x, segments: createBarrierSegments() }
}

beforeEach(() => {
  vi.stubGlobal('Path2D', Path)
  vi.stubGlobal('OffscreenCanvas', undefined)
})

afterEach(() => vi.unstubAllGlobals())

it('clips all paint to live hitboxes, including sparse, reordered and one-hit segments', () => {
  const wall = shelter(17)
  wall.segments[1].health = 0
  wall.segments[2].health = 1
  wall.segments[6].health = 2
  wall.segments.pop()
  wall.segments.reverse()
  const state = coopState(4, { entities: [wall] })
  const before = structuredClone(state)
  const ctx = context()
  drawCelBarriers(ctx as unknown as CanvasRenderingContext2D, state)
  expect(state).toEqual(before)
  expect(ctx.restore).toHaveBeenCalledTimes(ctx.save.mock.calls.length)
  expect(ctx.clip).toHaveBeenCalledBefore(ctx.fill)
  expect(ctx.translate).toHaveBeenNthCalledWith(1, wall.x * 8, LAYOUT.BARRIER_Y * 16)
  const mask = ctx.clip.mock.calls[0][0]
  expect(ctx.fill).toHaveBeenCalledWith(mask)
  const rectangles = mask.rect.mock.calls
  for (let y = -1; y <= 4; y++) {
    for (let x = -1; x <= 15; x++) {
      const solid = wall.segments.some(
        (s) =>
          s.health > 0 &&
          checkBarrierSegmentHit(
            x,
            y,
            s.offsetX * HITBOX.BARRIER_SEGMENT_WIDTH,
            s.offsetY * HITBOX.BARRIER_SEGMENT_HEIGHT,
          ),
      )
      const painted = rectangles.some(([u, v, w, h]) => x * 8 >= u && x * 8 < u + w && y * 16 >= v && y * 16 < v + h)
      expect(painted, `cell (${x},${y})`).toBe(solid)
    }
  }
})

it('keeps numbering left to right after destruction and refreshes the cached plate only when cells change', () => {
  const left = shelter(17)
  const right = shelter(41)
  for (const s of left.segments) s.health = 0
  const state = coopState(2, { entities: [right, left] })
  const surface = context()
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return { ...surface, canvas: this }
      }
    },
  )
  const screen = context()
  const render = () => drawCelBarriers(screen as unknown as CanvasRenderingContext2D, state)
  render()
  right.segments.reverse()
  render()
  expect(screen.drawImage).toHaveBeenCalledTimes(2)
  expect(screen.drawImage).toHaveBeenCalledWith(expect.anything(), 41 * 8, 400, 120, 64)
  expect(surface.fillText).toHaveBeenCalledExactlyOnceWith('02', 0, 0)

  const [a, b] = right.segments
  a.health = 3
  render()
  a.health = 0
  render()
  a.health = 4
  b.health = 0
  render()
  expect(surface.clearRect).toHaveBeenCalledTimes(4)
  const masks = surface.clip.mock.calls.map(([mask]) => mask.rect.mock.calls).filter((rects) => rects.length)
  expect(masks[2]).toHaveLength(8)
  expect(masks[3]).toHaveLength(8)
  expect(masks[2]).not.toEqual(masks[3])
  expect(state.entities).toEqual([right, left])
})
