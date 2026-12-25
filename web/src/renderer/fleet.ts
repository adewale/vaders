// Only the browser paint pass uses the Blender sheet. Keep the original
// bitmap on every draw command for fallback, debris and the terminal.
import layout from '../../../art/fleet/fleet.json'
import sheetUrl from '../../../art/fleet/fleet.png'
import type { AlienEntity, PlayerSlot } from '../../../shared/types'
import { decodeImage } from './decodeImage'

export const [TILE_W, TILE_H] = layout.tile
export const COLUMNS = layout.rows[0].length
const POSE_B = COLUMNS * layout.poseRows.b
const FLAGSHIP = COLUMNS * 2
const ranks = { squid: 4, crab: 5, octopus: 6 }
const specials = { diver: 8, hunter: 9, escort: 10, weaver: 11, splitter: 12, shard: 13, commander: 14, captor: 15 }

// Use the absolute wave and original formation slot. Crossing a lane, losing
// the leader or joining mid-attack must never change an enemy's appearance.
export function alienTile(wave: number, alien: AlienEntity, pose: 'a' | 'b'): number | undefined {
  if (wave < 4) return
  const { role, type, col, row } = alien
  const offset = pose === 'b' ? POSE_B : 0
  if (role === 'wing' || role === 'core') {
    if (wave < 8 || !Number.isInteger(col) || col < 0 || col >= layout.flagship.length) return
    if ((role === 'core') === (col === 2)) return offset + FLAGSHIP + col
    return
  }
  if (role) {
    // The Gauntlet has three moving ranks of otherwise identical weavers.
    if (role === 'weaver' && wave === 6 && row === 0) return
    if (wave === 4 && role !== 'diver') return
    if (Object.hasOwn(specials, role)) return offset + specials[role]
    return
  }
  if (wave >= 8 || (wave >= 7 && type === 'crab') || (wave >= 5 && type === 'octopus')) {
    return offset + ranks[type]
  }
}

export function pilotTile(wave: number, slot: PlayerSlot) {
  return wave >= 7 ? slot - 1 : undefined
}

export function saucerTile(wave: number, pose: number) {
  return wave >= 5 ? 7 + pose * POSE_B : undefined
}

export let fleetSheet: HTMLImageElement | undefined
let loading: Promise<void> | undefined

// Start during wave three, or on a late join. Never block a frame on I/O.
// Failed downloads leave all classic sprites intact and can retry next wave.
export async function preloadFleet(): Promise<void> {
  // A slow request can straddle a wave boundary. If it fails, the newer
  // wave still gets its retry without starting a second parallel download.
  if (loading) await loading
  if (fleetSheet || typeof Image === 'undefined') return
  loading ??= decodeSheet().finally(() => {
    loading = undefined
  })
  return loading
}

async function decodeSheet() {
  try {
    const img = await decodeImage(sheetUrl)
    if (img.naturalWidth === COLUMNS * TILE_W && img.naturalHeight === 2 * layout.rows.length * TILE_H) {
      fleetSheet = img
    }
  } catch {
    // Offline, corrupt or unsupported image. The normal atlas is always usable.
  }
}
