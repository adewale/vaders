import { expect, test } from 'bun:test'
import { createDefaultGameState } from '../../../shared/state-defaults'
import { ALIEN_DROP_STEP, ALIEN_MOVE_STEP, createAlienFormation, type GameState } from '../../../shared/types'
import { didFormationStep, formationPose, formationY } from './formation'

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

test('raiding aliens and continuous gallery sweeps do not sound a marching step', () => {
  const [alien] = createAlienFormation(1, 1)
  const before: GameState = { ...createDefaultGameState('ABCDEF'), entities: [alien], status: 'playing', tick: 9 }
  const flight = {
    phase: 'dive',
    target: 1,
    fromX: alien.x,
    fromY: alien.y,
    homeX: alien.x,
    homeY: alien.y,
    start: 2,
    aim: 40,
    bend: 8,
  } as const
  const dive = { ...alien, flight, x: alien.x + 2 }
  expect(didFormationStep(before, { ...before, tick: 10, entities: [dive] })).toBe(false)
  const weaver = { ...alien, role: 'weaver' as const }
  expect(
    didFormationStep(
      { ...before, entities: [weaver] },
      { ...before, tick: 10, entities: [{ ...weaver, x: weaver.x + 2 }] },
    ),
  ).toBe(false)
})

test('weavers beat in time even if the leading alien moves or is destroyed', () => {
  const gallery = createAlienFormation(3, 1).map((a) => ({ ...a, role: 'weaver' as const }))
  for (let i = 0; i < 20; i++) {
    gallery[0].x++
    if (i === 5) gallery[0].alive = false
    expect(formationPose(gallery, i)).toBe(i < 10 ? 'a' : 'b')
    expect(formationPose(gallery, 0)).toBe('a')
  }
})

test('a last-tick reveal rejoin lands on the server rows as soon as play starts', () => {
  const state = createDefaultGameState('ABCDEF')
  const aliens = createAlienFormation(11, 6)
  state.status = 'wipe_reveal'
  state.wipeTicksRemaining = 1
  for (const a of aliens) expect(Math.round(formationY(a, state))).toBe(a.y)
  state.status = 'playing'
  state.wipeTicksRemaining = null
  for (const a of aliens) expect(formationY(a, state)).toBe(a.y)
})
