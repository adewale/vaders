// A busy machine draws some server updates and skips others. What happened in
// the skipped ones must still show.
import { beforeEach, expect, it } from 'vitest'
import type { GameState } from '../../../shared/types'
import { ME, newMatch } from '../workshop/game/room'
import { buildDrawCommands, resetEffects, shakeNow } from './canvasRenderer'

beforeEach(() => resetEffects())

const later = (state: GameState, ticks: number, change: (state: GameState) => void = () => {}) => {
  const next = structuredClone(state)
  next.tick += ticks
  change(next)
  return next
}
const kinds = (state: GameState, prev: GameState) =>
  buildDrawCommands(state, ME, prev).map((c) => ('kind' in c ? c.kind : ''))
const start = () => {
  const state = newMatch({ wave: 1, crew: 1, from: 'start' }, 7)
  expect(state.players[ME]).toBeDefined()
  return state
}
const loseShip = (state: GameState) => Object.assign(state.players[ME], { alive: false, lives: 2 })
const loseAlien = (state: GameState) => {
  state.entities.splice(
    state.entities.findIndex((e) => e.kind === 'alien'),
    1,
  )
}

it('shakes and explodes for a hit that fell between two pictures', () => {
  const seen = start()
  buildDrawCommands(seen, ME, null)
  const hit = later(seen, 1, loseShip)
  const now = later(hit, 1)
  expect(kinds(now, hit)).toContain('explosion-flash')
  expect(shakeNow().ticks).toBeGreaterThan(0)
  // Once is enough.
  const { ticks } = shakeNow()
  buildDrawCommands(later(now, 1), ME, now)
  expect(shakeNow().ticks).toBeLessThan(ticks)
})

it('explodes an alien shot down between two pictures', () => {
  const seen = start()
  buildDrawCommands(seen, ME, null)
  const gone = later(seen, 1, loseAlien)
  expect(kinds(later(gone, 1), gone)).toContain('explosion-flash')
})

it('leaves the past alone after a long gap, as when a hidden tab returns', () => {
  const seen = start()
  buildDrawCommands(seen, ME, null)
  const gone = later(seen, 60, (state) => {
    loseShip(state)
    loseAlien(state)
  })
  expect(kinds(later(gone, 1), gone)).not.toContain('explosion-flash')
  expect(shakeNow().ticks).toBe(0)
})
