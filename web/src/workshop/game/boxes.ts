// Draws the cells where each thing can be hit over the picture of it. Between
// two updates the boxes glide as the picture does, so the two can be compared.
import { type GameState, HITBOX, LAYOUT } from '../../../../shared/types'

type Point = [x: number, y: number]
export interface Outline {
  shape: Point[]
  ink: string
}

export const BOX_INKS = { alien: '#ff4d6d', ship: '#5dffa0', shield: '#5dffa066', shot: '#ffffff', shelter: '#ffd84a' }

// A shot counts as a hit one row above or below its target too (COLLISION_V).
const REACH = LAYOUT.COLLISION_V - 1
const box = (x: number, y: number, width: number, height: number): Point[] => [
  [x, y],
  [x + width, y],
  [x + width, y + height],
  [x, y + height],
]
const tall = (x: number, y: number, width: number) => box(x, y - REACH, width, 1 + 2 * REACH)

/** The nose reaches one row higher than the hull. The wing tips are outside. */
function hull(centre: number): Point[] {
  const [x, wide, nose] = [centre + 0.5, HITBOX.PLAYER_HALF_WIDTH + 0.5, HITBOX.PLAYER_NOSE_HALF_WIDTH + 0.5]
  const [tip, shoulder, foot] = [LAYOUT.PLAYER_Y - 1, LAYOUT.PLAYER_Y, LAYOUT.PLAYER_Y + LAYOUT.COLLISION_V]
  const right: Point[] = [
    [nose, tip],
    [nose, shoulder],
    [wide, shoulder],
    [wide, foot],
  ]
  const left = right.map(([dx, y]): Point => [-dx, y]).reverse()
  return [...right, ...left].map(([dx, y]) => [x + dx, y])
}

export function outlines(state: GameState): Outline[] {
  const found: Outline[] = []
  for (const e of state.entities) {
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
        found.push({ shape: box(e.x + s.offsetX * w, LAYOUT.BARRIER_Y + s.offsetY * h, w, h), ink: BOX_INKS.shelter })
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

/** The last update, moved back to the moment the picture shows. */
export function gliding(before: GameState | undefined, state: GameState, t: number): GameState {
  if (!before || before.tick + 1 !== state.tick) return state
  const back = <T extends { x: number; y?: number }>(now: T, was: T | undefined): T =>
    was
      ? {
          ...now,
          x: was.x + (now.x - was.x) * t,
          ...(now.y !== undefined && was.y !== undefined && { y: was.y + (now.y - was.y) * t }),
        }
      : now
  const were = new Map(before.entities.map((e) => [e.id, e]))
  return {
    ...state,
    entities: state.entities.map((e) => (e.kind === 'barrier' ? e : back(e, were.get(e.id) as typeof e | undefined))),
    players: Object.fromEntries(Object.entries(state.players).map(([id, p]) => [id, back(p, before.players[id])])),
  }
}

/** Keeps an overlay on the game's own canvas. */
export function drawBoxes(overlay: HTMLCanvasElement, state: GameState | undefined) {
  const board = document.querySelector('[data-testid="game-canvas"]')
  const ctx = overlay.getContext('2d')
  if (!ctx) return
  const ratio = window.devicePixelRatio || 1
  const [w, h] = [window.innerWidth * ratio, window.innerHeight * ratio]
  if (overlay.width !== Math.round(w) || overlay.height !== Math.round(h)) {
    overlay.width = Math.round(w)
    overlay.height = Math.round(h)
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, overlay.width, overlay.height)
  if (!board || !state) return
  const at = board.getBoundingClientRect()
  const cell = (at.width / state.config.width) * ratio
  const row = (at.height / state.config.height) * ratio
  ctx.translate(at.left * ratio, at.top * ratio)
  ctx.lineWidth = Math.max(1, 1.5 * ratio)
  for (const { shape, ink } of outlines(state)) {
    ctx.strokeStyle = ink
    ctx.beginPath()
    for (const [x, y] of shape) ctx.lineTo(x * cell, y * row)
    ctx.closePath()
    ctx.stroke()
  }
}
