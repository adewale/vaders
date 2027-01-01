// client/src/audio/sounds.ts
// Sound effect definitions and terminal bell fallback patterns

import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import type { SoundEvent } from '../../../client-core/src/audio/triggers'
import { isStreakSound, type StreakSound } from '../../../client-core/src/audio/chapter'
import { chapterAudioPath } from './chapterAudio'

// Get the directory of this file (works in both Bun and Node ESM)
const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

export type SoundName = SoundEvent | 'alien_step'

// Static samples and lazily rendered chapter effects.
export const SOUND_FILES: Record<SoundName, string> = {
  shoot: join(__dirname, '../../sounds/shoot.wav'),
  alien_killed: join(__dirname, '../../sounds/alien_killed.wav'),
  get final_hit() {
    return chapterAudioPath('final_hit')
  },
  player_died: join(__dirname, '../../sounds/player_died.wav'),
  wave_complete: join(__dirname, '../../sounds/wave_complete.wav'),
  game_over: join(__dirname, '../../sounds/game_over.wav'),
  menu_select: join(__dirname, '../../sounds/menu_select.wav'),
  menu_navigate: join(__dirname, '../../sounds/menu_navigate.wav'),
  countdown_tick: join(__dirname, '../../sounds/countdown_tick.wav'),
  game_start: join(__dirname, '../../sounds/game_start.wav'),
  ufo: join(__dirname, '../../sounds/ufo.wav'),
  get alien_step() {
    return chapterAudioPath('alien_step')
  },
  get dive_warning() {
    return chapterAudioPath('dive_warning')
  },
  get beam_warning() {
    return chapterAudioPath('beam_warning')
  },
  get armour_hit() {
    return chapterAudioPath('armour_hit')
  },
  get capture() {
    return chapterAudioPath('capture')
  },
  get rescue() {
    return chapterAudioPath('rescue')
  },
  get intercept() {
    return chapterAudioPath('intercept')
  },
}

// Terminal bell patterns (number of beeps as fallback)
export const BELL_PATTERNS: Record<SoundName, number> = {
  shoot: 1,
  alien_killed: 1,
  final_hit: 1,
  player_died: 3,
  wave_complete: 2,
  game_over: 4,
  menu_select: 1,
  menu_navigate: 1,
  countdown_tick: 1,
  game_start: 2,
  ufo: 1,
  alien_step: 0, // A beat of terminal bells would be unbearable.
  dive_warning: 2,
  beam_warning: 3,
  armour_hit: 1,
  capture: 2,
  rescue: 4,
  intercept: 1,
}

/** The kill sound already rings a bell, so a streak adds none. */
export const soundFile = (sound: SoundName | StreakSound): string =>
  isStreakSound(sound) ? chapterAudioPath(sound) : SOUND_FILES[sound]
export const bells = (sound: SoundName | StreakSound): number => (isStreakSound(sound) ? 0 : BELL_PATTERNS[sound])
