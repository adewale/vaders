import { describe, expect, test } from 'bun:test'
import type { GameState } from '../../../shared/types'
import { streakSound } from './chapter'
import { FEEL } from '../../../shared/feel'
import { createKillStreak, streakHz } from './killStreak'

const at = (tick: number, kills: Record<string, number>, status = 'playing') =>
  ({
    tick,
    status,
    players: Object.fromEntries(Object.entries(kills).map(([id, n]) => [id, { id, kills: n }])),
  }) as unknown as GameState

describe('kill streak', () => {
  test('counts quick kills and starts again after a gap', () => {
    const streak = createKillStreak()
    expect(streak.next(null, at(1, { me: 0 }), 'me')).toBe(0)
    expect(streak.next(at(9, { me: 0 }), at(10, { me: 1 }), 'me')).toBe(1)
    expect(streak.next(at(19, { me: 1 }), at(20, { me: 1 }), 'me')).toBe(0)
    expect(streak.next(at(29, { me: 1 }), at(30, { me: 2 }), 'me')).toBe(2)
    expect(streak.next(at(59, { me: 2 }), at(30 + FEEL.killStreakTicks, { me: 3 }), 'me')).toBe(3)
    expect(streak.next(at(90, { me: 3 }), at(61 + FEEL.killStreakTicks, { me: 4 }), 'me')).toBe(1)
  })

  test('is yours alone', () => {
    const streak = createKillStreak()
    streak.next(at(9, { me: 0, ally: 0 }), at(10, { me: 1, ally: 0 }), 'me')
    expect(streak.next(at(10, { me: 1, ally: 0 }), at(11, { me: 1, ally: 5 }), 'me')).toBe(0)
    expect(streak.next(at(11, { me: 1, ally: 5 }), at(12, { me: 2, ally: 5 }), 'me')).toBe(2)
  })

  test('climbs a scale and holds its top note', () => {
    const notes = [2, 3, 4, 5, 6, 7, 8, 9].map(streakHz)
    expect(notes).toEqual([...notes].sort((a, b) => a - b))
    expect(streakHz(40)).toBe(streakHz(9))
    expect(streakHz(9) / streakHz(2)).toBeLessThan(2 ** 1.5)
    expect(streakSound(40)).toBe('kill_streak_9')
  })
})
