// What a quick kill plays over the music: a line that keeps its beat, fills the
// gaps in its arpeggio and harmonises with its tune.
import { streakHz } from '../../../client-core/src/audio/killStreak'

export interface Note {
  /** Seconds after the kill. */
  after: number
  /** As MIDI counts them: 60 is middle C. */
  key: number
  loud: number
  seconds: number
  pan: number
  /** The note the kill is for. The rest decorate it. */
  main?: boolean
  /** Played by the music, not for a kill. */
  tune?: boolean
  /** Rings on when the next kill comes. Other notes that haven't sounded by then never do. */
  stays?: boolean
}

/** The note of the plain scale for the nth quick kill, for when there is no music to play with. */
export const streakKey = (streak: number) => Math.round(69 + 12 * Math.log2(streakHz(streak) / 440))
export const keyHz = (key: number) => 440 * 2 ** ((key - 69) / 12)

// ─── What the Music Is Doing ─────────────────────────────────────────────────

/** Classic's recording keeps to this from its first beat to its last. */
export const CLASSIC_BEAT = 60 / 140
export const CLASSIC_LOOP = 192 * CLASSIC_BEAT

// The chords of art/cel/music.py, bar by bar.
const HUNT = [
  [57, 60, 64, 71],
  [53, 57, 60, 64],
  [53, 57, 62, 65],
  [52, 56, 59, 62],
]
const ABDUCTION = [
  [53, 57, 60, 64],
  [55, 59, 62, 69],
  [55, 59, 64, 67],
  [57, 60, 64, 67],
]
const FLAGSHIP = [
  [57, 60, 64, 71],
  [58, 62, 65, 69],
  [57, 60, 62, 65],
  [56, 59, 62, 64],
]
const HUNT_TUNE: Phrase[] = [
  [
    [0, 76, 3],
    [3, 72, 1],
    [4, 74, 1],
    [5, 76, 1],
    [6, 81, 2],
  ],
  [
    [0, 79, 1],
    [1, 76, 3],
    [5, 72, 1],
    [6, 69, 2],
  ],
  [
    [0, 74, 3],
    [3, 72, 1],
    [4, 69, 1],
    [5, 74, 1],
    [6, 77, 2],
  ],
  [
    [0, 76, 3],
    [3, 71, 2],
    [5, 68, 1],
    [6, 71, 1],
    [7, 76, 1],
  ],
]
const ABDUCTION_TUNE: Phrase[] = [
  [
    [0, 69, 2],
    [2, 72, 3],
    [5, 76, 2],
  ],
  [
    [0, 74, 3],
    [3, 71, 2],
    [6, 67, 1],
  ],
  [
    [0, 64, 2],
    [2, 67, 1],
    [3, 71, 1],
  ],
  [
    [0, 72, 1],
    [1, 71, 1],
    [2, 69, 3],
    [5, 72, 1],
    [6, 76, 2],
  ],
]
const FLAGSHIP_TUNE: Phrase[] = [
  [
    [0, 81, 2],
    [2, 76, 1],
    [3, 81, 2],
    [5, 83, 1],
    [6, 84, 2],
  ],
  [
    [0, 82, 2],
    [2, 77, 1],
    [3, 74, 2],
    [5, 77, 1],
    [6, 82, 2],
  ],
  [
    [0, 81, 2],
    [2, 77, 1],
    [3, 74, 2],
    [5, 72, 1],
    [6, 77, 2],
  ],
  [
    [0, 76, 3],
    [3, 71, 1],
    [4, 76, 1],
    [5, 80, 1],
  ],
]
const ABDUCTION_REPLY: Phrase[] = [
  [
    [0, 72, 2],
    [2, 69, 1],
    [3, 76, 3],
    [7, 72, 1],
  ],
  [
    [0, 71, 3],
    [3, 74, 1],
    [4, 79, 2],
    [6, 74, 1],
  ],
  [
    [0, 76, 2],
    [2, 71, 2],
    [4, 67, 3],
  ],
  [
    [0, 69, 1],
    [1, 72, 1],
    [2, 76, 3],
    [5, 72, 1],
    [6, 69, 2],
  ],
]
const FLAGSHIP_REPLY: Phrase[] = [
  [
    [0, 76, 2],
    [2, 81, 1],
    [3, 83, 2],
    [5, 84, 1],
    [6, 88, 2],
  ],
  [
    [0, 86, 2],
    [2, 82, 1],
    [3, 81, 2],
    [5, 77, 1],
    [6, 74, 2],
  ],
  [
    [0, 77, 3],
    [3, 76, 1],
    [4, 74, 1],
    [5, 77, 1],
    [6, 81, 2],
  ],
  [
    [0, 80, 2],
    [2, 76, 1],
    [3, 71, 2],
    [5, 76, 1],
    [6, 80, 2],
  ],
]
const HUNT_LOOP = [...HUNT_TUNE, ...ABDUCTION_TUNE, ...FLAGSHIP_TUNE]
const STAND_LINE = [64, 67, 71, 74, 72, 71, 69, 66]
// An answer an octave up joins in the second half.
const STAND_TUNE = Array.from({ length: 8 }, (_, bar): Phrase => {
  const [first, second] = [STAND_LINE[(bar * 2) % 8], STAND_LINE[(bar * 2 + 1) % 8]]
  if (bar < 4)
    return [
      [0, first, 3],
      [4, second, 3],
    ]
  return [
    [0, first, 3],
    [3, first + 12, 1],
    [4, second, 3],
    [7, second + 12, 1],
  ]
})
const A_MINOR = [9, 0, 2, 4, 7]
const E_MINOR = [4, 7, 9, 11, 2]
type Phrase = [eighth: number, key: number, eighths: number][]
export interface Song {
  /** Seconds in a bar, and between the sixteenths of the beat. */
  bar: number
  step: number
  chords: number[][]
  /** The leading voice, bar by bar: the eighth it starts on, its key and how many eighths it lasts. */
  tune?: Phrase[]
  /** The five notes that suit the whole tune. */
  home: number[]
}
export const SONGS = {
  hunt: { bar: 2, step: 0.125, chords: [...HUNT, ...ABDUCTION, ...FLAGSHIP], tune: HUNT_LOOP, home: A_MINOR },
  abduction: { bar: 2, step: 0.125, chords: ABDUCTION, tune: [...ABDUCTION_TUNE, ...ABDUCTION_REPLY], home: A_MINOR },
  flagship: { bar: 2, step: 0.125, chords: FLAGSHIP, tune: [...FLAGSHIP_TUNE, ...FLAGSHIP_REPLY], home: A_MINOR },
  stand: {
    bar: 1.5,
    step: 0.09375,
    chords: [
      [4, 7, 11],
      [0, 4, 7],
      [2, 6, 9],
      [11, 2, 6],
    ],
    tune: STAND_TUNE,
    home: E_MINOR,
  },
  // Classic has no written chords. Its bass line and its recorded track both sit on E.
  classic: { bar: 4 * CLASSIC_BEAT, step: CLASSIC_BEAT / 4, chords: [[4, 7, 11, 2]], home: E_MINOR },
} satisfies Record<string, Song>

/** Where the music has got to, and how much faster than written it is going. */
export interface Place {
  song: keyof typeof SONGS
  seconds: number
  rate: number
}
/** The chord that sounds this long from now, as notes of one octave. */
export function chordAt({ song, seconds, rate }: Place, after = 0): Set<number> {
  const { bar, chords } = SONGS[song]
  const at = Math.floor((seconds + after * rate) / bar)
  return new Set(chords[((at % chords.length) + chords.length) % chords.length].map((key) => key % 12))
}

/** The note of the tune that sounds this long from now, and whether it starts just then. */
export function tuneAt({ song, seconds, rate }: Place, after = 0): { key: number; starts: boolean } | undefined {
  const { bar, tune }: Song = SONGS[song]
  if (!tune) return
  const at = (((seconds + after * rate) / bar) % tune.length) + 1e-6
  const eighth = (at % 1) * 8
  const note = tune[Math.floor(at)]?.find(([from, , held]) => eighth >= from && eighth < from + held)
  return note && { key: note[1], starts: eighth - note[0] < 0.1 }
}

// ─── Which Notes to Play ─────────────────────────────────────────────────────

const [START, TOP] = [71, 88]
const CLIMB = 8 // Kills from one big chord to the next.
/** Notes this close sound rough together. */
const rough = (chord: Set<number>, key: number) => chord.has((key + 1) % 12) || chord.has((key + 11) % 12)

/** Notes of the chord within a range, from the top down, spaced so that they ring well together. */
function spread(chord: Set<number>, low: number, high: number): number[] {
  const keys: number[] = []
  for (let key = high; key >= low; key--) {
    if (chord.has(key % 12) && (!keys.length || keys[0] - key >= 3)) keys.unshift(key)
  }
  return keys
}

/** Seconds. No one hears a wait this short, but anyone hears a note that is on the beat. */
const SNAP = 0.04
/** Next to the note the tune is on, or an octave from next to it. */
const rubs = (tune: { key: number } | undefined, key: number) =>
  !!tune && [1, 11].includes(Math.abs(tune.key - key) % 12)

/**
 * A line that is always there and that a kill makes audible: what it plays
 * depends on the place in the bar, so one kill takes it up where the last
 * left it. The music's own arpeggio rests on the second sixteenth of each
 * beat. The line starts there and spreads as the streak grows.
 */
function line(place: Place, streak: number, from: number, left: number, step: number): Note[] {
  const plays = streak < 4 ? [1, 2] : streak < 7 ? [1, 2, 3] : [0, 1, 2, 3]
  const notes: Note[] = []
  for (let after = from; after < left; after += step / place.rate) {
    const at = Math.round((place.seconds + after * place.rate) / step)
    if (!plays.includes(at % 4)) continue
    const tune = tuneAt(place, after)
    const keys = spread(chordAt(place, after + 1e-6), 74, 91).filter((key) => !rubs(tune, key) && key !== tune?.key)
    if (!keys.length) continue
    // With a new note of the tune, the nearest one above it. Otherwise up through the chord to the beat.
    const above = tune?.starts ? keys.find((key) => key - tune.key >= 3) : undefined
    const key = above ?? keys[(((at + 3) % 4) + (Math.floor(at / 4) % 2)) % keys.length]
    const loud = (0.42 * (1 - after / left) + 0.05) * (tune?.starts ? 0.8 : 1)
    notes.push({ after, key, loud, seconds: 0.17, pan: at % 4 > 1 ? -0.45 : 0.45 })
  }
  return notes
}

/** Decides what each quick kill plays. It remembers how far the climb has got. */
export function createKillLine() {
  let last = 0
  let height = START

  /** `left` is how many seconds the player has for the next kill. */
  return (streak: number, place: Place, left: number): Note[] => {
    const { step, home } = SONGS[place.song]
    /** How long until the first step of the beat that is at least this far off. */
    const nextStep = (wait: number, size = step) =>
      (Math.ceil((place.seconds + wait * place.rate) / size - 1e-6) * size - place.seconds) / place.rate
    const goesOn = last > 0 && streak > last
    if (!goesOn) [last, height] = [0, START]
    // Two kills at once can step over the ninth, so look for passing it.
    const peak = Math.floor((streak - 1) / CLIMB) > Math.floor(Math.max(0, last - 1) / CLIMB)
    last = streak
    const wait = nextStep(0) <= SNAP ? nextStep(0) : 0
    const chord = chordAt(place, wait + 1e-6)
    const notes: Note[] = []
    let quiet = 0.07

    if (peak) {
      height = START
      // One note at once, then a chord that arrives with the beat.
      const land = nextStep(0.2, step * 2)
      quiet = land + (step * 0.9) / place.rate
      const low = spread(chord, 67, 76).find((key) => !rubs(tuneAt(place, wait), key))
      if (low) notes.push({ after: wait, key: low, loud: 0.7, seconds: 0.3, pan: 0 })
      const [at, before] = [tuneAt(place, land), chordAt(place, wait + 0.02)]
      const fits = [...chordAt(place, land)].filter((key) => before.has(key) || !rough(before, key))
      const keys = spread(new Set(fits.filter((key) => !rubs(at, key))), 67, 91).slice(-5)
      for (const [i, key] of keys.entries()) {
        const main = i === keys.length - 1
        const after = land - ((keys.length - 1 - i) * step) / 2 / place.rate
        if (after < wait + 0.03 || rubs(tuneAt(place, after), key)) continue
        notes.push({ after, key, loud: main ? 0.66 : 0.46, seconds: 0.8, pan: (i - 2) * 0.18, main, stays: true })
      }
    } else {
      const tune = tuneAt(place, wait)
      const fits = (key: number) =>
        (chord.has(key % 12) || (home.includes(key % 12) && !rough(chord, key))) && !rubs(tune, key)
      for (let steps = goesOn ? 1 : ((streak - 2) % CLIMB) + 1; steps > 0; steps--) {
        let key = height + 1
        while (!fits(key)) key++
        if (key <= TOP) height = key
      }
      notes.push({ after: wait, key: height, loud: 0.85, seconds: 0.24, pan: 0, main: true })
    }
    return [...notes, ...line(place, streak, nextStep(quiet), left, step)]
  }
}
