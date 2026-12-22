import {
  BARRIER_SHAPE_COLS,
  type BarrierSegment,
  type GameState,
  getBarriers,
  HITBOX,
  LAYOUT,
  STANDARD_WIDTH,
} from '../../../shared/types'
import { drawShelter } from './celBarriersArt'

// Logical pixels per terminal cell. Keep canvasRenderer out of the import graph.
const CELL_W = 8
const CELL_H = 16
const SEG_W = HITBOX.BARRIER_SEGMENT_WIDTH * CELL_W
const SEG_H = HITBOX.BARRIER_SEGMENT_HEIGHT * CELL_H
const WIDTH = SEG_W * BARRIER_SHAPE_COLS
const HEIGHT = SEG_H * 2
const ROW_Y = LAYOUT.BARRIER_Y * CELL_H

// One 2x surface per shelter number, reused across hits, waves and replays.
const MAX_SHELTERS = Math.floor((STANDARD_WIDTH * CELL_W) / WIDTH)
const cache = new Map<number, { key: number; ctx: OffscreenCanvasRenderingContext2D }>()

function gridKey(segments: BarrierSegment[]): number {
  // Three bits per cell fit the entire 5 x 2 grid. Position matters even
  // when two snapshots have identical health totals or shuffled segments.
  let key = 0
  for (const { offsetX, offsetY, health } of segments) {
    if (!health) continue
    if (!Number.isInteger(offsetX) || !Number.isInteger(offsetY)) return -1
    if (offsetX < 0 || offsetX >= BARRIER_SHAPE_COLS || offsetY < 0 || offsetY >= 2) return -1
    key |= health << (3 * (offsetY * BARRIER_SHAPE_COLS + offsetX))
  }
  return key
}

function paint(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  segments: BarrierSegment[],
  serial: number,
  isolated: boolean,
) {
  const solid = new Path2D()
  for (const { offsetX, offsetY, health } of segments) {
    if (health > 0) solid.rect(offsetX * SEG_W, offsetY * SEG_H, SEG_W, SEG_H)
  }

  ctx.save()
  ctx.clip(solid)
  // The back plate reaches every hitbox corner, including behind the sloped roof.
  ctx.fillStyle = '#183f4c'
  ctx.fill(solid)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  drawShelter(ctx, segments, serial, WIDTH, HEIGHT, isolated)
  ctx.restore()
}

function cachedShelter(segments: BarrierSegment[], serial: number, key: number) {
  if (key < 0 || serial > MAX_SHELTERS || typeof OffscreenCanvas === 'undefined') return
  let entry = cache.get(serial)
  if (!entry) {
    const ctx = new OffscreenCanvas(WIDTH * 2, HEIGHT * 2).getContext('2d')
    if (!ctx) return
    ctx.scale(2, 2)
    entry = { key: 0, ctx }
    cache.set(serial, entry)
  }
  if (entry.key !== key) {
    entry.ctx.clearRect(0, 0, WIDTH, HEIGHT)
    paint(entry.ctx, segments, serial, true)
    entry.key = key
  }
  return entry.ctx.canvas
}

export function drawCelBarriers(ctx: CanvasRenderingContext2D, state: GameState): void {
  // Count destroyed shelters too, so a surviving number never shifts left.
  const barriers = getBarriers(state.entities).sort((a, b) => a.x - b.x)
  for (const [i, { segments, x }] of barriers.entries()) {
    const key = gridKey(segments)
    if (key === 0) continue
    const image = cachedShelter(segments, i + 1, key)
    if (image) {
      ctx.drawImage(image, x * CELL_W, ROW_Y, WIDTH, HEIGHT)
    } else {
      ctx.save()
      ctx.translate(x * CELL_W, ROW_Y)
      paint(ctx, segments, i + 1, false)
      ctx.restore()
    }
  }
}
