import { describe, expect, it } from 'vitest'
import { BELL_IDS, type Bell, chordAt, createRinger, type Note, type Place, SONGS } from './bells'

const NEW = BELL_IDS.filter((id) => id !== 'now')
const songs = Object.keys(SONGS) as Place['song'][]
/** Every note of a long streak, with the moment each kill came. */
function play(kind: Bell, song: Place['song'], from: number, gap: number, rate = 1, kills = 20) {
  const ring = createRinger()
  return Array.from({ length: kills - 1 }, (_, i) => {
    const place = { song, seconds: from + i * gap * rate, rate }
    return { streak: i + 2, place, notes: ring(kind, i + 2, place) }
  })
}
const main = (notes: Note[]) => notes.find((n) => n.main)!
const rough = (chord: Set<number>, key: number) =>
  !chord.has(key % 12) && (chord.has((key + 1) % 12) || chord.has((key + 11) % 12))

describe('bells to try', () => {
  it('sounds at once and never clashes with the chord, wherever the music is', () => {
    for (const kind of NEW) {
      for (const song of songs) {
        for (let from = 0; from < 24; from += 0.73) {
          for (const { place, notes } of play(kind, song, from, 0.3, 1.08)) {
            expect(Math.min(...notes.map((n) => n.after))).toBe(0)
            for (const { key, after } of notes) {
              expect(rough(chordAt(place, after), key), `${kind} ${song} ${place.seconds} key ${key}`).toBe(false)
              expect(key).toBeGreaterThan(54)
              expect(key).toBeLessThan(92)
            }
          }
        }
      }
    }
  })

  it('climbs to the ninth kill, rolls a chord there, and starts again', () => {
    for (const kind of NEW) {
      const rung = play(kind, 'classic', 0, 0.3)
      const heights = rung.map(({ notes }) => main(notes).key)
      const climb = heights.slice(0, 7)
      expect(climb).toEqual([...new Set(climb)].sort((a, b) => a - b))
      const big = rung.filter(({ notes }) => notes.filter((n) => n.stays).length >= 4).map(({ streak }) => streak)
      expect(big).toEqual([9, 17])
      expect(heights[8]).toBe(heights[0])
    }
  })

  it('rolls the chord even when two kills at once step over the ninth', () => {
    const ring = createRinger()
    for (const n of [2, 3, 5, 6, 8]) ring('chord', n)
    expect(ring('chord', 10).some((n) => n.stays)).toBe(true)
    expect(ring('chord', 11).some((n) => n.stays)).toBe(false)
    // A new streak starts from the bottom.
    expect(main(ring('chord', 2)).key).toBe(main(createRinger()('chord', 2)).key)
  })

  it('makes a run longer as the streak grows', () => {
    const lengths = play('run', 'classic', 0, 0.3, 1, 8).map(({ notes }) => notes.length)
    expect(lengths).toEqual([1, 1, 3, 3, 4, 4, 4])
  })

  it('rolls on the beat until the time is up', () => {
    const [{ notes }] = play('roll', 'hunt', 0.31, 0.3, 1.08)
    const quiet = notes.slice(1)
    expect(quiet.length).toBeGreaterThan(5)
    for (const { after, loud } of quiet) {
      expect(after).toBeLessThan(1)
      expect(loud).toBeLessThan(0.4)
      const sixteenths = (0.31 + after * 1.08) / 0.125
      expect(sixteenths).toBeCloseTo(Math.round(sixteenths))
    }
    expect(quiet.at(-1)!.loud).toBeLessThan(quiet[0].loud)
  })
})
