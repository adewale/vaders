// Other ways a quick kill could ring, to try in the workshop. The game plays
// only the first of them. Nothing here reaches a player.
import { bell, isStreakSound, SAMPLE_RATE } from '../../../../client-core/src/audio/chapter'
import { streakHz } from '../../../../client-core/src/audio/killStreak'
import type { Playhead } from '../../adapters/playhead'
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
  along: [
    'Plays with the music',
    'Each kill lets you hear a line that keeps the music’s beat, fills the gaps in its arpeggio and harmonises with its tune. A longer streak fills more gaps. The music makes room for it, and it stops for warnings. Classic has no written tune, so there it follows the beat alone.',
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
  /** Played by the music, not for a kill. */
  tune?: boolean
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
interface Song {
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
  // The recording starts on a beat and keeps to 140 of them a minute.
  classic: { bar: 240 / 140, step: 15 / 140, chords: [[4, 7, 11, 2]], home: E_MINOR },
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

/** The note of the tune that sounds this long from now, and whether it starts just then. */
export function tuneAt({ song, seconds, rate }: Place, after = 0): { key: number; starts: boolean } | undefined {
  const { bar, tune }: Song = SONGS[song]
  if (!tune) return
  const at = (((seconds + after * rate) / bar) % tune.length) + 1e-6
  const eighth = (at % 1) * 8
  const note = tune[Math.floor(at)]?.find(([from, , held]) => eighth >= from && eighth < from + held)
  return note && { key: note[1], starts: eighth - note[0] < 0.1 }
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
    const along = kind === 'along'
    const step = place.step ?? SONGS[place.song].step
    /** How long until the first step of the beat that is at least this far off. */
    const nextStep = (wait: number, size = step) =>
      (Math.ceil((place.seconds + wait * place.rate) / size - 1e-6) * size - place.seconds) / place.rate
    if (streak <= last) [last, height] = [0, START]
    // Two kills at once can step over the ninth, so look for passing it.
    const peak = Math.floor((streak - 1) / CLIMB) > Math.floor(Math.max(0, last - 1) / CLIMB)
    const again = streak > CLIMB + 1
    last = streak
    // No one hears a wait of a few hundredths of a second, but anyone hears a note that is on the beat.
    const wait = along && nextStep(0) <= SNAP ? nextStep(0) : 0
    const chord = chordAt(place, wait + 1e-6)
    const notes: Note[] = []
    let quiet = peak ? 0.27 : 0.07

    if (peak && along) {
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
    } else if (peak) {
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
      const tune = along ? tuneAt(place, wait) : undefined
      const fits = (key: number) =>
        (chord.has(key % 12) || (home.includes(key % 12) && !rough(chord, key))) && !rubs(tune, key)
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
      notes.push({ after: wait + run.length * RUN, key, loud: along ? 0.85 : 1, seconds: 0.24, pan: 0, main: true })
      if (again && kind === 'chord') {
        const under = spread(chord, key - 14, key - 3).at(-1)
        if (under) notes.push({ after: 0, key: under, loud: 0.55, seconds: 0.24, pan: 0 })
      }
    }

    if (kind === 'roll') {
      const order = [0, 2, 1, 3, 2, 4]
      let at = Math.ceil((place.seconds + quiet * place.rate) / step) * step
      for (let i = 0; ; i++, at += step) {
        const after = (at - place.seconds) / place.rate
        if (after >= left) break
        const keys = spread(chordAt(place, after + 1e-6), 74, 90)
        const loud = 0.34 * (1 - after / left) + 0.03
        notes.push({ after, key: keys[order[i % 6] % keys.length], loud, seconds: 0.16, pan: i % 2 ? 0.5 : -0.5 })
      }
    }
    if (along) notes.push(...line(place, streak, nextStep(quiet), left, step))
    return notes
  }
}

// ─── Playing Them in the Game ────────────────────────────────────────────────

function placeOf(adapter: WebAudioAdapter): Place | undefined {
  const { ctx } = adapter as unknown as { ctx: AudioContext }
  const cel = adapter['cel']
  const { musicPlayhead: head, musicSampleSource: recorded } = adapter as unknown as {
    musicPlayhead: Playhead | null
    musicSampleSource: AudioBufferSourceNode | null
  }
  if (head && recorded?.buffer) {
    const song = adapter['musicTrack'] === 'last_stand' ? 'stand' : 'classic'
    return { song, seconds: head.within(recorded.buffer.duration), rate: head.rate }
  }
  const at = cel?.where()
  if (at) return { song: at.theme, seconds: at.seconds, rate: at.rate }
  const silent = adapter['musicInterval'] === null
  // Cel plays Classic's tune if its own can't be loaded.
  if (silent) return cel ? undefined : { ...HOME, song: 'classic' }
  const beat = 60 / (adapter.bpmForWave(adapter['musicWave']) * (1 + 0.25 * Math.min(1.5, adapter['musicRush'])))
  const seconds = (((ctx.currentTime - adapter['nextBeatTime']) % beat) + beat) % beat
  return { song: 'classic', seconds, rate: 1, step: beat / 4 }
}

const ROOMS = new WeakMap<AudioNode, BiquadFilterNode>()
/** Turn the music down where the bells are, and only there, until this long from now. */
function makeRoom(adapter: WebAudioAdapter, ctx: AudioContext, seconds: number) {
  const music = adapter['cel']?.['loop']?.level ?? adapter['musicSampleGain']
  const bus = adapter['musicGain']
  if (!music || !bus) return
  let room = ROOMS.get(music)
  if (!room) {
    room = ctx.createBiquadFilter()
    room.type = 'peaking'
    room.frequency.value = 1100
    room.Q.value = 0.6
    room.gain.value = 0
    music.disconnect()
    music.connect(room)
    room.connect(bus)
    ROOMS.set(music, room)
  }
  const { currentTime: now } = ctx
  const { gain } = room
  const was = gain.value
  gain.cancelScheduledValues(now)
  gain.setValueAtTime(was, now)
  gain.linearRampToValueAtTime(-5, now + 0.04)
  gain.setValueAtTime(-5, now + Math.max(0.05, seconds))
  gain.linearRampToValueAtTime(0, now + Math.max(0.05, seconds) + 0.4)
}

/** How long each warning needs to itself. */
const WARNINGS: Record<string, number> = { dive_warning: 0.8, beam_warning: 1.5 }

/**
 * Have the game ring the chosen bell in place of its own. `heard` gets every
 * note, even while the sound is off. Returns what the tune has played since
 * it was last asked.
 */
export function swapBells(choice: () => { bell: Bell; left: number }, heard: (notes: Note[]) => void) {
  const own = WebAudioAdapter.prototype.play
  const pick = createRinger()
  const buffers = new Map<string, AudioBuffer>()
  let waiting: { source: AudioBufferSourceNode; at: number }[] = []
  let streak = 0
  let game: WebAudioAdapter | undefined
  let hushed = 0
  let asked = 0

  WebAudioAdapter.prototype.play = function (sound, opts) {
    game = this
    const { ctx } = this as unknown as { ctx: AudioContext | null }
    const now = ctx?.currentTime ?? 0
    const hush = () => {
      for (const { source, at } of waiting) if (at > now) source.stop()
      waiting = []
    }
    if (!isStreakSound(sound)) {
      if (WARNINGS[sound] && choice().bell === 'along') {
        hushed = now + WARNINGS[sound]
        hush()
      }
      return own.call(this, sound, opts)
    }
    // The game asks for its top note from the ninth kill on. Count on from there.
    const wanted = Number(sound.slice('kill_streak_'.length))
    streak = wanted > CLIMB ? Math.max(wanted, streak + 1) : wanted
    const { bell: kind, left } = choice()
    const place = placeOf(this)
    const notes = pick(kind, streak, place, left).filter(
      ({ main, after }) => kind !== 'along' || main || !after || now + after > hushed,
    )
    heard(notes)
    if (kind === 'now') return own.call(this, sound, opts)

    if (!ctx || ctx.state !== 'running' || this['muted'] || this['silenced']) return
    hush()
    if (kind === 'along') makeRoom(this, ctx, Math.max(...notes.map((note) => note.after)))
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

  return (): Note[] => {
    const { ctx } = (game ?? {}) as { ctx?: AudioContext }
    const place = game && ctx?.state === 'running' && !game['musicMuted'] ? placeOf(game) : undefined
    if (!place || !ctx) return []
    const [since, now] = [Math.min(ctx.currentTime - asked, 0.25), ctx.currentTime]
    asked = now
    const { bar, tune }: Song = SONGS[place.song]
    const size = bar / 8
    const notes: Note[] = []
    for (let at = Math.floor(place.seconds / size); at * size > place.seconds - since * place.rate; at--) {
      const [in8, phrase] = [((at % 8) + 8) % 8, tune?.at(Math.floor(at / 8) % tune.length)]
      const note = phrase?.find(([from]) => from === in8)
      if (!note) continue
      const after = (at * size - place.seconds) / place.rate
      notes.push({ after, key: note[1], loud: 0, seconds: (note[2] * size) / place.rate, pan: 0, tune: true })
    }
    return notes
  }
}
