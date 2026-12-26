// Other ways a quick kill could ring, to try in the workshop. The game plays
// only the first of them. Nothing here reaches a player.
import { bell, isStreakSound, SAMPLE_RATE } from '../../../../client-core/src/audio/chapter'
import { streakHz } from '../../../../client-core/src/audio/killStreak'
import { WebAudioAdapter } from '../../adapters/WebAudioAdapter'

export const BELLS = {
  now: ['As in the game', 'Eight notes, always the same. From the ninth kill the top one repeats.'],
  chord: [
    'Big chord at nine',
    'Climbs through notes that fit the music. The ninth kill rolls a whole chord, then the climb starts again with a second, lower bell.',
  ],
  run: [
    'A run on every kill',
    'Each kill plays a short arpeggio that lands on its note, and the run grows with the streak. The ninth kill rolls a whole chord.',
  ],
  roll: [
    'Rolls between kills',
    'A quiet arpeggio follows each kill and fades over the second you have left. The ninth kill rolls a whole chord.',
  ],
} as const satisfies Record<string, [name: string, note: string]>
export type Bell = keyof typeof BELLS
export const BELL_IDS = Object.keys(BELLS) as Bell[]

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
  /** Rings on when the next kill comes. Other notes that haven't sounded by then never do. */
  stays?: boolean
}

// ─── What the Music Is Doing ─────────────────────────────────────────────────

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
const A_MINOR = [9, 0, 2, 4, 7]
const E_MINOR = [4, 7, 9, 11, 2]
interface Song {
  /** Seconds in a bar, and between the sixteenths of the beat. */
  bar: number
  step: number
  chords: number[][]
  /** The five notes that suit the whole tune. */
  home: number[]
}
export const SONGS = {
  hunt: { bar: 2, step: 0.125, chords: [...HUNT, ...ABDUCTION, ...FLAGSHIP], home: A_MINOR },
  abduction: { bar: 2, step: 0.125, chords: ABDUCTION, home: A_MINOR },
  flagship: { bar: 2, step: 0.125, chords: FLAGSHIP, home: A_MINOR },
  stand: {
    bar: 1.5,
    step: 0.09375,
    chords: [
      [4, 7, 11],
      [0, 4, 7],
      [2, 6, 9],
      [11, 2, 6],
    ],
    home: E_MINOR,
  },
  // Classic has no written chords. Its bass line and its recorded track both sit on E.
  classic: { bar: 1, step: 0.125, chords: [[4, 7, 11, 2]], home: E_MINOR },
} satisfies Record<string, Song>

/** Where the music has got to, and how much faster than written it is going. */
export interface Place {
  song: keyof typeof SONGS
  seconds: number
  rate: number
  /** Seconds between sixteenths, where the tempo isn't the written one. */
  step?: number
}
const HOME: Place = { song: 'hunt', seconds: 0, rate: 1 }

/** The chord that sounds this long from now, as notes of one octave. */
export function chordAt({ song, seconds, rate }: Place, after = 0): Set<number> {
  const { bar, chords } = SONGS[song]
  const at = Math.floor((seconds + after * rate) / bar)
  return new Set(chords[((at % chords.length) + chords.length) % chords.length].map((key) => key % 12))
}

// ─── Which Notes to Ring ─────────────────────────────────────────────────────

const [START, TOP] = [71, 88]
const RUN = 0.05 // Seconds between the notes of a run.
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

/** Decides what each quick kill rings. It remembers how far the climb has got. */
export function createRinger() {
  let last = 0
  let height = START

  /** `left` is how many seconds the player has for the next kill. */
  return (kind: Bell, streak: number, place: Place = HOME, left = 1): Note[] => {
    if (kind === 'now') {
      const key = Math.round(69 + 12 * Math.log2(streakHz(streak) / 440))
      return [{ after: 0, key, loud: 1, seconds: 0.24, pan: 0, main: true }]
    }
    if (streak <= last) [last, height] = [0, START]
    // Two kills at once can step over the ninth, so look for passing it.
    const peak = Math.floor((streak - 1) / CLIMB) > Math.floor(Math.max(0, last - 1) / CLIMB)
    const again = streak > CLIMB + 1
    last = streak
    const chord = chordAt(place)
    const notes: Note[] = []

    if (peak) {
      height = START
      // It rings into whatever comes next, so close to a change it takes the notes that suit both.
      const next = chordAt(place, 0.2)
      const both = (key: number) => chord.has(key % 12) || !rough(chord, key)
      const keys = spread(new Set([...next].filter(both)), 67, 91).slice(-5)
      for (const [i, key] of keys.entries()) {
        const main = i === keys.length - 1
        notes.push({
          after: i * 0.045,
          key,
          loud: main ? 0.66 : 0.46,
          seconds: 0.8,
          pan: (i - 2) * 0.18,
          main,
          stays: true,
        })
      }
    } else {
      const { home } = SONGS[place.song]
      const fits = (key: number) => chord.has(key % 12) || (home.includes(key % 12) && !rough(chord, key))
      let key = height + 1
      while (!fits(key)) key++
      if (key > TOP) key = height
      height = key
      // A run across a change of chord would belong to neither.
      const steady = [...chordAt(place, 0.16)].every((note) => chord.has(note))
      const length = kind === 'run' && steady ? Math.min(3, Math.floor(streak / 2) - (streak < 4 ? 1 : 0)) : 0
      const run = length ? spread(chord, key - 16, key - 2).slice(-length) : []
      // The run starts with the kill, so that nothing waits.
      for (const [i, step] of run.entries()) {
        notes.push({ after: i * RUN, key: step, loud: 0.36, seconds: 0.13, pan: 0 })
      }
      notes.push({ after: run.length * RUN, key, loud: 1, seconds: 0.24, pan: 0, main: true })
      if (again && kind === 'chord') {
        const under = spread(chord, key - 14, key - 3).at(-1)
        if (under) notes.push({ after: 0, key: under, loud: 0.55, seconds: 0.24, pan: 0 })
      }
    }

    if (kind === 'roll') {
      const step = place.step ?? SONGS[place.song].step
      const order = [0, 2, 1, 3, 2, 4]
      const wait = peak ? 0.27 : 0.07
      let at = Math.ceil((place.seconds + wait * place.rate) / step) * step
      for (let i = 0; ; i++, at += step) {
        const after = (at - place.seconds) / place.rate
        if (after >= left) break
        const keys = spread(chordAt(place, after + 1e-6), 74, 90)
        const loud = 0.34 * (1 - after / left) + 0.03
        notes.push({ after, key: keys[order[i % 6] % keys.length], loud, seconds: 0.16, pan: i % 2 ? 0.5 : -0.5 })
      }
    }
    return notes
  }
}

// ─── Playing Them in the Game ────────────────────────────────────────────────

function placeOf(adapter: WebAudioAdapter): Place | undefined {
  const { ctx } = adapter as unknown as { ctx: AudioContext }
  const cel = adapter['cel']
  const at = cel?.where()
  if (at) return { song: at.theme, seconds: at.seconds, rate: at.rate }
  const silent = adapter['musicInterval'] === null
  // Cel plays Classic's tune if its own can't be loaded.
  if (silent) return cel ? undefined : { ...HOME, song: 'classic' }
  const beat = 60 / (adapter.bpmForWave(adapter['musicWave']) * (1 + 0.25 * Math.min(1.5, adapter['musicRush'])))
  const seconds = (((ctx.currentTime - adapter['nextBeatTime']) % beat) + beat) % beat
  return { song: 'classic', seconds, rate: 1, step: beat / 4 }
}

/**
 * Have the game ring the chosen bell in place of its own. `heard` gets every
 * note, even while the sound is off.
 */
export function swapBells(choice: () => { bell: Bell; left: number }, heard: (notes: Note[]) => void) {
  const own = WebAudioAdapter.prototype.play
  const pick = createRinger()
  const buffers = new Map<string, AudioBuffer>()
  let waiting: { source: AudioBufferSourceNode; at: number }[] = []
  let streak = 0

  WebAudioAdapter.prototype.play = function (sound, opts) {
    if (!isStreakSound(sound)) return own.call(this, sound, opts)
    // The game asks for its top note from the ninth kill on. Count on from there.
    const asked = Number(sound.slice('kill_streak_'.length))
    streak = asked > CLIMB ? Math.max(asked, streak + 1) : asked
    const { bell: kind, left } = choice()
    const place = placeOf(this)
    const notes = pick(kind, streak, place, left)
    heard(notes)
    if (kind === 'now') return own.call(this, sound, opts)

    const { ctx } = this as unknown as { ctx: AudioContext | null }
    if (!ctx || ctx.state !== 'running' || this['muted'] || this['silenced']) return
    const now = ctx.currentTime
    for (const { source, at } of waiting) if (at > now) source.stop()
    waiting = []
    for (const { after, key, loud, seconds, pan, stays } of notes) {
      const name = `${key} ${seconds}`
      let buffer = buffers.get(name)
      if (!buffer) {
        const samples = bell(440 * 2 ** ((key - 69) / 12), seconds)
        buffer = ctx.createBuffer(1, samples.length, SAMPLE_RATE)
        buffer.getChannelData(0).set(samples)
        buffers.set(name, buffer)
      }
      const source = ctx.createBufferSource()
      source.buffer = buffer
      // The music rises in pitch as it speeds up. The bell goes with it.
      source.playbackRate.value = place?.rate ?? 1
      const gain = ctx.createGain()
      gain.gain.value = 0.7 * loud
      source.connect(gain)
      this['connectWithPan'](gain, Math.max(-1, Math.min(1, (opts?.panX ?? 0) + pan)))
      source.start(now + after)
      if (!stays) waiting.push({ source, at: now + after })
    }
  }
}
