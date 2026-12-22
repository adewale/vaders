import layout from '../../../art/cel/heroes.json'
import sheetUrl from '../../../art/cel/heroes.webp'
import type { PlayerSlot } from '../../../shared/types'
import { CEL_CHIPS, INK, paint, WHITE } from './celHudArt'

// The launch screen's face-off: four pilots climb on the left while the fleet
// comes down on the right. Each flank is composed on a 420 x 900 card.
const CARD_W = 420
const CARD_H = 900
/** What the menu column and its cursor need between the flanks, in CSS pixels. */
const MENU_WIDTH = 740
const LEAN = 0.24

type Cel = [x: number, y: number, width: number, height: number]
interface Actor {
  name: keyof typeof layout
  x: number
  y: number
  width: number
  turn: number
}

// Far to near, so the big ones overlap the small.
const pilots: Actor[] = [
  { name: 'pilot4', x: 268, y: 268, width: 118, turn: LEAN },
  { name: 'pilot3', x: 112, y: 384, width: 150, turn: LEAN },
  { name: 'pilot2', x: 318, y: 492, width: 186, turn: LEAN },
  { name: 'pilot1', x: 176, y: 680, width: 300, turn: LEAN },
]
const fleet: Actor[] = [
  { name: 'commander', x: 292, y: 128, width: 104, turn: 0.1 },
  { name: 'escort', x: 150, y: 196, width: 116, turn: -0.12 },
  { name: 'squid', x: 304, y: 268, width: 138, turn: 0.1 },
  { name: 'weaver', x: 112, y: 334, width: 158, turn: -0.14 },
  { name: 'crab', x: 300, y: 414, width: 194, turn: 0.1 },
  { name: 'octopus', x: 116, y: 510, width: 206, turn: -0.12 },
  { name: 'hunter', x: 236, y: 690, width: 334, turn: 0.07 },
]

let sheet: HTMLImageElement | undefined
let loading: Promise<void> | undefined

// The results screen: the fleet that won closes in from both sides.
const victors: Actor[] = [
  { name: 'escort', x: 286, y: 150, width: 116, turn: 0.14 },
  { name: 'weaver', x: 130, y: 232, width: 162, turn: -0.1 },
  { name: 'squid', x: 296, y: 340, width: 168, turn: 0.12 },
  { name: 'octopus', x: 128, y: 470, width: 214, turn: -0.08 },
  { name: 'crab', x: 224, y: 690, width: 318, turn: 0.09 },
]

export function celHeroesReady(): boolean {
  return !!sheet
}

export function preloadCelHeroes(): Promise<void> {
  if (sheet || typeof Image === 'undefined') return Promise.resolve()
  loading ??= (async () => {
    try {
      const image = new Image()
      image.src = sheetUrl
      await image.decode()
      sheet = image
    } catch {
      // The menu is complete without them. A later visit tries again.
    } finally {
      loading = undefined
    }
  })()
  return loading
}

/** One card's scale on this screen, or 0 where the menu needs the room. */
export function heroScale(width: number, height: number, menu = MENU_WIDTH): number {
  const flank = (width - menu) / 2
  return flank < 170 ? 0 : Math.min(flank / CARD_W, height / CARD_H, 1.7)
}

function bolt(ctx: CanvasRenderingContext2D, y: number, size: number, slot: PlayerSlot, alpha: number) {
  ctx.save()
  ctx.globalAlpha *= alpha
  ctx.translate(0, y)
  ctx.scale(size, size)
  paint(ctx, 'M0 -40 L10 -10 6 40 -6 40 -10 -10Z', CEL_CHIPS[slot][0], 5)
  paint(ctx, 'M0 -22 L2.6 -6 1 14 -1 14 -2.6 -6Z', WHITE)
  ctx.restore()
}

function flames(ctx: CanvasRenderingContext2D, size: number, slot: PlayerSlot, tick: number) {
  // Engines sit at (±26, 36) in the ship's own drawing, which is 126 wide.
  const beat = Math.floor(tick / 2)
  for (const side of [-1, 1]) {
    ctx.save()
    ctx.scale(size, size)
    ctx.translate(side * 26, 40)
    ctx.scale(1, 1 + 0.16 * Math.sin(beat * 2.4 + side) + 0.1 * Math.sin(beat * 1.3))
    paint(ctx, 'M-8.5 -4 H8.5 L7 16 0 52 -7 16Z', CEL_CHIPS[slot][0], 3, INK)
    paint(ctx, 'M-3.6 -4 H3.6 L2.4 6 0 18 -2.4 6Z', WHITE)
    ctx.restore()
  }
}

function perform(ctx: CanvasRenderingContext2D, cast: Actor[], tick: number, still: boolean, side: -1 | 1) {
  const pilot = cast === pilots
  const art = sheet
  if (!art) return
  // Every shot goes behind every ship, or a leader seems to fire on its own wing.
  for (const layer of pilot ? ['shots', 'ships'] : ['ships']) {
    for (const [i, { name, x, y, width, turn }] of cast.entries()) {
      const near = width / 300
      // They fly in one after another, nearest last, then hold station.
      const u = still ? 1 : Math.min(1, Math.max(0, (tick - i * 2) / 20))
      const late = (1 - u) ** 3
      const sway = still ? 0 : tick / 30 + i * 1.7
      const slot = (cast.length - i) as PlayerSlot
      const poses = layout[name] as Cel[]
      const [sx, sy, w, h] = poses[still ? 0 : Math.floor((tick + i * 7) / 18) % poses.length]
      const height = (width * h) / w
      ctx.save()
      ctx.translate(
        x + side * late * 560 + Math.sin(sway * 0.8) * 7 * near,
        y + late * (pilot ? 260 : -260) + Math.sin(sway * 1.3) * 12 * near,
      )
      ctx.rotate(turn + (still ? 0 : Math.sin(sway * 0.9) * 0.03))
      if (layer === 'shots') {
        // One every couple of seconds, each ship on its own beat.
        const flight = still || u < 1 ? -1 : (tick + slot * 23) % 74
        if (flight >= 0 && flight < 26) {
          bolt(ctx, -height * 0.4 - flight * 26 * near, width / 160, slot, Math.min(1, (26 - flight) / 8))
        }
      } else {
        if (pilot) flames(ctx, width / 140, slot, still ? 0 : tick)
        ctx.drawImage(art, sx, sy, w, h, -width / 2, -height / 2, width, height)
      }
      ctx.restore()
    }
  }
}

export type HeroScene = 'launch' | 'defeat'

/** Paint both flanks of a menu `width` by `height` CSS pixels. */
export function drawCelHeroes(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  tick: number,
  still: boolean,
  scene: HeroScene = 'launch',
  menu = MENU_WIDTH,
): void {
  ctx.clearRect(0, 0, width, height)
  const scale = heroScale(width, height, menu)
  if (!scale || !sheet) return
  ctx.lineJoin = 'round'
  const flank = (width - menu) / 2
  for (const [cast, side] of [
    [scene === 'launch' ? pilots : victors, -1],
    [fleet, 1],
  ] as const) {
    ctx.save()
    const centre = side < 0 ? flank / 2 : width - flank / 2
    ctx.translate(centre - (CARD_W * scale) / 2, (height - CARD_H * scale) / 2)
    ctx.scale(scale, scale)
    perform(ctx, cast, tick, still, side)
    ctx.restore()
  }
}

/** One pilot's ship for a lobby bay or a result card. Engines burn once `lit`. */
export function drawCelPortrait(
  ctx: CanvasRenderingContext2D,
  slot: PlayerSlot,
  width: number,
  height: number,
  tick: number,
  lit: boolean,
): boolean {
  ctx.clearRect(0, 0, width, height)
  if (!sheet) return false
  const [sx, sy, w, h] = layout[`pilot${slot}`][0]
  // Leave room under the hull for a full flame, so a bay's ship never shifts.
  const across = Math.min(width * 0.94, (height * 0.76 * w) / h)
  const down = (across * h) / w
  ctx.save()
  ctx.lineJoin = 'round'
  ctx.translate(width / 2, height * 0.02 + down / 2 + (lit ? Math.sin(tick / 9 + slot) * height * 0.012 : 0))
  if (lit) flames(ctx, across / 140, slot, tick)
  ctx.drawImage(sheet, sx, sy, w, h, -across / 2, -down / 2, across, down)
  ctx.restore()
  return true
}
