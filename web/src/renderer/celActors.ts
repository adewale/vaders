import layout from '../../../art/cel/actors.json'
import sheetUrl from '../../../art/cel/actors.png'
import type { AlienEntity, PlayerSlot } from '../../../shared/types'

const { tileWidth, tileHeight, columns, rows, aliens, capturing, pilots, flagship, reactor, saucer } = layout

/** Stable handles can be carried by draw commands even while the sheet loads. */
export type CelActor = Readonly<{ sx: number; sy: number }>
const tiles: CelActor[] = Array.from({ length: columns * rows }, (_, index) => ({
  sx: (index % columns) * tileWidth,
  sy: Math.floor(index / columns) * tileHeight,
}))

export function celAlien(
  alien: Pick<AlienEntity, 'role' | 'type' | 'col' | 'beamUntil' | 'captive'>,
  pose: 'a' | 'b',
  tick: number,
): CelActor {
  const { role, type, col } = alien
  const frame = pose === 'a' ? 0 : 1
  if (role === 'core') {
    // The film advances the gear by 1/16 of a quarter turn at 12 fps (game ticks at 30 Hz).
    return tiles[reactor[Math.floor((tick * 12) / 30) % reactor.length]]
  }
  if (role === 'wing') {
    const section = col === 2 ? undefined : flagship[col]
    return tiles[section ?? aliens[type][frame]]
  }
  if (role === 'captor' && (alien.beamUntil != null || alien.captive != null)) return tiles[capturing[frame]]
  // Preserve the classic type if a newer server supplies an unfamiliar role.
  const rank = role && Object.hasOwn(aliens, role) ? role : type
  return tiles[aliens[rank][frame]]
}

export const CEL_HULLS: Record<string, string> = {
  octopus: '#4fd873',
  crab: '#ffe03a',
  squid: '#f2503c',
  diver: '#f0563a',
  hunter: '#fb417d',
  escort: '#6f6cf5',
  weaver: '#ffd83d',
  splitter: '#a77bf0',
  commander: '#ffc52e',
  captor: '#a77bf0',
  core: '#ffc52e',
  wing: '#dfe6f5',
}

/** The main colour of an alien's plating, for its debris. */
export function celHull({ role, type }: Pick<AlienEntity, 'role' | 'type'>): string {
  return (role && CEL_HULLS[role]) ?? CEL_HULLS[type]
}

export function celPilot(slot: PlayerSlot, tick: number): CelActor {
  return tiles[pilots[slot - 1][Math.floor(tick / 3) % 2]]
}

export function celSaucer(tick: number): CelActor {
  return tiles[saucer[Math.floor(tick / 3) % saucer.length]]
}

let sheet: HTMLImageElement | HTMLCanvasElement | OffscreenCanvas | undefined
const joined = new Set([...flagship, ...reactor])
const seamless = new Set([...joined].map((index) => tiles[index]))
// Scaling reads a little past the edge of a tile, which would pick up a hairline
// of its neighbour. The finished sheet keeps the drawings this far apart.
const GUTTER = 4
const spaced = (at: number, size: number) => at + GUTTER * (2 * (at / size) + 1)

/** Where an actor's tile starts on the sheet in use. The plain image has no gutters. */
function origin({ sx, sy }: CelActor, image: CanvasImageSource): [number, number] {
  return image === bare ? [sx, sy] : [spaced(sx, tileWidth), spaced(sy, tileHeight)]
}
// The drawings before their rim, which is cut flat at the edge of a tile.
let bare: HTMLImageElement | undefined
let loading: Promise<void> | undefined

/** Keep the bitmap paint path active until the complete sheet is usable. */
export function celActorsReady(): boolean {
  return sheet !== undefined
}

export function preloadCelActors(): Promise<void> {
  if (sheet || typeof Image === 'undefined') return Promise.resolve()
  loading ??= decodeSheet().finally(() => {
    loading = undefined
  })
  return loading
}

async function decodeSheet(): Promise<void> {
  try {
    const image = new Image()
    image.src = sheetUrl
    await image.decode()
    if (image.naturalWidth === columns * tileWidth && image.naturalHeight === rows * tileHeight) {
      bare = image
      sheet = image
      sheet = rimmed(image) ?? image
    }
  } catch {
    // A later preload can retry after a failed or interrupted download.
  }
}

// Ink the colour of the sky would let a crab's claws float free of its body.
// A thin cool rim holds every hull together, as a key light would on film.
const RIM = '#5b63b4'
const RIM_WIDTH = 1.7

function rimmed(image: HTMLImageElement): OffscreenCanvas | undefined {
  if (typeof OffscreenCanvas !== 'function') return
  const { naturalWidth: width, naturalHeight: height } = image
  // One tile at a time, or a shifted copy drags in the edge of the next drawing.
  const shadow = new OffscreenCanvas(tileWidth, tileHeight).getContext('2d')
  const out = new OffscreenCanvas(width + 2 * GUTTER * columns, height + 2 * GUTTER * rows).getContext('2d')
  if (!shadow || !out || !('drawImage' in out)) return
  shadow.fillStyle = RIM
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      // The flagship's sections meet edge to edge, so a rim would draw seams.
      const [x, y] = [col * tileWidth, row * tileHeight]
      const [left, top] = [spaced(x, tileWidth), spaced(y, tileHeight)]
      out.save()
      out.beginPath()
      out.rect(left, top, tileWidth, tileHeight)
      out.clip()
      if (!joined.has(row * columns + col)) {
        shadow.globalCompositeOperation = 'copy'
        shadow.drawImage(image, x, y, tileWidth, tileHeight, 0, 0, tileWidth, tileHeight)
        shadow.globalCompositeOperation = 'source-in'
        shadow.fillRect(0, 0, tileWidth, tileHeight)
        for (let i = 0; i < 12; i++) {
          const turn = (i * Math.PI) / 6
          const [dx, dy] = [Math.cos(turn) * RIM_WIDTH, Math.sin(turn) * RIM_WIDTH]
          out.drawImage(shadow.canvas, left + dx, top + dy)
        }
      }
      out.drawImage(image, x, y, tileWidth, tileHeight, left, top, tileWidth, tileHeight)
      out.restore()
      if (!joined.has(row * columns + col)) continue
      // Carry the hull on into the gutters, so sections still meet without a gap.
      out.drawImage(image, x, y, 1, tileHeight, left - GUTTER, top, GUTTER, tileHeight)
      out.drawImage(image, x + tileWidth - 1, y, 1, tileHeight, left + tileWidth, top, GUTTER, tileHeight)
    }
  }
  return out.canvas
}

type TileCanvas = OffscreenCanvas | HTMLCanvasElement
const tints = new WeakMap<CelActor, Map<number, TileCanvas>>()

function makeCanvas(): TileCanvas {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(tileWidth, tileHeight)
  const canvas = document.createElement('canvas')
  canvas.width = tileWidth
  canvas.height = tileHeight
  return canvas
}

// Source-atop preserves antialiased edges and applies the caller's alpha
// just once. Cache both alternating shield strengths for each pilot pose.
function flashed(image: CanvasImageSource, actor: CelActor, strength: number) {
  const variants = tints.get(actor) ?? new Map<number, TileCanvas>()
  const cached = variants.get(strength)
  if (cached) return cached
  const canvas = makeCanvas()
  const ctx = canvas.getContext('2d')
  if (!ctx || !('drawImage' in ctx)) return
  ctx.drawImage(image, ...origin(actor, image), tileWidth, tileHeight, 0, 0, tileWidth, tileHeight)
  ctx.globalCompositeOperation = 'source-atop'
  ctx.globalAlpha = strength
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, tileWidth, tileHeight)
  if (variants.size >= 2) variants.clear()
  variants.set(strength, canvas)
  tints.set(actor, variants)
  return canvas
}

export function drawCelActor(
  ctx: CanvasRenderingContext2D,
  actor: CelActor,
  x: number,
  y: number,
  width: number,
  height: number,
  flash = 0,
): void {
  if (!sheet) return
  if (flash > 0) {
    try {
      const tint = flashed(sheet, actor, Math.min(1, flash))
      if (tint) {
        ctx.drawImage(tint, x, y, width, height)
        return
      }
    } catch {
      // If this device can't allocate or upload a tinted canvas, use the original.
    }
  }
  try {
    // Without gutters, sample just inside the tile instead. The flagship's
    // sections run to their edges, so they need all of it.
    const inset = sheet !== bare || seamless.has(actor) ? 0 : 0.5
    const [left, top] = origin(actor, sheet)
    ctx.drawImage(sheet, left + inset, top + inset, tileWidth - 2 * inset, tileHeight - 2 * inset, x, y, width, height)
  } catch {
    // An unusable image must not break the game loop. Revert to bitmaps next frame.
    sheet = undefined
  }
}

/** One hull in several liveries, cut on the same slant as the number plates. */
export function drawCelCrew(
  ctx: CanvasRenderingContext2D,
  crew: CelActor[],
  x: number,
  y: number,
  width: number,
  height: number,
  flash = 0,
): void {
  const slice = width / crew.length
  const slant = height * 0.12
  for (const [i, actor] of crew.entries()) {
    // The outer slices keep the whole wing tip.
    const left = i ? x + i * slice : x - slant
    const right = i < crew.length - 1 ? x + (i + 1) * slice : x + width + slant
    ctx.save()
    ctx.beginPath()
    ctx.moveTo(left + slant, y)
    ctx.lineTo(right + slant, y)
    ctx.lineTo(right - slant, y + height)
    ctx.lineTo(left - slant, y + height)
    ctx.closePath()
    ctx.clip()
    drawCelActor(ctx, actor, x, y, width, height, flash)
    ctx.restore()
  }
}

const shapes = new Map<string, TileCanvas>()

/** The actor's outline filled with one flat colour. There are only a few players, so keep them all. */
function shape(image: CanvasImageSource, actor: CelActor, color: string) {
  const key = `${actor.sx},${actor.sy},${color}`
  const cached = shapes.get(key)
  if (cached) return cached
  const canvas = makeCanvas()
  const ctx = canvas.getContext('2d')
  if (!ctx || !('drawImage' in ctx)) return
  ctx.drawImage(image, actor.sx, actor.sy, tileWidth, tileHeight, 0, 0, tileWidth, tileHeight)
  ctx.globalCompositeOperation = 'source-in'
  ctx.fillStyle = color
  ctx.fillRect(0, 0, tileWidth, tileHeight)
  shapes.set(key, canvas)
  return canvas
}

/** A flat band of colour around an actor, with an ink edge. Draw it before the actor itself. */
export function drawCelHalo(
  ctx: CanvasRenderingContext2D,
  actor: CelActor,
  x: number,
  y: number,
  width: number,
  height: number,
  color: string,
  reach: number,
): void {
  if (!bare) return
  try {
    for (const [tint, r] of [
      ['#100e25', reach + RIM_WIDTH / 2 + 1.4],
      [color, reach + RIM_WIDTH / 2],
    ] as const) {
      const solid = shape(bare, actor, tint)
      if (!solid) return
      // Wide rings need closer steps, or their edge scallops.
      const steps = r > 6 ? 48 : 24
      for (let i = 0; i < steps; i++) {
        const turn = (i * 2 * Math.PI) / steps
        ctx.drawImage(solid, x + Math.cos(turn) * r, y + Math.sin(turn) * r, width, height)
      }
    }
  } catch {
    // The number plates still tell the ships apart.
  }
}
