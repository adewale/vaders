import { describe, expect, test } from 'bun:test'
import type { GameState } from '../../shared/types'
import { bestLine, bestSummary, compareBest, readBests } from './best'
import { departed, departureText } from './connection/useDepartures'
import { explainDefeat } from './defeat'

const over = (me: object, rest: object = {}) =>
  ({
    status: 'game_over',
    result: 'defeat',
    mode: 'solo',
    ending: 'lives',
    score: 500,
    wave: 3,
    players: { me: { id: 'me', name: 'Alex', slot: 1, ...me } },
    ...rest,
  }) as unknown as GameState

describe('why the match ended', () => {
  test('names the last hit, what to know about it, and every loss', () => {
    const said = explainDefeat(over({ lastHit: 'hunter', losses: { hunter: 1, shot: 2 } }), 'me')!
    expect(said.reason).toBe('Last ship lost to a Hunter.')
    expect(said.tip).toContain('brackets')
    expect(said.tally).toBe('Ships lost: 2 to alien shots, 1 to a Hunter')
  })
  test('says when the fleet landed or somebody ended the match', () => {
    const lost = { lastHit: 'shot', losses: { shot: 1 } }
    expect(explainDefeat(over(lost, { ending: 'invaded' }), 'me')).toEqual({ reason: 'The aliens reached the bottom.' })
    expect(explainDefeat(over({}, { ending: 'forfeit' }), 'me')).toEqual({ reason: 'You ended the game.' })
    expect(explainDefeat(over({}, { ending: 'forfeit', mode: 'coop' }), 'me')!.reason).toBe('Your team ended the game.')
  })
  test('stays quiet about anything it does not know', () => {
    expect(explainDefeat(over({}, { ending: undefined }), 'me')).toBeNull()
    expect(explainDefeat(over({ lastHit: 'constructor' }), 'me')).toBeNull()
    expect(explainDefeat(over({ lastHit: 'shot' }, { result: 'victory' }), 'me')).toBeNull()
  })
})

describe('best scores', () => {
  test('keeps the better score and the further wave, solo apart from team', () => {
    const first = compareBest({}, over({}))
    expect(first.bests).toEqual({ solo: { score: 500, wave: 3 } })
    expect(bestLine(first.result!)).toBe('Saved as your score to beat')
    const further = compareBest(first.bests, over({}, { score: 400, wave: 5 }))
    expect(further.bests).toEqual({ solo: { score: 500, wave: 5 } })
    expect(bestLine(further.result!)).toBe('Your furthest wave yet. Best score: 500')
    const better = compareBest(further.bests, over({}, { score: 12_345, wave: 2 }))
    expect(bestLine(better.result!)).toBe('New best score. Before: 500')
    const team = compareBest(better.bests, over({}, { mode: 'coop' }))
    expect(bestSummary(team.bests)).toBe('Best solo 12,345, wave 5  ·  Best team 500, wave 3')
    // The same result seen twice is not a new best, and nothing needs saving.
    expect(compareBest(team.bests, over({})).bests).toBe(team.bests)
  })
  test('ignores a scoreless match and damaged storage', () => {
    expect(compareBest({}, over({}, { score: 0 }))).toEqual({ bests: {}, result: null })
    for (const raw of [
      null,
      7,
      'x',
      [],
      { solo: 3 },
      { solo: { score: '9', wave: 1 } },
      { team: { score: -1, wave: 1 } },
    ])
      expect(readBests(raw)).toEqual({})
  })
})

test('says who left', () => {
  const both = over({}, { players: { a: { id: 'a', name: 'Alex', slot: 1 }, b: { id: 'b', name: ' ', slot: 2 } } })
  const none = { ...both, players: {} } as GameState
  expect(departureText(departed(both, none))).toBe('Alex and P2 left the game')
  expect(departureText(departed(both, both))).toBe('')
  expect(departed(null, both)).toEqual([])
})
