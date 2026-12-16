import {
  ALIEN_DROP_STEP,
  ALIEN_MOVE_STEP,
  LAYOUT,
  WIPE_TIMING,
  type AlienEntity,
  type Entity,
  type GameState,
} from '../../../shared/types'
import { easeOutQuad } from './easing'

// The reveal is already in the server snapshot. A late join must see the
// same arrival as everyone else and land before the first playable frame.
export function formationY(alien: AlienEntity, state: GameState): number {
  if (state.status !== 'wipe_reveal') return alien.y
  const total = WIPE_TIMING.REVEAL_TICKS
  const elapsed = total - (state.wipeTicksRemaining ?? total)
  const progress = Math.min(1, Math.max(0, elapsed / total))
  const stagger = (alien.row ?? 0) * 0.08 + ((alien.col ?? 0) % 3) * 0.03
  const local = Math.max(0, Math.min(1, (progress - stagger) / (1 - stagger || 1)))
  return alien.y - 30 * (1 - easeOutQuad(local))
}

// The five touching hull sections and seven spaced escorts share a centre.
// Measure both from the escort grid so losing the hull cannot flip the pose.
const HULL_INSET = 3 * LAYOUT.ALIEN_COL_SPACING - 2 * LAYOUT.ALIEN_WIDTH

// Any surviving formation slot gives the same grid origin. Its parity flips with
// each horizontal step or drop, even after a kill, a missed sync or a rejoin.
export function formationPose(entities: readonly Entity[], motionTick = 0): 'a' | 'b' {
  const alien = entities.find((e) => e.kind === 'alien' && e.alive)
  if (alien?.kind !== 'alien') return 'a'
  // The gallery moves every tick. Give it a steady wingbeat independent
  // of the leading weaver's position or which target was just destroyed.
  if (alien.role === 'weaver') return Math.floor(motionTick / 10) % 2 === 0 ? 'a' : 'b'
  // The flagship is tiled edge-to-edge. A gap of two cells would invert
  // the march when a neighbouring armour section is shot away.
  const hull = alien.role === 'wing' || alien.role === 'core'
  const pitch = hull ? LAYOUT.ALIEN_WIDTH : LAYOUT.ALIEN_COL_SPACING
  const x = (alien.flight?.homeX ?? alien.x) - alien.col * pitch - LAYOUT.ALIEN_MIN_X - (hull ? HULL_INSET : 0)
  const y = (alien.flight?.homeY ?? alien.y) - alien.row * LAYOUT.ALIEN_ROW_SPACING - LAYOUT.ALIEN_START_Y
  const steps = Math.floor(x / ALIEN_MOVE_STEP) + Math.round(y / ALIEN_DROP_STEP)
  return steps % 2 === 0 ? 'a' : 'b'
}

/** Only sound a step during uninterrupted play. Never catch up on missed beats. */
export function didFormationStep(previous: GameState | null, current: GameState): boolean {
  return (
    previous?.status === 'playing' &&
    current.status === 'playing' &&
    current.roomCode === previous.roomCode &&
    current.wave === previous.wave &&
    current.tick === previous.tick + 1 &&
    // The gallery sweeps continuously and has no marching formation.
    current.entities.some((e) => e.kind === 'alien' && e.alive && e.role !== 'weaver') &&
    formationPose(previous.entities) !== formationPose(current.entities)
  )
}
