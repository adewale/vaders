import { ALIEN_DROP_STEP, ALIEN_MOVE_STEP, LAYOUT, type Entity, type GameState } from '../../../shared/types'

// Any surviving alien gives the same grid origin. Its parity flips with
// each horizontal step or drop, even after a kill, a missed sync or a rejoin.
export function formationPose(entities: readonly Entity[]): 'a' | 'b' {
  const alien = entities.find((e) => e.kind === 'alien' && e.alive)
  if (alien?.kind !== 'alien') return 'a'
  const x = alien.x - alien.col * LAYOUT.ALIEN_COL_SPACING - LAYOUT.ALIEN_MIN_X
  const y = alien.y - alien.row * LAYOUT.ALIEN_ROW_SPACING - LAYOUT.ALIEN_START_Y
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
    current.entities.some((e) => e.kind === 'alien' && e.alive) &&
    formationPose(previous.entities) !== formationPose(current.entities)
  )
}
