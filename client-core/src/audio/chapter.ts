import { STREAK_TOP, streakHz } from './killStreak'

// Original mono cues shared by Web Audio and the terminal's WAV player.
export const SAMPLE_RATE = 22050
export type MusicTrack = 'normal' | 'last_stand'

function synth(seconds: number) {
  const samples = new Float32Array(Math.round(seconds * SAMPLE_RATE))

  // Phase-continuous pitch slide, short attack and a tapered release to avoid clicks.
  function note(
    at: number,
    length: number,
    hz: number,
    volume: number,
    endHz = hz,
    shape: 'triangle' | 'sine' = 'triangle',
  ) {
    const start = Math.round(at * SAMPLE_RATE)
    const count = Math.min(Math.round(length * SAMPLE_RATE), samples.length - start)
    let phase = 0
    for (let i = 0; i < count; i++) {
      const t = i / count
      const wave = shape === 'sine' ? Math.sin(2 * Math.PI * phase) : 1 - 4 * Math.abs(phase - 0.5)
      const envelope = Math.min(1, i / (0.004 * SAMPLE_RATE)) * (1 - t)
      samples[start + i] += wave * volume * envelope
      phase += (hz + (endHz - hz) * t) / SAMPLE_RATE
      if (phase >= 1) phase--
    }
  }

  return { samples, note }
}

const effects = {
  dive_warning() {
    // Two short falling sirens, the second dropping well below the first.
    const { samples, note } = synth(0.36)
    note(0, 0.12, 1175, 0.44, 490)
    note(0.13, 0.23, 880, 0.5, 165)
    return samples
  },
  beam_warning() {
    // Rising charge with three bright pulses an octave above the sweep.
    const { samples, note } = synth(0.54)
    note(0, 0.54, 220, 0.36, 880, 'sine')
    for (let i = 0; i < 3; i++) note(i * 0.18, 0.18, 440 + i * 440, 0.29, 880 + i * 440, 'sine')
    return samples
  },
  armour_hit() {
    // A muted knock and brief metallic ring, shorter than a kill cue.
    const { samples, note } = synth(0.095)
    note(0, 0.045, 360, 0.33, 105)
    note(0, 0.095, 1130, 0.22, 1080, 'sine')
    note(0, 0.041, 1730, 0.12, 1690, 'sine')
    return samples
  },
  capture() {
    const { samples, note } = synth(0.46)
    note(0, 0.15, 392, 0.38)
    note(0.1, 0.15, 311, 0.38)
    note(0.2, 0.26, 247, 0.45, 82)
    return samples
  },
  intercept() {
    // Short metallic double ping so frequent interceptions leave room for shots.
    const { samples, note } = synth(0.14)
    note(0, 0.06, 1568, 0.4, 988)
    note(0.035, 0.105, 1976, 0.34, 1976, 'sine')
    return samples
  },
  rescue() {
    // A dotted trumpet call resolving to a sustained D major chord.
    const { samples, note } = synth(0.86)
    note(0, 0.16, 587, 0.45)
    note(0.15, 0.08, 740, 0.42)
    note(0.225, 0.16, 880, 0.45)
    note(0.45, 0.41, 1175, 0.36)
    note(0.45, 0.41, 880, 0.22)
    note(0.45, 0.41, 740, 0.22)
    return samples
  },
}

export type ChapterEffect = keyof typeof effects

export function isChapterEffect(sound: string): sound is ChapterEffect {
  return Object.hasOwn(effects, sound)
}

export type StreakSound = `kill_streak_${number}`

export const isStreakSound = (sound: string): sound is StreakSound => /^kill_streak_\d+$/.test(sound)

/** The ping for a streak of 2 or more quick kills. Longer streaks hold the top note. */
export function streakSound(streak: number): StreakSound {
  return `kill_streak_${Math.min(streak, STREAK_TOP + 1)}`
}

/**
 * How loud a quick kill's notes are. They come with nearly every kill, so they
 * should only just be noticed under the music. Measured against the real mix:
 * in the band around it, a kill's note is about as strong as everything else
 * there. A note stops being heard at about 5 dB less.
 */
export const STREAK_LEVEL = 0.14

/** A plucked bell over the usual kill. */
export function bell(hz: number, seconds = 0.24): Float32Array {
  const { samples, note } = synth(seconds)
  note(0, seconds, hz, 0.42, hz, 'sine')
  note(0, seconds / 2.4, hz * 2, 0.2, hz * 2, 'sine')
  note(0, 0.03, hz * 3, 0.12)
  return samples
}

/** Rendered by the terminal only. The browser synthesises its own step. */
export type RenderedSound = ChapterEffect | 'alien_step' | 'last_stand' | StreakSound

export function renderChapterAudio(sound: RenderedSound): Float32Array {
  if (sound === 'alien_step') {
    // One low thump per step of the fleet. The fleet sets the tempo.
    const { samples, note } = synth(0.09)
    note(0, 0.09, 156, 0.5, 70)
    return samples
  }
  if (isStreakSound(sound)) {
    return bell(streakHz(Number(sound.slice('kill_streak_'.length)))).map((sample) => sample * STREAK_LEVEL)
  }
  if (sound !== 'last_stand') return effects[sound]()

  // Eight bars at 160 BPM. A double heartbeat under a minor-key bass line,
  // with a higher answering phrase in the second four bars.
  const beat = 60 / 160
  const { samples, note } = synth(32 * beat)
  const roots = [82.41, 65.41, 73.42, 61.74] // Em, C, D, B
  const melody = [329.63, 392, 493.88, 587.33, 523.25, 493.88, 440, 369.99]
  for (let i = 0; i < 32; i++) {
    const at = i * beat
    const root = roots[Math.floor(i / 4) % roots.length]
    note(at, 0.14, 145, 0.4, 44, 'sine')
    note(at + 0.13, 0.09, 104, 0.22, 44, 'sine')
    note(at, beat * 0.95, root, 0.36)
    note(at + beat / 2, beat * 0.45, root * 2, 0.28)
    if (i % 2 === 0) note(at, beat * 1.5, melody[(i / 2) % 8], 0.19)
    else if (i >= 16) note(at + beat / 2, beat / 2, melody[Math.floor(i / 2) % 8] * 2, 0.14)
  }
  return samples
}
