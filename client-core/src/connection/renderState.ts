// Pair up moving objects once per sync. Samples are read-only views of the
// authoritative state. Only objects whose screen position changes need a copy.
import { applyPlayerInput, type AlienEntity, type GameState, type InputState } from '../../../shared/types'

export function createRenderSampler(current: GameState, previous: GameState | null, localId: string | null) {
  const interpolate =
    current.status === 'playing' &&
    previous?.status === 'playing' &&
    previous.roomCode === current.roomCode &&
    previous.wave === current.wave &&
    previous.tick + 1 === current.tick
  const moving: { index: number; from: AlienEntity; to: AlienEntity }[] = []
  const remote: { id: string; fromX: number }[] = []
  if (interpolate) {
    // Movement is infrequent. Most ticks only need the same-index check.
    // A kill or spawn can reorder the array, so fall back to IDs on mismatch.
    let byId: Map<string, AlienEntity> | undefined
    for (const [index, to] of current.entities.entries()) {
      if (to.kind !== 'alien') continue
      const atIndex = previous.entities[index]
      let from = atIndex?.kind === 'alien' && atIndex.id === to.id ? atIndex : undefined
      if (!from) {
        if (!byId) {
          byId = new Map()
          for (const entity of previous.entities) if (entity.kind === 'alien') byId.set(entity.id, entity)
        }
        from = byId.get(to.id)
      }
      if (from && (from.x !== to.x || from.y !== to.y)) moving.push({ index, from, to })
    }
    for (const [id, to] of Object.entries(current.players)) {
      const from = previous.players[id]
      if (id !== localId && to.alive && from?.alive && from.x !== to.x) remote.push({ id, fromX: from.x })
    }
  }

  return (input: InputState, progress: number): GameState => {
    if (current.status !== 'playing') return current
    const t = Math.max(0, Math.min(1, progress))
    let { players, entities } = current
    if (t < 1 && moving.length) {
      entities = entities.slice()
      for (const { index, from, to } of moving) {
        entities[index] = { ...to, x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }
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
    return players === current.players && entities === current.entities ? current : { ...current, players, entities }
  }
}
