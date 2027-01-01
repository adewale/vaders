// Every sound the game can make, by its plain name. The test beside this file
// fails if a sound event or a sound file has no row here.
import { type MusicTrack, type StreakSound, streakSound } from '../../../client-core/src/audio/chapter'
import { STREAK_TOP, streakHz } from '../../../client-core/src/audio/killStreak'
import { peakRush } from '../../../shared/chapter'
import { DEFAULT_DIFFICULTY } from '../../../shared/types'
import type { WebSoundEvent } from '../adapters/WebAudioAdapter'

export type SoundId = WebSoundEvent | StreakSound

interface Row {
  name: string
  when: string
  /** Other words people might search for. */
  words?: string
  /** The Cel style has no recording of its own and plays the Classic one. */
  shared?: boolean
  /** Only the browser can play it. */
  browserOnly?: boolean
}
export interface Single extends Row {
  id: SoundId
  notes?: undefined
}
/** One sound that the game plays at several pitches. */
export interface Scale extends Row {
  id: string
  notes: Note[]
  /** Somewhere to hear it differently. */
  more: { at: string; text: string }
}
export type Sound = Single | Scale

export interface Note {
  id: StreakSound
  /** The kill it rings for. */
  kill: string
  /** Its musical name, such as C5. */
  pitch: string
  hz: number
}

const KEYS = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B']
const pitchName = (hz: number) => {
  const key = Math.round(69 + 12 * Math.log2(hz / 440))
  return `${KEYS[key % 12]}${Math.floor(key / 12) - 1}`
}
const ordinal = (n: number) => `${n}${['th', 'st', 'nd', 'rd'][n] ?? 'th'}`

const quickKills = Array.from({ length: STREAK_TOP }, (_, i): Note => {
  const kill = i + 2
  const hz = streakHz(kill)
  return {
    id: streakSound(kill),
    kill: `${ordinal(kill)}${i === STREAK_TOP - 1 ? '+' : ''} kill`,
    pitch: pitchName(hz),
    hz,
  }
})

export const SOUNDS: { title: string; list: Sound[] }[] = [
  {
    title: 'Fighting',
    list: [
      {
        id: 'shoot',
        words: 'bullet laser fire missile',
        name: 'Player shot',
        when: 'You fire. The pitch varies a little on every shot.',
      },
      {
        id: 'alien_killed',
        words: 'enemy explosion',
        name: 'Alien destroyed',
        when: 'A shot kills an alien. The pitch varies here too.',
      },
      {
        id: 'final_hit',
        name: 'Last alien',
        words: 'final kill explosion',
        when: 'The last alien bursts. A low thump leaves the quick kill note audible above it.',
        shared: true,
      },
      {
        id: 'kill_streak',
        words: 'combo streak rising pitch bell scale notes lowest highest',
        name: 'Quick kill',
        when: 'You kill again within a second. Notes join the music, a step higher for each quick kill. In the terminal, or with the music off, each kill rings one of these notes instead.',
        shared: true,
        notes: quickKills,
        more: { at: '#feel?trick=rising-pitch', text: 'Hear them with the music in the Feel room' },
      },
      {
        id: 'player_died',
        words: 'explosion death',
        name: 'Your ship destroyed',
        when: 'An alien shot or a diving alien hits you.',
      },
      { id: 'alien_step', name: 'Alien march step', when: 'Each time the whole fleet takes a step.' },
      { id: 'ufo', words: 'ufo', name: 'Mystery saucer appears', when: 'The bonus saucer enters along the top.' },
    ],
  },
  {
    title: 'Special attacks',
    list: [
      { id: 'dive_warning', name: 'Dive warning', when: 'An alien is about to leave formation and dive.' },
      { id: 'intercept', name: 'Dive intercepted', when: 'You shoot a diver heading for a teammate.' },
      { id: 'beam_warning', name: 'Tractor beam warning', when: 'A captor switches on its beam.' },
      { id: 'capture', name: 'Ship captured', when: 'The beam takes a ship.' },
      { id: 'rescue', name: 'Ship rescued', when: 'A captured ship is freed, or a last stand is won.' },
      {
        id: 'armour_hit',
        words: 'boss',
        name: 'Flagship armour hit',
        when: 'A shot damages the flagship without breaking it.',
      },
    ],
  },
  {
    title: 'Match and menus',
    list: [
      { id: 'countdown_tick', name: 'Countdown tick', when: 'Once, as the match counts down to the first wave.' },
      { id: 'game_start', words: 'begin', name: 'Game start', when: 'Wave 1 begins.' },
      { id: 'wave_complete', name: 'Wave cleared', when: 'The fireworks start after the last hit and any rescue.' },
      { id: 'game_over', name: 'Game over', when: 'The match ends.' },
      { id: 'menu_navigate', name: 'Menu move', when: 'You move between menu items.', shared: true },
      { id: 'menu_select', name: 'Menu select', when: 'You choose a menu item.', shared: true },
      {
        id: 'game_over_victory',
        name: 'Victory (never heard in play)',
        when: 'Built for winning a match, but the game has no win yet.',
        shared: true,
        browserOnly: true,
      },
    ],
  },
]

/** Older names for a sound that already has a row. */
export const ALIASES: Partial<Record<WebSoundEvent, WebSoundEvent>> = {
  ufo_spawn: 'ufo',
  game_over_defeat: 'game_over',
}

export interface Tune {
  id: string
  name: string
  when: string
  wave: number
  track: MusicTrack
  rush?: number
  /** Said instead of a player where a style has nothing new for this row. */
  same?: Partial<Record<'cel' | 'terminal', string>>
}

const everyWave = 'Same as wave 1'

export const MUSIC: Tune[] = [
  {
    id: 'wave-1',
    name: 'Wave 1',
    when: 'Cel plays its main theme, “Hunt”. Classic starts with a bass line under the recorded track.',
    wave: 1,
    track: 'normal',
  },
  {
    id: 'wave-2',
    name: 'Wave 2',
    when: 'Classic adds a kick drum.',
    wave: 2,
    track: 'normal',
    same: { cel: everyWave, terminal: everyWave },
  },
  {
    id: 'wave-3',
    name: 'Wave 3',
    when: 'Classic adds a quick run of notes on top.',
    wave: 3,
    track: 'normal',
    same: { cel: everyWave, terminal: everyWave },
  },
  {
    id: 'wave-4',
    name: 'Wave 4 onwards',
    when: 'Classic adds hi-hats.',
    wave: 4,
    track: 'normal',
    same: { cel: everyWave, terminal: everyWave },
  },
  {
    id: 'rush',
    name: 'Few aliens left',
    when: 'From wave 4 the music speeds up as the fleet thins. This is wave 5 at its fastest.',
    wave: 5,
    track: 'normal',
    rush: peakRush(5, DEFAULT_DIFFICULTY),
    same: { terminal: everyWave },
  },
  {
    id: 'abduction',
    name: 'Wave 7, Abduction',
    when: 'Cel has its own theme for the tractor beam wave.',
    wave: 7,
    track: 'normal',
    same: { terminal: everyWave },
  },
  {
    id: 'flagship',
    name: 'Wave 8, The Flagship',
    when: 'Cel has its own theme for the boss. Classic is at its busiest.',
    wave: 8,
    track: 'normal',
    same: { terminal: everyWave },
  },
  {
    id: 'last-stand',
    name: 'Last stand',
    when: 'One pilot is left in a team game.',
    wave: 5,
    track: 'last_stand',
  },
]
