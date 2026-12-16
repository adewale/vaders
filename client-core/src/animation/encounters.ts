import { ARMOUR_HIT_TICKS, BEAM_TICKS } from '../../../shared/chapter'
import { LAYOUT, type AlienEntity, type GameState } from '../../../shared/types'

// One row between cover and the ships, clear of the identification markers.
export const LOCK_Y = LAYOUT.PLAYER_Y - 2

// Five steps fit between the tractor beam's two rails, even in ASCII.
// Timers still advance when decorative motion is turned off.
export function beamRemaining(until: number, tick: number) {
  return Math.min(5, Math.max(0, Math.ceil(((until - tick) * 5) / BEAM_TICKS)))
}

export function chargingSalvo(state: GameState) {
  const salvo = state.chapter?.salvo
  if (state.status === 'playing' && salvo && salvo.at > state.tick && !state.alienShootingDisabled) return salvo
}

export function armourGlint(alien: AlienEntity, tick: number, reducedMotion: boolean) {
  return !reducedMotion && alien.hitTick != null && tick >= alien.hitTick && tick - alien.hitTick < ARMOUR_HIT_TICKS
}
