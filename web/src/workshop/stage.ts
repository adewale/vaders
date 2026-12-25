// Small staged moments, painted by the game's own renderers. A view never
// draws a ship itself, so it can't drift from what players see.
import { type ColoredChar } from '../../../client-core/src/animation/gradient'
import { createDefaultGameState } from '../../../shared/state-defaults'
import {
  ALIEN_MOVE_STEP,
  type AlienEntity,
  type AlienRole,
  type BulletEntity,
  type ChapterNotice,
  type ClassicAlienType,
  type Entity,
  type GameState,
  LAYOUT,
  type Player,
  type PlayerSlot,
} from '../../../shared/types'
import { preloadCelActors } from '../renderer/celActors'
import { preloadCelBackdrop } from '../renderer/celBackdrop'
import { preloadCelHeroes } from '../renderer/celHeroes'
import {
  buildDrawCommands,
  type DrawCommand,
  executeDrawCommands,
  resetEffects,
  triggerFlash,
} from '../renderer/canvasRenderer'
import { applyCRTEffect, setCRTEnabled } from '../renderer/crtEffect'
import { preloadFleet } from '../renderer/fleet'
import { coopPlayer } from '../testing/coopFixture'
import { FONT_DISPLAY, FONT_HUD, loadCelType } from '../typography'

export type Look = 'cel' | 'classic' | 'terminal'
type Ctx = CanvasRenderingContext2D

export interface View {
  look: Look
  /** What sets this view apart from the row's other views in the same look. */
  label?: string
  width: number
  height: number
  /** Ticks (30 a second) before the action repeats. Without it the view never ends. */
  loop?: number
  /** The tick to hold on when the viewer prefers no motion. */
  pose?: number
  /** Nothing moves, so one painting is enough. */
  still?: boolean
  paint(ctx: Ctx, tick: number): void
  /** The game writes its messages in HTML. Such a view is shown with the game's own style sheet. */
  message?: Message
}
export interface Message {
  text: string
  kind?: ChapterNotice['kind']
  /** Hangs under the wave cleared title. */
  award?: boolean
}

/** Everything the painters need before the first picture. Skies can arrive late. */
export async function loadArt(): Promise<void> {
  await Promise.all([
    preloadCelActors(),
    preloadCelHeroes(),
    preloadFleet(),
    loadCelType(),
    document.fonts?.load(`24px ${FONT_HUD}`),
    document.fonts?.load(`24px ${FONT_DISPLAY}`),
  ]).catch(() => {})
  for (const wave of [1, 6, 8]) void preloadCelBackdrop(wave)
}

// ─── Actors ──────────────────────────────────────────────────────────────────

const base = createDefaultGameState('ART000')

export function moment(tick: number, wave: number, over: Partial<GameState> & { crew?: Player[] } = {}): GameState {
  const { crew = [], ...rest } = over
  return {
    ...base,
    status: 'playing',
    tick,
    wave,
    mode: crew.length > 1 ? 'coop' : 'solo',
    players: Object.fromEntries(crew.map((p) => [p.id, p])),
    ...rest,
  }
}

export const pilot = (slot: PlayerSlot, over: Partial<Player> = {}): Player =>
  coopPlayer(slot, { x: 60, lastShotTick: -99, ...over })

type Kind = AlienRole | ClassicAlienType
const classics: readonly string[] = ['squid', 'crab', 'octopus']
export const isClassic = (kind: Kind): kind is ClassicAlienType => classics.includes(kind)

export function alien(kind: Kind, x: number, y: number, over: Partial<AlienEntity> = {}): AlienEntity {
  return {
    kind: 'alien',
    id: `${kind}-${over.col ?? 0}-${over.row ?? 0}`,
    type: isClassic(kind) ? kind : 'squid',
    role: isClassic(kind) ? undefined : kind,
    alive: true,
    x,
    y,
    row: 3,
    col: 5,
    points: 10,
    entering: false,
    ...over,
  }
}

/** Where column five of a fleet stands, one marching step to and fro. Each step flaps the wings. */
export const HOME = 5 * LAYOUT.ALIEN_COL_SPACING + LAYOUT.ALIEN_MIN_X
export const march = (tick: number) => HOME + ALIEN_MOVE_STEP * (Math.floor(tick / 18) % 2)

/** The five sections as the server lays them out, or a chosen few. */
export function flagship(over: (col: number) => Partial<AlienEntity> = () => ({}), cols = [0, 1, 2, 3, 4]) {
  const left = LAYOUT.ALIEN_MIN_X + 42
  return cols.map((col) =>
    alien(col === 2 ? 'core' : 'wing', left + col * LAYOUT.ALIEN_WIDTH, 6, {
      row: 0,
      col,
      hp: col === 2 ? 11 : 5, // A first solo fight.
      ...over(col),
    }),
  )
}
export const FLAGSHIP_CENTRE = (LAYOUT.ALIEN_MIN_X + 42 + 2.5 * LAYOUT.ALIEN_WIDTH) * 8

export const shot = (id: string, x: number, y: number, ownerId: string | null): BulletEntity => ({
  kind: 'bullet',
  id,
  x,
  y,
  ownerId,
  dy: ownerId ? -1 : 1,
})

// ─── Playfield Views ─────────────────────────────────────────────────────────

type Crop = readonly [x: number, y: number, width: number, height: number]

interface Shoot {
  crop: Crop
  /** Pixels to move the crop with its subject, so a marching alien flaps in place. */
  follow?: (tick: number) => number
  /** Show only this many pixels in the middle. */
  focus?: number
  frame: (tick: number) => GameState
  label?: string
  /** Record this many ticks once and repeat them. Needed wherever one tick depends on the last. */
  loop?: number
  pose?: number
  still?: boolean
  /** Whose screen this is. */
  me?: string
  /** Keep the sky and the score line, or the score line alone. */
  scene?: boolean | 'hud'
  /** How large the playfield is shown. Phones get bigger lettering. */
  scale?: number
  /** Tick of the red flash after losing a ship. */
  hurt?: number
}

export const GROUND: Record<Look, string> = { cel: '#2c2a63', classic: '#070914', terminal: '#080d19' }

function hud(c: DrawCommand): boolean {
  if (c.type === 'cel') return c.kind === 'hud'
  return 'kind' in c && !!c.kind && /^(hud-|score-)/.test(c.kind)
}
function backdrop(c: DrawCommand): boolean {
  if (c.type === 'clear' || c.type === 'image') return true
  if (c.type === 'cel') return c.kind === 'sky'
  if (c.type === 'rect' && c.isStar) return true
  return !!c.kind && /^(star|shooting|wave-burst)/.test(c.kind)
}

export function playfield(look: 'cel' | 'classic', shoot: Shoot): View {
  const { crop, frame, loop, me = null, scene, scale = 1, hurt, follow, focus } = shoot
  const [x, y, width, height] = crop
  const build = (tick: number, before: GameState | null) => {
    const drawn = buildDrawCommands(frame(tick), me, before, scale, 1, look)
    if (scene === 'hud') return drawn.filter((c) => hud(c) && !('kind' in c && c.kind === 'hud-backdrop'))
    return scene ? drawn : drawn.filter((c) => !backdrop(c) && !hud(c))
  }
  let film: DrawCommand[][] | undefined

  return {
    look,
    label: shoot.label,
    width,
    height,
    loop,
    pose: shoot.pose,
    still: shoot.still,
    paint(ctx, tick) {
      let drawn: DrawCommand[]
      if (loop) {
        if (!film) {
          resetEffects()
          film = Array.from({ length: loop }, (_, t) => build(t, t ? frame(t - 1) : null))
        }
        drawn = film[tick % loop]
      } else {
        drawn = build(tick, null)
      }
      // The effect systems are shared by every view. Leave nothing behind.
      resetEffects()
      const flash = hurt !== undefined && loop ? (tick % loop) - hurt : -1
      if (flash >= 0 && flash < 3) triggerFlash('rgba(255, 0, 0, 0.20)', 3)

      ctx.fillStyle = GROUND[look]
      ctx.fillRect(0, 0, width, height)
      ctx.save()
      ctx.translate(-x - (follow?.(tick) ?? 0), -y)
      // The tube effect copies the whole canvas, so it has to follow the crop.
      setCRTEnabled(false)
      executeDrawCommands(ctx, drawn, tick, scale)
      setCRTEnabled(true)
      ctx.restore()
      if (flash >= 0) resetEffects()
      if (look === 'classic') applyCRTEffect(ctx, width, height, tick, scale)
      if (focus) {
        const side = (width - focus) / 2
        ctx.fillStyle = GROUND[look]
        ctx.fillRect(0, 0, side, height)
        ctx.fillRect(width - side, 0, side, height)
      }
    },
  }
}

/** The same moment in both browser styles. Classic can differ, for one because its debris fades sooner. */
export const both = (shoot: Shoot, classic?: Partial<Shoot>): View[] => [
  playfield('cel', shoot),
  playfield('classic', { ...shoot, ...classic }),
]

export const entities = (...list: Entity[]) => ({ entities: list })

// ─── Terminal Views ──────────────────────────────────────────────────────────

const COL = 8
const ROW = 16
const DOTS = [
  [0, 0, 0x01],
  [0, 1, 0x02],
  [0, 2, 0x04],
  [1, 0, 0x08],
  [1, 1, 0x10],
  [1, 2, 0x20],
  [0, 3, 0x40],
  [1, 3, 0x80],
] as const

export interface Screen {
  /** `lines` from a cell, one colour each or one for all. */
  print(x: number, y: number, lines: readonly string[], ink: string | readonly string[], paper?: string): void
  gradient(x: number, y: number, lines: ColoredChar[][]): void
}

function glyph(ctx: Ctx, char: string, x: number, y: number) {
  const code = char.charCodeAt(0)
  if (code >= 0x2800 && code < 0x2900) {
    // Fonts disagree about braille, so place the dots as a terminal would.
    for (const [dx, dy, bit] of DOTS) {
      if (code & bit) ctx.fillRect(x + 0.6 + dx * 4, y + 0.6 + dy * 4, 2.8, 2.8)
    }
  } else if (char === '█') ctx.fillRect(x, y, COL + 0.3, ROW + 0.3)
  else if (char !== ' ') ctx.fillText(char, x + COL / 2, y + ROW / 2 + 1)
}

const MONO = 'bold 13.3px Menlo, Consolas, "DejaVu Sans Mono", "Liberation Mono", monospace'
/** A whole captured screen. A run is a length in cells, an ink, a paper and a set of text styles. */
export function drawCells(ctx: Ctx, rows: string[], runs: number[], palette: string[]) {
  const text = [...rows.join('')]
  const cols = [...rows[0]].length
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, cols * COL, rows.length * ROW)
  ctx.font = MONO
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  let cell = 0
  for (let i = 0; i < runs.length; i += 4) {
    const [length, ink, paper, style] = runs.slice(i, i + 4)
    for (const end = cell + length; cell < end; cell++) {
      const [x, y] = [(cell % cols) * COL, Math.floor(cell / cols) * ROW]
      if (palette[paper]) {
        ctx.fillStyle = palette[paper]
        ctx.fillRect(x, y, COL + 0.3, ROW + 0.3)
      }
      ctx.fillStyle = palette[ink] || '#fff'
      ctx.globalAlpha = style & 2 ? 0.6 : 1 // Dim.
      glyph(ctx, text[cell], x, y)
      ctx.globalAlpha = 1
    }
  }
}

export function terminal(
  cols: number,
  rows: number,
  draw: (screen: Screen, tick: number) => void,
  over: Partial<View> = {},
): View {
  return {
    look: 'terminal',
    width: cols * COL,
    height: rows * ROW,
    ...over,
    paint(ctx, tick) {
      ctx.fillStyle = GROUND.terminal
      ctx.fillRect(0, 0, cols * COL, rows * ROW)
      ctx.font = MONO
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      const at = over.loop ? tick % over.loop : tick
      draw(
        {
          print(x, y, lines, ink, paper) {
            for (const [row, line] of lines.entries()) {
              const chars = [...line]
              if (paper) {
                ctx.fillStyle = paper
                ctx.fillRect(x * COL, (y + row) * ROW, chars.length * COL, ROW)
              }
              ctx.fillStyle = typeof ink === 'string' ? ink : ink[row]
              for (const [i, char] of chars.entries()) glyph(ctx, char, (x + i) * COL, (y + row) * ROW)
            }
          },
          gradient(x, y, lines) {
            for (const [row, line] of lines.entries()) {
              for (const [i, { char, color }] of line.entries()) {
                ctx.fillStyle = color
                glyph(ctx, char, (x + i) * COL, (y + row) * ROW)
              }
            }
          },
        },
        at,
      )
    },
  }
}
