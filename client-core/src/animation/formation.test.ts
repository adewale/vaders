import { expect, test } from 'bun:test'
import { createDefaultGameState } from '../../../shared/state-defaults'
import { ALIEN_DROP_STEP, ALIEN_MOVE_STEP, createAlienFormation, type GameState } from '../../../shared/types'
import { didFormationStep, formationPose } from './formation'

test('each surviving alien encodes the same march, including on reversals and drops', () => {
  const aliens = createAlienFormation(11, 6)
  const start = formationPose(aliens)
  for (const alien of aliens) {
    const right = { ...alien, x: alien.x + ALIEN_MOVE_STEP }
    const drop = { ...right, y: right.y + ALIEN_DROP_STEP }
    expect(formationPose([alien])).toBe(start)
    expect(formationPose([right])).not.toBe(start)
    expect(formationPose([drop])).toBe(start)
    expect(formationPose([{ ...drop, x: alien.x }])).not.toBe(start)
  }
})

test('sound the march on steps only, skipping kills, reconnects and wave changes', () => {
  const [one, two] = createAlienFormation(11, 1)
  const before: GameState = { ...createDefaultGameState('ABCDEF'), entities: [one, two], status: 'playing', tick: 9 }
  const after = { ...before, tick: 10, entities: [{ ...two, x: two.x + ALIEN_MOVE_STEP }] }
  expect(didFormationStep(before, after)).toBe(true)
  expect(didFormationStep(before, { ...after, entities: [two] })).toBe(false)
  expect(didFormationStep(after, { ...after, tick: 11, entities: [] })).toBe(false)
  expect(didFormationStep(null, after)).toBe(false)
  expect(didFormationStep(before, { ...after, tick: 11 })).toBe(false)
  expect(didFormationStep(before, { ...after, wave: before.wave + 1 })).toBe(false)
  expect(didFormationStep(before, { ...after, status: 'wipe_exit' })).toBe(false)
})
