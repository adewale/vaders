import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { BELL_IDS, type Bell, chordAt, createRinger, type Note, type Place, SONGS, tuneAt } from './bells'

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
            expect(Math.min(...notes.map((n) => n.after))).toBeLessThanOrEqual(kind === 'along' ? 0.04 : 0)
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

  describe('the one that plays with the music', () => {
    const everywhere = songs.flatMap((song) =>
      Array.from({ length: 34 }, (_, i) => play('along', song, i * 0.73, 0.3, 1.08)).flat(),
    )

    it('knows the tune the music is made from', () => {
      const score = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../../../art/cel/music.py'), 'utf8')
      const phrases = (name: string) => {
        const [, text] = score.match(new RegExp(`^${name} = \\[\\n([\\s\\S]*?)^\\]`, 'm'))!
        return text
          .trim()
          .split('\n')
          .map((bar) => [...bar.matchAll(/\((\d+), (\d+), (\d+)\)/g)].map((note) => note.slice(1).map(Number)))
      }
      const [hunt, abduction, flagship] = ['HUNT', 'ABDUCTION', 'FLAGSHIP'].map(phrases)
      expect(SONGS.hunt.tune).toEqual([...hunt, ...abduction, ...flagship])
      expect(SONGS.abduction.tune).toEqual([...abduction, ...phrases('ABDUCTION_REPLY')])
      expect(SONGS.flagship.tune).toEqual([...flagship, ...phrases('FLAGSHIP_REPLY')])
    })

    it('keeps the beat with everything but the note that answers the kill', () => {
      for (const { place, notes } of everywhere) {
        const step = SONGS[place.song].step / 2 // The big chord moves twice as fast.
        for (const { after } of notes.filter((n) => n.after > 0)) {
          const at = (place.seconds + after * place.rate) / step
          expect(at).toBeCloseTo(Math.round(at))
        }
      }
    })

    it('never rubs against the tune', () => {
      for (const { place, notes } of everywhere) {
        for (const { key, after } of notes) {
          const tune = tuneAt(place, after)
          if (tune)
            expect([1, 11], `${place.song} ${place.seconds + after}`).not.toContain(Math.abs(tune.key - key) % 12)
        }
      }
    })

    it('goes on with the same line whichever kill you hear it from', () => {
      const at = (seconds: number, streak: number) => {
        const ring = createRinger()
        ring('along', streak - 1)
        return ring('along', streak, { song: 'hunt', seconds, rate: 1 })
          .filter((n) => !n.main)
          .map((n) => [Math.round((seconds + n.after) / 0.125), n.key])
      }
      const [early, late] = [at(4.02, 7), new Map(at(4.3, 7).map(([step, key]) => [step, key]))]
      const shared = early.filter(([step]) => late.has(step))
      expect(shared.length).toBeGreaterThan(4)
      for (const [step, key] of shared) expect(late.get(step)).toBe(key)
    })

    it('fills more of the beat as the streak grows', () => {
      const count = (streak: number) => createRinger()('along', streak, { song: 'hunt', seconds: 0, rate: 1 }).length
      expect(count(2)).toBeLessThan(count(5))
      expect(count(5)).toBeLessThan(count(8))
    })
  })
})
