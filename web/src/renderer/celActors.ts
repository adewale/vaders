import layout from '../../../art/cel/actors.json'
import sheetUrl from '../../../art/cel/actors.png'
import type { AlienEntity, PlayerSlot } from '../../../shared/types'
import { decodeImage } from './decodeImage'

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

type Sheet = HTMLImageElement | HTMLCanvasElement | OffscreenCanvas
let sheet: Sheet | undefined
/** The same drawings, `grain` times the size, for dense screens and the workshop's close-ups. */
let large: { sheet: Sheet; bare: HTMLImageElement; grain: number } | undefined
const joined = new Set([...flagship, ...reactor])
const seamless = new Set([...joined].map((index) => tiles[index]))
// Scaling reads a little past the edge of a tile, which would pick up a hairline
// of its neighbour. The finished sheet keeps the drawings this far apart.
const GUTTER = 4
const spaced = (at: number, size: number) => at + GUTTER * (2 * (at / size) + 1)

/** Where an actor's tile starts on the sheet in use. The plain image has no gutters. */
function origin({ sx, sy }: CelActor, image: CanvasImageSource): [number, number] {
  return image === bare || image === large?.bare ? [sx, sy] : [spaced(sx, tileWidth), spaced(sy, tileHeight)]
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

/** A complete sheet, and how many times larger than the usual one it is. */
async function decode(url: string): Promise<[image: HTMLImageElement, grain: number] | undefined> {
  const image = await decodeImage(url)
  const grain = image.naturalWidth / (columns * tileWidth)
  return grain >= 1 && image.naturalHeight === rows * tileHeight * grain ? [image, grain] : undefined
}

async function decodeSheet(): Promise<void> {
  try {
    const [image] = (await decode(sheetUrl)) ?? []
    if (!image) return
    bare = image
    sheet = image
    sheet = rimmed(image, 1) ?? image
  } catch {
    // A later preload can retry after a failed or interrupted download.
  }
}

/** Use a larger sheet wherever an actor is drawn larger than its tile. Without it, all is as before. */
export async function preloadLargeCelActors(url: string): Promise<void> {
  if (large || typeof Image === 'undefined') return
  try {
    const [image, grain] = (await decode(url)) ?? []
    if (image && grain) large = { sheet: rimmed(image, grain) ?? image, bare: image, grain }
  } catch {
    // The usual sheet will do.
  }
}

// Ink the colour of the sky would let a crab's claws float free of its body.
// A thin cool rim holds every hull together, as a key light would on film.
const RIM = '#5b63b4'
const RIM_WIDTH = 1.7

function rimmed(image: HTMLImageElement, grain: number): OffscreenCanvas | undefined {
  if (typeof OffscreenCanvas !== 'function') return
  const width = columns * (tileWidth + 2 * GUTTER)
  const height = rows * (tileHeight + 2 * GUTTER)
  // All outlines go on one sheet that is drawn only once. WebKit can still be
  // looking at a canvas after it was drawn over for the next tile.
  const [out, shadow] = [0, 0].map(() => new OffscreenCanvas(width * grain, height * grain).getContext('2d'))
  if (!shadow || !out || !('drawImage' in out)) return
  out.scale(grain, grain)
  shadow.scale(grain, grain)
  const copy = (
    to: OffscreenCanvasRenderingContext2D,
    [x, y, w, h]: [number, number, number, number],
    left: number,
    top: number,
    wide = w,
  ) => to.drawImage(image, x * grain, y * grain, w * grain, h * grain, left, top, wide, h)
  const place = (index: number): [x: number, y: number, left: number, top: number] => {
    const { sx, sy } = tiles[index]
    return [sx, sy, spaced(sx, tileWidth), spaced(sy, tileHeight)]
  }
  out.save()
  out.beginPath()
  for (let index = 0; index < tiles.length; index++) {
    // The flagship's sections meet edge to edge, so a rim would draw seams.
    if (joined.has(index)) continue
    const [x, y, left, top] = place(index)
    copy(shadow, [x, y, tileWidth, tileHeight], left, top)
    out.rect(left, top, tileWidth, tileHeight)
  }
  shadow.globalCompositeOperation = 'source-in'
  shadow.fillStyle = RIM
  shadow.fillRect(0, 0, width, height)
  out.clip()
  const steps = 12 * grain
  for (let i = 0; i < steps; i++) {
    const turn = (i * 2 * Math.PI) / steps
    out.drawImage(shadow.canvas, Math.cos(turn) * RIM_WIDTH, Math.sin(turn) * RIM_WIDTH, width, height)
  }
  out.restore()
  for (let index = 0; index < tiles.length; index++) {
    const [x, y, left, top] = place(index)
    copy(out, [x, y, tileWidth, tileHeight], left, top)
    if (!joined.has(index)) continue
    // Carry the hull on into the gutters, so sections still meet without a gap.
    const edge = 1 / grain
    copy(out, [x, y, edge, tileHeight], left - GUTTER, top, GUTTER)
    copy(out, [x + tileWidth - edge, y, edge, tileHeight], left + tileWidth, top, GUTTER)
  }
  return out.canvas
}

type TileCanvas = OffscreenCanvas | HTMLCanvasElement
const tints = new WeakMap<CelActor, Map<string, TileCanvas>>()

function makeCanvas(grain: number): TileCanvas {
  const [width, height] = [tileWidth * grain, tileHeight * grain]
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(width, height)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}
const grainOf = (image: CanvasImageSource) => (image === large?.sheet || image === large?.bare ? large.grain : 1)

/** The large sheet if there is one and this picture needs it. A sheet much too large would look rough. */
function finer(ctx: CanvasRenderingContext2D, width: number) {
  if (!large) return
  const { a, b } = ctx.getTransform()
  return width * Math.hypot(a, b) > tileWidth * 1.1 ? large : undefined
}

// Source-atop preserves antialiased edges and applies the caller's alpha
// just once. Cache both alternating shield strengths for each pilot pose.
function flashed(image: CanvasImageSource, actor: CelActor, strength: number) {
  const variants = tints.get(actor) ?? new Map<string, TileCanvas>()
  const grain = grainOf(image)
  const key = `${strength} ${grain}`
  const cached = variants.get(key)
  if (cached) return cached
  const canvas = makeCanvas(grain)
  const { width, height } = canvas
  const ctx = canvas.getContext('2d')
  if (!ctx || !('drawImage' in ctx)) return
  const [left, top] = origin(actor, image)
  ctx.drawImage(image, left * grain, top * grain, width, height, 0, 0, width, height)
  ctx.globalCompositeOperation = 'source-atop'
  ctx.globalAlpha = strength
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  if (variants.size >= 2) variants.clear()
  variants.set(key, canvas)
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
  const { sheet: image, grain } = finer(ctx, width) ?? { sheet, grain: 1 }
  if (flash > 0) {
    try {
      const tint = flashed(image, actor, Math.min(1, flash))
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
    const inset = image !== bare || seamless.has(actor) ? 0 : 0.5
    const [left, top] = origin(actor, image).map((at) => (at + inset) * grain)
    const [wide, high] = [tileWidth, tileHeight].map((size) => (size - 2 * inset) * grain)
    ctx.drawImage(image, left, top, wide, high, x, y, width, height)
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
  const grain = grainOf(image)
  const key = `${actor.sx},${actor.sy},${color},${grain}`
  const cached = shapes.get(key)
  if (cached) return cached
  const canvas = makeCanvas(grain)
  const { width, height } = canvas
  const ctx = canvas.getContext('2d')
  if (!ctx || !('drawImage' in ctx)) return
  ctx.drawImage(image, actor.sx * grain, actor.sy * grain, width, height, 0, 0, width, height)
  ctx.globalCompositeOperation = 'source-in'
  ctx.fillStyle = color
  ctx.fillRect(0, 0, width, height)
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
      const solid = shape(finer(ctx, width)?.bare ?? bare, actor, tint)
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
