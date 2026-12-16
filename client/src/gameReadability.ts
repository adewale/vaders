import { LAYOUT, STANDARD_WIDTH, type GameState, type Player } from '../../shared/types'

export function isTeamGame(state: GameState): boolean {
  return state.mode === 'coop' || !!state.teamStats
}

function willRespawn(player: Player) {
  return !player.captured && player.rescueY === undefined && player.lives > 0 && player.respawnAtTick !== null
}

export function shipStatus(player: Player, tick: number) {
  if (!player.alive) {
    if (player.rescueY !== undefined) return 'RETURNING'
    if (player.captured) return 'CAPTURED'
    return willRespawn(player) ? 'RESPAWN' : 'OUT'
  }
  if (player.invulnerableUntilTick !== null && tick < player.invulnerableUntilTick) return 'SHIELD'
  return ''
}

export function localStatus(player: Player, tick: number, tickIntervalMs: number): string {
  const status = shipStatus(player, tick)
  if (status !== 'RESPAWN' && status !== 'SHIELD') return status
  const until = status === 'RESPAWN' ? player.respawnAtTick : player.invulnerableUntilTick
  if (until === null || until <= tick) return status
  // Round up so the final tick of protection never reads "0.0s".
  const tenths = Math.ceil(((until - tick) * tickIntervalMs) / 100)
  return `${status} ${(tenths / 10).toFixed(1)}s`
}

export interface ShipMarker {
  player: Player
  x: number
  local: boolean
  label: string
  left: number
}

// One marker row below the ships. Pin the local caret to the gun, even in a
// four-way stack. Only move the other labels, keeping a space between them.
export function shipMarkers(players: Player[], currentPlayerId: string, visualX: (p: Player) => number): ShipMarker[] {
  const markers = players
    .filter((p) => p.alive || willRespawn(p))
    .map((player) => {
      const local = player.id === currentPlayerId
      const center = player.alive ? visualX(player) : player.x
      const x = Math.max(LAYOUT.PLAYER_MIN_X, Math.min(LAYOUT.PLAYER_MAX_X, Math.round(center)))
      return { player, x, local, label: `${local ? '^' : ''}P${player.slot}`, left: local ? x : x - 1 }
    })
    .sort((a, b) => a.x - b.x || a.player.slot - b.player.slot)

  const local = markers.find((marker) => marker.local)
  if (!local) {
    packPeers(markers, 0, STANDARD_WIDTH)
    return markers
  }

  // Split coincident ships across both sides. At a wall, move surplus
  // labels to the other side of the fixed caret.
  const peers = markers.filter((marker) => !marker.local)
  const before = peers.filter((p) => p.x < local.x).length
  const tied = peers.filter((p) => p.x === local.x).length
  const right = local.left + local.label.length
  const roomLeft = Math.floor(local.left / PEER_SPACING)
  const roomRight = Math.floor((STANDARD_WIDTH - right) / PEER_SPACING)
  const split = Math.min(roomLeft, Math.max(peers.length - roomRight, before + Math.ceil(tied / 2)))
  packPeers(peers.slice(0, split), 0, local.left - 1)
  packPeers(peers.slice(split), right + 1, STANDARD_WIDTH)
  return markers
}

const PEER_SPACING = 3 // Pn and a gap

function packPeers(peers: ShipMarker[], start: number, end: number) {
  let next = start
  for (const [i, peer] of peers.entries()) {
    const last = end - peer.label.length - (peers.length - i - 1) * PEER_SPACING
    peer.left = Math.max(next, Math.min(last, peer.left))
    next = peer.left + PEER_SPACING
  }
}
