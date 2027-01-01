// client/src/audio/sounds.test.ts
// Unit tests for sound definitions - ensures all sounds have consistent configuration

import { afterAll, describe, test, expect } from 'bun:test'
import { readFileSync } from 'fs'
import { SAMPLE_RATE, renderChapterAudio } from '../../../client-core/src/audio/chapter'
import { chapterAudioPath, clearChapterAudio } from './chapterAudio'
import { SOUND_FILES, BELL_PATTERNS, type SoundName } from './sounds'

afterAll(clearChapterAudio)

const ALL_SOUNDS = Object.keys(BELL_PATTERNS) as SoundName[]

test('chapter cues and the last stand loop render once as playable mono PCM', () => {
  for (const sound of [
    'dive_warning',
    'beam_warning',
    'capture',
    'intercept',
    'rescue',
    'armour_hit',
    'final_hit',
    'alien_step',
    'last_stand',
  ] as const) {
    const path = sound === 'last_stand' ? chapterAudioPath(sound) : SOUND_FILES[sound]
    expect(chapterAudioPath(sound)).toBe(path)
    const wav = readFileSync(path)
    const samples = renderChapterAudio(sound)
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF')
    expect(wav.toString('ascii', 8, 16)).toBe('WAVEfmt ')
    expect(wav.readUInt16LE(22)).toBe(1)
    expect(wav.readUInt32LE(24)).toBe(SAMPLE_RATE)
    expect(wav.readUInt16LE(34)).toBe(16)
    expect(wav.readUInt32LE(40)).toBe(samples.length * 2)
    expect(wav.length).toBe(44 + samples.length * 2)
    expect(wav.subarray(44).some((v) => v !== 0)).toBe(true)
    const peak = samples.reduce((max, v) => Math.max(max, Math.abs(v)), 0)
    expect(peak).toBeLessThan(1)
    expect(Math.abs(samples.at(-1)!)).toBeLessThan(0.001)
  }
})

describe('Sound Definitions', () => {
  describe('SOUND_FILES', () => {
    test('every sound name has a file path defined', () => {
      for (const sound of ALL_SOUNDS) {
        expect(SOUND_FILES[sound]).toBeDefined()
        expect(typeof SOUND_FILES[sound]).toBe('string')
      }
    })

    test('all file paths are absolute (start with /)', () => {
      for (const sound of ALL_SOUNDS) {
        expect(SOUND_FILES[sound].startsWith('/')).toBe(true)
      }
    })

    test('all file paths have audio extension (.wav or .mp3)', () => {
      for (const sound of ALL_SOUNDS) {
        const path = SOUND_FILES[sound]
        const hasAudioExtension = path.endsWith('.wav') || path.endsWith('.mp3')
        expect(hasAudioExtension).toBe(true)
      }
    })
  })

  describe('BELL_PATTERNS', () => {
    test('every sound name has a bell pattern defined', () => {
      for (const sound of ALL_SOUNDS) {
        expect(BELL_PATTERNS[sound]).toBeDefined()
        expect(typeof BELL_PATTERNS[sound]).toBe('number')
      }
    })

    test('every sound but the marching beat rings at least one bell', () => {
      expect(BELL_PATTERNS.alien_step).toBe(0)
      for (const sound of ALL_SOUNDS) {
        if (sound !== 'alien_step') expect(BELL_PATTERNS[sound]).toBeGreaterThan(0)
        expect(Number.isInteger(BELL_PATTERNS[sound])).toBe(true)
      }
    })

    test('important sounds have more bell repetitions', () => {
      // player_died and game_over should have more bells to be more noticeable
      expect(BELL_PATTERNS.player_died).toBeGreaterThan(BELL_PATTERNS.shoot)
      expect(BELL_PATTERNS.game_over).toBeGreaterThan(BELL_PATTERNS.shoot)
    })
  })

  describe('Consistency', () => {
    test('SOUND_FILES and BELL_PATTERNS have the same keys', () => {
      const soundFileKeys = Object.keys(SOUND_FILES).sort()
      const bellPatternKeys = Object.keys(BELL_PATTERNS).sort()
      expect(soundFileKeys).toEqual(bellPatternKeys)
    })
  })
})
