// web/src/renderer/spriteAtlas.ts
// Pre-renders pixel-art sprites into cached canvases with highlight + shadow
// shading and a soft outer glow. Rendering uses drawImage() instead of per-pixel
// fillRects, which is much cheaper per frame.

import { PIXEL_ART, SPRITE_SIZE } from '../../../client-core/src/sprites/bitmaps'
import { CHAPTER_ART, WING_ART } from '../../../client-core/src/sprites/chapter'
import { CELL_W, CELL_H } from './canvasRenderer'
import { COLUMNS, fleetSheet, TILE_H, TILE_W } from './fleet'

const artwork = { ...PIXEL_ART, ...CHAPTER_ART, ...WING_ART }
type AtlasSpriteType = keyof typeof artwork
type Frame = 'a' | 'b'

/** Canvas-like image we can draw into and later drawImage() from. */
type AtlasCanvas = OffscreenCanvas | HTMLCanvasElement

const MAX_CACHE = 24
const cache = new Map<string, AtlasCanvas>()

// Both sprite collections reuse the same arrays across frames. Resolve by
// identity so a special alien never reuses its classic fallback's cache key.
const frames = new Map<number[][], { type: AtlasSpriteType; frame: Frame }>()
for (const type of Object.keys(artwork) as AtlasSpriteType[]) {
  if (type === 'player') {
    frames.set(artwork.player, { type, frame: 'a' })
  } else {
    frames.set(artwork[type].a, { type, frame: 'a' })
    frames.set(artwork[type].b, { type, frame: 'b' })
  }
}

export function getBitmapImage(
  pixels: number[][],
  bright: string,
  dark: string,
  tile?: number,
  flash = 0,
): AtlasCanvas | null {
  const entry = frames.get(pixels)
  if (!entry) return null
  if (fleetSheet && tile !== undefined) {
    const key = `fleet|${tile}|${bright}|${flash}`
    const hit = cached(key)
    if (hit) return hit
    const saucer = entry.type === 'ufo'
    const image = renderFleetTile(fleetSheet, tile, bright, saucer ? bright : '#ffffff', saucer ? 0.35 : flash)
    if (image) return remember(key, image)
  }
  return getSpriteImage(entry.type, entry.frame, bright, dark)
}

/** Public test helpers (prefixed with _ to discourage production use). */
export function _clearAtlasCacheForTests(): void {
  cache.clear()
}

export function _getAtlasCacheSizeForTests(): number {
  return cache.size
}

function cacheKey(type: AtlasSpriteType, frame: Frame, bright: string, dark: string): string {
  return `${type}|${frame}|${bright}|${dark}`
}

/**
 * Retrieve the pre-rendered sprite image. Returns null only if the environment
 * cannot create a canvas (extremely unlikely; both jsdom and browsers support
 * HTMLCanvasElement creation).
 */
export function getSpriteImage(
  type: AtlasSpriteType,
  frame: Frame,
  brightColor: string,
  darkColor: string,
): AtlasCanvas | null {
  // Static wing sections share a mask in both poses, so either lookup
  // (by bitmap identity or by name) must reach the same atlas entry.
  const fixed = type !== 'player' && artwork[type].a === artwork[type].b
  const key = cacheKey(type, fixed ? 'a' : frame, brightColor, darkColor)
  const hit = cached(key)
  if (hit) return hit
  const img = renderAtlas(type, frame, brightColor, darkColor)
  return img ? remember(key, img) : null
}

function cached(key: string) {
  const hit = cache.get(key)
  if (hit) {
    // LRU touch — reinsert to mark most recent
    cache.delete(key)
    cache.set(key, hit)
    return hit
  }
}

function remember(key: string, img: AtlasCanvas) {
  cache.set(key, img)
  // Evict oldest if over capacity
  while (cache.size > MAX_CACHE) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) break
    cache.delete(oldest)
  }
  return img
}

// The last-life pulse must follow the current ship rather than painting
// the corners of the classic delta outside the new silhouette.
export function getFleetMask(tile: number, color: string) {
  if (!fleetSheet) return null
  const key = `mask|${tile}|${color}`
  const hit = cached(key)
  if (hit) return hit
  const mask = renderFleetTile(fleetSheet, tile, null, color, 1)
  return mask ? remember(key, mask) : null
}

function renderFleetTile(sheet: HTMLImageElement, tile: number, glow: string | null, tint: string, strength: number) {
  const canvas = makeCanvas(TILE_W, TILE_H)
  if (!canvas) return null
  const ctx = context2D(canvas)
  if (!ctx) return null
  const x = (tile % COLUMNS) * TILE_W
  const y = Math.floor(tile / COLUMNS) * TILE_H
  if (glow) {
    ctx.shadowBlur = 6
    ctx.shadowColor = glow
  }
  try {
    ctx.drawImage(sheet, x, y, TILE_W, TILE_H, 0, 0, TILE_W, TILE_H)
  } catch {
    // A failed canvas upload must not stop the browser's animation loop.
    return null
  }
  // Preserve the hull's alpha through armour hits, respawn protection and
  // the saucer's colour cycle. The glow is baked into this cached tile.
  if (strength) {
    ctx.shadowBlur = 0
    ctx.shadowColor = 'transparent'
    ctx.globalCompositeOperation = 'source-atop'
    ctx.globalAlpha = strength
    ctx.fillStyle = tint
    ctx.fillRect(0, 0, TILE_W, TILE_H)
  }
  return canvas
}

function spriteDims(type: AtlasSpriteType): { w: number; h: number; pixelsA: number[][]; pixelsB: number[][] } {
  if (type === 'player') {
    const pixels = PIXEL_ART.player as unknown as number[][]
    return {
      w: SPRITE_SIZE.player.width * CELL_W,
      h: SPRITE_SIZE.player.height * CELL_H,
      pixelsA: pixels,
      pixelsB: pixels,
    }
  }
  if (type === 'ufo') {
    return {
      w: SPRITE_SIZE.ufo.width * CELL_W,
      h: SPRITE_SIZE.ufo.height * CELL_H,
      pixelsA: PIXEL_ART.ufo.a as unknown as number[][],
      pixelsB: PIXEL_ART.ufo.b as unknown as number[][],
    }
  }
  const art = artwork[type]
  return {
    w: SPRITE_SIZE.alien.width * CELL_W,
    h: SPRITE_SIZE.alien.height * CELL_H,
    pixelsA: art.a as unknown as number[][],
    pixelsB: art.b as unknown as number[][],
  }
}

/** Make an offscreen-capable canvas (OffscreenCanvas in browsers, HTMLCanvasElement fallback). */
function makeCanvas(w: number, h: number): AtlasCanvas | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(w, h)
  }
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    return c
  }
  return null
}

// Narrow before calling the two DOM overload sets. Their union also
// includes WebGL and bitmap contexts even for the literal '2d'.
function context2D(canvas: AtlasCanvas) {
  if (typeof OffscreenCanvas !== 'undefined' && canvas instanceof OffscreenCanvas) return canvas.getContext('2d')
  return (canvas as HTMLCanvasElement).getContext('2d')
}

function renderAtlas(type: AtlasSpriteType, frame: Frame, brightColor: string, darkColor: string): AtlasCanvas | null {
  const dims = spriteDims(type)
  const canvas = makeCanvas(dims.w, dims.h)
  if (!canvas) return null

  const ctx = context2D(canvas)
  if (!ctx) {
    // Environment without 2D rendering (e.g. jsdom default). Return the sized
    // canvas anyway — callers that drawImage() will just draw an empty image,
    // but dimensions + object identity (for caching) are still valid.
    return canvas
  }

  const pixels = frame === 'a' ? dims.pixelsA : dims.pixelsB
  const rows = pixels.length
  if (rows === 0) return canvas
  const cols = pixels[0].length
  const cellW = dims.w / cols
  const cellH = dims.h / rows

  // Soft outer glow via shadowBlur
  try {
    ;(ctx as CanvasRenderingContext2D).shadowBlur = 6
    ;(ctx as CanvasRenderingContext2D).shadowColor = brightColor
  } catch {
    // ignore if unsupported
  }

  // Top half bright, bottom half dark (matches existing gradient shading)
  for (let row = 0; row < rows; row++) {
    const isTop = row < rows / 2
    const baseColor = isTop ? brightColor : darkColor
    ;(ctx as CanvasRenderingContext2D).fillStyle = baseColor
    for (let col = 0; col < cols; col++) {
      if (!pixels[row][col]) continue
      const px = col * cellW
      const py = row * cellH
      ;(ctx as CanvasRenderingContext2D).fillRect(px, py, cellW, cellH)
    }
  }

  // Turn off shadow before drawing highlight/shadow per-pixel (avoid doubling glow)
  try {
    ;(ctx as CanvasRenderingContext2D).shadowBlur = 0
  } catch {
    /* ignore */
  }

  // Neighbouring pixels cast glow into the eyes and saucer windows.
  // Clear only enclosed gaps on the face row, preserving the outer halo.
  if (type in CHAPTER_ART || type in WING_ART) {
    // Chapter masks have openings on different rows, sometimes two deep.
    // Keep all gaps between the wing tips crisp against the background.
    for (const [y, line] of pixels.entries()) {
      const end = line.lastIndexOf(1)
      for (let x = line.indexOf(1) + 1; x < end; x++) {
        if (!line[x]) ctx.clearRect(x * cellW, y * cellH, cellW, cellH)
      }
    }
  } else if (type !== 'player') {
    const y = type === 'octopus' || type === 'ufo' ? 2 : 3
    const line = pixels[y]
    const end = line.lastIndexOf(1)
    for (let x = line.indexOf(1) + 1; x < end; x++) {
      if (!line[x] && pixels[y - 1][x] && pixels[y + 1][x]) {
        ctx.clearRect(x * cellW, y * cellH, cellW, cellH)
      }
    }
  }

  // Per-cell highlight (top-left) and shadow (bottom-right)
  // Soften the single-pixel bevels without changing the two base colours.
  ctx.globalAlpha = 0.45
  const highlight = scaleHex(brightColor, 1.3)
  const shadow = scaleHex(darkColor, 0.7)
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      if (!pixels[row][col]) continue
      const px = col * cellW
      const py = row * cellH
      ;(ctx as CanvasRenderingContext2D).fillStyle = highlight
      ;(ctx as CanvasRenderingContext2D).fillRect(px, py, Math.max(1, cellW * 0.25), Math.max(1, cellH * 0.25))
      ;(ctx as CanvasRenderingContext2D).fillStyle = shadow
      ;(ctx as CanvasRenderingContext2D).fillRect(
        px + cellW - Math.max(1, cellW * 0.25),
        py + cellH - Math.max(1, cellH * 0.25),
        Math.max(1, cellW * 0.25),
        Math.max(1, cellH * 0.25),
      )
    }
  }

  ctx.globalAlpha = 1
  return canvas
}

function scaleHex(hex: string, factor: number): string {
  const h = hex.replace('#', '')
  if (h.length !== 6) return hex
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)))
  const r = clamp(Number.parseInt(h.slice(0, 2), 16) * factor)
  const g = clamp(Number.parseInt(h.slice(2, 4), 16) * factor)
  const b = clamp(Number.parseInt(h.slice(4, 6), 16) * factor)
  const toHex = (n: number) => n.toString(16).padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}
