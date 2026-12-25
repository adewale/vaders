// Draws the cells where each thing can be hit over the picture of it.
import { type GameState, HITBOX, LAYOUT } from '../../../../shared/types'

type Point = [x: number, y: number]
export interface Outline {
  shape: Point[]
  ink: string
}

export const BOX_INKS = { alien: '#ff4d6d', ship: '#5dffa0', shield: '#5dffa066', shot: '#ffffff', barrier: '#ffd84a' }

// Your shot counts as a hit one row above or below its target too (COLLISION_V).
const REACH = LAYOUT.COLLISION_V - 1
const box = (x: number, y: number, width: number, height: number): Point[] => [
  [x, y],
  [x + width, y],
  [x + width, y + height],
  [x, y + height],
]
const tall = (x: number, y: number, width: number) => box(x, y - REACH, width, 1 + 2 * REACH)

/** The wing tips are outside. */
const hull = (centre: number) =>
  box(centre - HITBOX.PLAYER_HALF_WIDTH, LAYOUT.PLAYER_Y, 2 * HITBOX.PLAYER_HALF_WIDTH + 1, LAYOUT.PLAYER_HEIGHT)

/** `duel` leaves only your ship and the shots at it. */
export function outlines(state: GameState, duel = false): Outline[] {
  const found: Outline[] = []
  for (const e of state.entities) {
    if (duel && e.kind !== 'bullet') continue
    if (e.kind === 'alien' && e.alive) {
      found.push({ shape: tall(e.x, e.y, HITBOX.ALIEN_WIDTH), ink: BOX_INKS.alien })
      if (e.beamUntil != null) {
        const top = e.y + HITBOX.ALIEN_HEIGHT
        found.push({ shape: box(e.x, top, HITBOX.ALIEN_WIDTH, LAYOUT.PLAYER_Y + 2 - top), ink: BOX_INKS.alien })
      }
    } else if (e.kind === 'ufo' && e.alive) found.push({ shape: tall(e.x, e.y, HITBOX.UFO_WIDTH), ink: BOX_INKS.alien })
    else if (e.kind === 'bullet') found.push({ shape: box(e.x, e.y, 1, 1), ink: BOX_INKS.shot })
    else if (e.kind === 'barrier') {
      for (const s of e.segments) {
        if (s.health <= 0) continue
        const [w, h] = [HITBOX.BARRIER_SEGMENT_WIDTH, HITBOX.BARRIER_SEGMENT_HEIGHT]
        found.push({ shape: box(e.x + s.offsetX * w, LAYOUT.BARRIER_Y + s.offsetY * h, w, h), ink: BOX_INKS.barrier })
      }
    }
  }
  for (const p of Object.values(state.players)) {
    if (!p.alive) continue
    const safe = (p.invulnerableUntilTick ?? 0) > state.tick
    found.push({ shape: hull(p.x), ink: safe ? BOX_INKS.shield : BOX_INKS.ship })
  }
  return found
}

/** The game glides ships and aliens itself before it draws them. Shots glide as it draws. */
export function gliding(before: GameState | null | undefined, state: GameState, t = 1): GameState {
  if (!before || before.tick + 1 !== state.tick) return state
  const were = new Map(before.entities.map((e) => [e.id, e]))
  return {
    ...state,
    entities: state.entities.map((e) => {
      const was = were.get(e.id)
      return e.kind === 'bullet' && was?.kind === 'bullet' ? { ...e, y: was.y + (e.y - was.y) * t } : e
    }),
  }
}

/** An empty overlay as large as the window, in its own pixels. */
export function clean(overlay: HTMLCanvasElement) {
  const ctx = overlay.getContext('2d')
  if (!ctx) return
  const ratio = window.devicePixelRatio || 1
  const [w, h] = [window.innerWidth * ratio, window.innerHeight * ratio]
  if (overlay.width !== Math.round(w) || overlay.height !== Math.round(h)) {
    overlay.width = Math.round(w)
    overlay.height = Math.round(h)
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.clearRect(0, 0, window.innerWidth, window.innerHeight)
  return ctx
}

/** Where the game's own canvas is, and how large its cells are. */
export function board(state: GameState) {
  const at = document.querySelector('[data-testid="game-canvas"]')?.getBoundingClientRect()
  return at && { left: at.left, top: at.top, cell: at.width / state.config.width, row: at.height / state.config.height }
}

export function drawBoxes(ctx: CanvasRenderingContext2D, state: GameState, duel = false) {
  const at = board(state)
  if (!at) return
  const { left, top, cell, row } = at
  ctx.lineWidth = 1.5
  for (const { shape, ink } of outlines(state, duel)) {
    ctx.strokeStyle = ink
    ctx.beginPath()
    for (const [x, y] of shape) ctx.lineTo(left + x * cell, top + y * row)
    ctx.closePath()
    ctx.stroke()
  }
}
