import { ALIEN_DROP_STEP, ALIEN_MOVE_STEP, LAYOUT, type Entity, type GameState } from '../../../shared/types'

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
  const x = (alien.flight?.homeX ?? alien.x) - alien.col * pitch - LAYOUT.ALIEN_MIN_X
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
