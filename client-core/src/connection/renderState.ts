// Pair up moving objects once per sync. Samples are read-only views of the
// authoritative state. Only objects whose screen position changes need a copy.
import { flightPoint, weavePoint } from '../../../shared/chapter'
import {
  applyPlayerInput,
  LAYOUT,
  type AlienEntity,
  type BulletEntity,
  type GameState,
  type InputState,
  type UFOEntity,
} from '../../../shared/types'

type Mover = AlienEntity | UFOEntity

// The server rounds curved flight to whole cells. That reads as a staircase
// at 60 frames a second, so a browser may ask for the curve underneath.
function onCurve(ship: Mover, state: GameState): { x: number; y: number } {
  if (ship.kind !== 'alien' || !ship.alive) return ship
  let point: { x: number; y: number } | undefined
  if (ship.flight && ship.beamUntil == null) point = flightPoint(ship, ship.flight, state.tick)
  else if (ship.role === 'weaver' && state.chapter) point = weavePoint(ship, state.tick - state.chapter.started)
  // The drawing must stay with the hull that takes the hit.
  if (!point || Math.abs(point.x - ship.x) > 0.51 || Math.abs(point.y - ship.y) > 0.51) return ship
  return point
}

function flying(ship: Mover): boolean {
  return ship.kind === 'alien' && (ship.flight != null || ship.role === 'weaver')
}

export function createRenderSampler(current: GameState, previous: GameState | null, localId: string | null) {
  const interpolate =
    current.status === 'playing' &&
    previous?.status === 'playing' &&
    previous.roomCode === current.roomCode &&
    previous.wave === current.wave &&
    previous.tick + 1 === current.tick
  const moving: { index: number; from: Mover; to: Mover }[] = []
  const remote: { id: string; fromX: number }[] = []
  if (interpolate) {
    // Movement is infrequent. Most ticks only need the same-index check.
    // A kill or spawn can reorder the array, so fall back to IDs on mismatch.
    let byId: Map<string, Mover> | undefined
    for (const [index, to] of current.entities.entries()) {
      if (to.kind !== 'alien' && to.kind !== 'ufo') continue
      const atIndex = previous.entities[index]
      let from = atIndex?.kind === to.kind && atIndex.id === to.id ? atIndex : undefined
      if (!from) {
        if (!byId) {
          byId = new Map()
          for (const entity of previous.entities) {
            if (entity.kind === 'alien' || entity.kind === 'ufo') byId.set(entity.id, entity)
          }
        }
        from = byId.get(to.id)
      }
      if (from && (from.x !== to.x || from.y !== to.y || flying(to))) moving.push({ index, from, to })
    }
    for (const [id, to] of Object.entries(current.players)) {
      const from = previous.players[id]
      if (id !== localId && to.alive && from?.alive && from.x !== to.x) remote.push({ id, fromX: from.x })
    }
  }

  /**
   * `curved` draws flight between grid cells. The terminal has none, so it never asks.
   * `firing` shows a shot the server hasn't confirmed: the flash, and a bolt held at the gun.
   */
  return (input: InputState, progress: number, curved = false, firing = false): GameState => {
    if (current.status !== 'playing') return current
    const t = Math.max(0, Math.min(1, progress))
    let { players, entities } = current
    if ((t < 1 || curved) && moving.length) {
      entities = entities.slice()
      for (const { index, from, to } of moving) {
        const a = curved && previous ? onCurve(from, previous) : from
        const b = curved ? onCurve(to, current) : to
        entities[index] = { ...to, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
      }
    }
    if (t < 1 && remote.length) {
      players = { ...players }
      for (const { id, fromX } of remote) {
        const player = players[id]
        players[id] = { ...player, x: fromX + (player.x - fromX) * t }
      }
    }
    // Always predict from the latest server position. Multiple repaints of
    // one tick must never accumulate extra steps, even on a 120 Hz screen.
    const local = localId ? current.players[localId] : undefined
    if (local?.alive && (input.left || input.right)) {
      const speed = current.config.playerMoveSpeed
      const target = applyPlayerInput(local.x, input, speed)
      const prior = interpolate ? previous.players[local.id] : undefined
      // A press or reversal gets a full step immediately. Once the server
      // confirms steady movement, travel that step over the display frames
      // between ticks. The terminal always samples at t=1.
      const steady =
        prior?.alive &&
        local.x - prior.x === target - local.x &&
        local.inputState?.left === input.left &&
        local.inputState?.right === input.right
      const x = steady ? local.x + (target - local.x) * t : target
      if (x !== local.x) {
        if (players === current.players) players = { ...players }
        players[local.id] = { ...local, x }
      }
    }
    if (local?.alive && firing) {
      const { x } = players[local.id]
      if (players === current.players) players = { ...players }
      players[local.id] = { ...players[local.id], lastShotTick: current.tick }
      const bolt: BulletEntity = {
        kind: 'bullet',
        id: `b_unconfirmed_${local.id}`,
        x,
        y: LAYOUT.PLAYER_Y - LAYOUT.BULLET_SPAWN_OFFSET,
        ownerId: local.id,
        dy: -1,
      }
      entities = [...entities, bolt]
    }
    return players === current.players && entities === current.entities ? current : { ...current, players, entities }
  }
}
