import type { AudioAdapter } from '../../../client-core/src/adapters'
import {
  bell,
  type ChapterEffect,
  type MusicTrack,
  SAMPLE_RATE,
  isChapterEffect,
  isStreakSound,
  type RenderedSound,
  renderChapterAudio,
  STREAK_LEVEL,
} from '../../../client-core/src/audio/chapter'
import { FEEL } from '../../../shared/feel'
import { DEFAULT_CONFIG } from '../../../shared/types'
import { CelAudio, celTheme } from './celAudio'
import { CLASSIC_BEAT, CLASSIC_LOOP, createKillLine, keyHz, type Note, type Place, streakKey } from './killLine'
import { Playhead } from './playhead'

/**
 * Extended sound event set covering both legacy adapter events and the newer
 * trigger events emitted by client-core/src/audio/triggers.ts. Accepting both
 * keeps the adapter compatible with whatever name flows in without having to
 * touch client-core/.
 */
export type WebSoundEvent =
  | ChapterEffect
  | 'alien_step'
  // legacy names (adapters.ts)
  | 'shoot'
  | 'alien_killed'
  | 'player_died'
  | 'wave_complete'
  | 'game_over_victory'
  | 'game_over_defeat'
  | 'ufo_spawn'
  | 'countdown_tick'
  // trigger names (triggers.ts)
  | 'game_over'
  | 'game_start'
  | 'ufo'
  | 'menu_navigate'
  | 'menu_select'

export interface PlayOptions {
  /** Stereo pan in [-1, 1]. 0 = centred. Defaults to 0. */
  panX?: number
}

/** Sample filenames keyed by sound event. */
export const SAMPLE_FILES: Record<string, string> = {
  shoot: 'shoot.wav',
  alien_killed: 'alien_killed.wav',
  player_died: 'player_died.wav',
  wave_complete: 'wave_complete.wav',
  game_over: 'game_over.wav',
  game_over_victory: 'game_over.wav',
  game_over_defeat: 'game_over.wav',
  game_start: 'game_start.wav',
  ufo: 'ufo.wav',
  ufo_spawn: 'ufo.wav',
  countdown_tick: 'countdown_tick.wav',
  menu_navigate: 'menu_navigate.wav',
  menu_select: 'menu_select.wav',
}

export const MUSIC_FILE = 'background-music.mp3'

// How loud the oscillator layer is when a sample is also playing.
const OSC_LAYER_VOLUME = 0.25
// Sample playback gain.
const SAMPLE_VOLUME = 0.7
// Background music sample volume.
const MUSIC_SAMPLE_VOLUME = 0.3
const MUSIC_BUS_GAIN = 0.5

/**
 * Randomized variation: frequently repeated sounds get a small random pitch
 * offset per play so rapid fire and chain kills don't sound like a machine
 * gun of identical clips. ±4% is about ±0.7 semitones: audible as life, not
 * as a different sound. Infrequent, meaningful cues stay fixed.
 */
export const PITCH_VARIATION: Readonly<Record<string, number>> = {
  shoot: 0.04,
  alien_killed: 0.04,
}

/**
 * Attack ramp for synthesized notes. Starting an oscillator at full gain
 * clicks (a discontinuity at t=0); a few milliseconds of linear ramp removes
 * the click without softening the transient.
 */
export const BEEP_ATTACK_S = 0.004

/** Pitch multiplier in [1 - variation, 1 + variation] from a [0, 1) random source. */
export function pitchFactor(variation: number, rng: () => number): number {
  if (variation <= 0) return 1
  return 1 + (rng() * 2 - 1) * variation
}

/**
 * Web Audio API adapter combining oscillator synthesis, sample playback,
 * reverb, stereo panning, and a layered music scheduler.
 */
export class WebAudioAdapter implements AudioAdapter {
  private ctx: AudioContext | null = null
  private muted = false
  private musicMuted = false
  private masterGain: GainNode | null = null
  private effectsGain: GainNode | null = null
  private dryGain: GainNode | null = null
  private wetGain: GainNode | null = null
  private convolver: ConvolverNode | null = null

  // Sample cache
  private samples: Map<string, AudioBuffer> = new Map()
  private effectsLoad: Promise<void> | null = null
  private classicMusicLoad: Promise<void> | null = null

  // Music scheduler state
  /** How far Classic's music is past its first beat, in seconds as recorded. The recording and the synth both follow it. */
  private musicPlayhead: Playhead | null = null
  private musicInterval: ReturnType<typeof setInterval> | null = null
  private musicTrack: MusicTrack = 'normal'
  private musicWave = 1
  private musicRush = 0
  private beatIndex = 0
  private musicGain: GainNode | null = null
  private musicSampleSource: AudioBufferSourceNode | null = null
  private musicSampleGain: GainNode | null = null
  private cel: CelAudio | null = null

  private readonly killLine = createKillLine()
  /** Notes of the last quick kill that haven't sounded yet. */
  private waiting: { source: AudioBufferSourceNode; at: number }[] = []

  /**
   * @param rng - random source for pitch variation. Presentation-only, so it
   *   is not the game's seeded PRNG; injectable for deterministic tests.
   */
  constructor(
    ctx?: AudioContext,
    private readonly rng: () => number = Math.random,
  ) {
    this.ctx = ctx ?? null
    if (this.ctx) {
      this.initGraph()
    }
  }

  private initGraph(): void {
    if (!this.ctx) return
    this.masterGain = this.ctx.createGain()
    this.masterGain.gain.value = 0.3
    this.effectsGain = this.ctx.createGain()
    this.effectsGain.connect(this.masterGain)

    // If the runtime (or test mock) doesn't expose createConvolver, degrade
    // to a direct master→destination graph without reverb.
    if (typeof this.ctx.createConvolver !== 'function') {
      this.masterGain.connect(this.ctx.destination)
      return
    }

    // master ──┬── dry ──▶ destination
    //          └── wet ──▶ convolver ──▶ destination
    this.dryGain = this.ctx.createGain()
    this.dryGain.gain.value = 0.7

    this.wetGain = this.ctx.createGain()
    this.wetGain.gain.value = 0.3

    this.convolver = this.ctx.createConvolver()
    this.convolver.buffer = this.buildImpulseResponse(1.5)

    this.masterGain.connect(this.dryGain)
    this.masterGain.connect(this.wetGain)
    this.dryGain.connect(this.ctx.destination)
    this.wetGain.connect(this.convolver)
    this.convolver.connect(this.ctx.destination)
  }

  /** Build a synthesized impulse response: exponentially decaying white noise. */
  private buildImpulseResponse(seconds: number): AudioBuffer {
    const sampleRate = this.ctx!.sampleRate
    const length = Math.floor(sampleRate * seconds)
    const buf = this.ctx!.createBuffer(2, length, sampleRate)
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch)
      for (let i = 0; i < length; i++) {
        // Exponential decay * white noise
        const decay = (1 - i / length) ** 2.5
        data[i] = (Math.random() * 2 - 1) * decay
      }
    }
    return buf
  }

  /** Switch the current game in place, preserving the wave, last stand and both mutes. */
  setCelMode(enabled: boolean): void {
    if (!this.ctx || enabled === !!this.cel) return
    const playing = !!this.musicGain
    if (playing) this.stopMusic()
    this.cel = enabled ? new CelAudio(this.ctx) : null
    if (enabled) {
      this.ctx.addEventListener?.('statechange', this.syncPlayback)
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.syncPlayback)
    } else {
      this.ctx.removeEventListener?.('statechange', this.syncPlayback)
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.syncPlayback)
    }
    this.syncPlayback()
    if (playing) this.startMusic(this.musicWave, this.musicTrack)
  }

  /** The match has stopped. Keep the place in the tune, but play nothing. */
  setPaused(paused: boolean): void {
    if (this.held === paused) return
    this.held = paused
    this.syncPlayback()
  }

  private get silenced(): boolean {
    return this.held || this.celPaused
  }

  private get celPaused(): boolean {
    return !!this.cel && (this.ctx?.state === 'suspended' || (typeof document !== 'undefined' && document.hidden))
  }

  // Visibility and autoplay restrictions silence both buses temporarily,
  // without changing either user preference or resuming outside a gesture.
  private held = false

  private readonly syncPlayback = (): void => {
    const paused = this.silenced
    if (this.effectsGain) this.effectsGain.gain.value = this.muted || paused ? 0 : 1
    if (this.musicGain) this.musicGain.gain.value = this.musicMuted || paused ? 0 : MUSIC_BUS_GAIN
    if (this.musicInterval !== null) void this.loadClassicMusic()
    if (!this.cel || paused) return
    if (!this.muted) void this.cel.preload('effects')
    if (this.musicGain && !this.musicMuted) {
      const theme = celTheme(this.musicWave, this.musicTrack)
      this.cel.setRate(this.loopRate)
      void this.cel.startMusic(theme, this.musicGain, () => this.startClassicMusic())
    }
  }

  play(sound: WebSoundEvent | string, opts?: PlayOptions): void {
    if (!this.ctx || !this.masterGain || this.silenced) return
    // The clear cue precedes startMusic by the wave wipe. Use that time
    // to decode the incoming theme, even when only effects are muted.
    if (this.cel && sound === 'wave_complete' && this.musicGain && !this.musicMuted) {
      void this.cel.preload(celTheme(this.musicWave + 1, 'normal'))
    }
    if (this.muted) return

    const panX = opts?.panX ?? 0
    if (isStreakSound(sound)) {
      this.playQuickKill(Number(sound.slice('kill_streak_'.length)), panX)
      return
    }
    // Nothing may cover a warning.
    if (sound === 'dive_warning' || sound === 'beam_warning') this.dropWaiting()
    // One pitch per play, shared by the sample and synth layers so they stay in tune.
    const pitch = pitchFactor(PITCH_VARIATION[sound] ?? 0, this.rng)
    this.cel?.duck(sound)
    const cue = this.cel?.cue(sound)
    if (cue) {
      this.playBuffer(cue.buffer, panX, pitch, cue)
      return
    }
    const samplePlayed = this.playSample(sound, panX, pitch)
    // Layer oscillator synth. If a sample was played, reduce its volume so
    // it complements rather than doubles.
    const volScale = samplePlayed ? OSC_LAYER_VOLUME / 0.3 : 1

    switch (sound) {
      case 'alien_step':
        // A short, quiet thump under the shots. Tied to movement, never a timer.
        this.beep(156, 0.065, 'triangle', 0.1, 87, panX)
        break
      case 'shoot':
        this.beep(880 * pitch, 0.08, 'square', 0.3 * volScale, 660 * pitch, panX)
        break
      case 'alien_killed':
        this.beep(220 * pitch, 0.15, 'sawtooth', 0.4 * volScale, 80 * pitch, panX)
        this.noise(0.08, 0.2 * volScale, panX)
        break
      case 'player_died':
        this.beep(440, 0.6, 'sawtooth', 0.5 * volScale, 50, panX)
        this.noise(0.4, 0.3 * volScale, panX)
        break
      case 'wave_complete':
        this.arpeggio([523, 659, 784, 1046], 0.1, 'triangle', 0.3 * volScale, panX)
        break
      case 'game_over':
      case 'game_over_defeat':
        this.arpeggio([440, 330, 247, 165], 0.2, 'sawtooth', 0.4 * volScale, panX)
        break
      case 'game_over_victory':
        this.arpeggio([523, 659, 784, 1046, 1319], 0.15, 'triangle', 0.4 * volScale, panX)
        break
      case 'ufo':
      case 'ufo_spawn':
        this.beep(1200, 0.4, 'sine', 0.2 * volScale, 800, panX)
        break
      case 'game_start':
        this.arpeggio([440, 554, 659, 880], 0.08, 'triangle', 0.3 * volScale, panX)
        break
      case 'countdown_tick':
        this.beep(880, 0.1, 'sine', 0.3 * volScale, undefined, panX)
        break
      case 'menu_navigate':
        this.beep(660, 0.05, 'sine', 0.2 * volScale, undefined, panX)
        break
      case 'menu_select':
        this.beep(880, 0.08, 'square', 0.25 * volScale, 1320, panX)
        break
    }
  }

  // ─── Quick kills ──────────────────────────────────────────────────────────

  private playQuickKill(streak: number, panX: number): void {
    const place = this.place()
    if (place) {
      const left = (FEEL.killStreakTicks * DEFAULT_CONFIG.tickIntervalMs) / 1000
      this.playNotes(this.killLine(streak, place, left), panX, place.rate)
    } else {
      this.playNotes([{ after: 0, key: streakKey(streak), loud: 1, seconds: 0.24, pan: 0, main: true }], panX)
    }
  }

  /** Classic's music is mixed lower than Cel's, so the same notes would stand out more. */
  get quickKillLevel(): number {
    return this.cel ? STREAK_LEVEL : STREAK_LEVEL / 2
  }

  /** The audio clock, in seconds. */
  get now(): number {
    return this.ctx?.currentTime ?? 0
  }

  /** What the music is playing, if anyone can hear it. */
  place(): Place | undefined {
    if (this.musicMuted || !this.musicGain) return
    const at = this.cel?.where()
    if (at) return { song: at.theme, seconds: at.seconds, rate: at.rate }
    const head = this.musicPlayhead
    if (!head) return
    const stand = this.musicTrack === 'last_stand'
    const loop = stand ? this.musicSampleSource?.buffer?.duration : CLASSIC_LOOP
    return loop ? { song: stand ? 'stand' : 'classic', seconds: head.within(loop), rate: head.rate } : undefined
  }

  /** The music rises in pitch as it speeds up. At its `rate`, notes stay in tune with it. */
  playNotes(notes: Note[], panX: number, rate = 1, level = this.quickKillLevel): void {
    if (!this.ctx) return
    this.dropWaiting()
    const { currentTime: now } = this.ctx
    for (const { after, key, loud, seconds, pan, stays } of notes) {
      const source = this.ctx.createBufferSource()
      source.buffer = this.rendered(`bell ${key} ${seconds}`, () => bell(keyHz(key), seconds))
      source.playbackRate.value = rate
      const gain = this.ctx.createGain()
      gain.gain.value = SAMPLE_VOLUME * level * loud
      source.connect(gain)
      this.connectWithPan(gain, Math.max(-1, Math.min(1, panX + pan)))
      source.start(now + after)
      if (!stays) this.waiting.push({ source, at: now + after })
    }
  }

  private dropWaiting(): void {
    for (const { source, at } of this.waiting) if (at > this.now) source.stop()
    this.waiting = []
  }

  // Chapter sounds are available even before the network samples finish loading.
  private chapterBuffer(sound: RenderedSound): AudioBuffer {
    return this.rendered(sound, () => renderChapterAudio(sound))
  }

  private rendered(name: string, render: () => Float32Array): AudioBuffer {
    const cached = this.samples.get(name)
    if (cached) return cached
    const samples = render()
    const buffer = this.ctx!.createBuffer(1, samples.length, SAMPLE_RATE)
    buffer.getChannelData(0).set(samples)
    this.samples.set(name, buffer)
    return buffer
  }

  private playSample(sound: string, panX: number, pitch = 1): boolean {
    if (!this.ctx || !this.masterGain) return false
    const buffer = isChapterEffect(sound) ? this.chapterBuffer(sound) : this.samples.get(SAMPLE_FILES[sound])
    if (!buffer) return false
    this.playBuffer(buffer, panX, pitch)
    return true
  }

  private playBuffer(
    buffer: AudioBuffer,
    panX: number,
    pitch: number,
    cue?: { offset: number; duration: number },
  ): void {
    if (!this.ctx) return
    const src = this.ctx.createBufferSource()
    src.buffer = buffer
    if (pitch !== 1) src.playbackRate.value = pitch
    const gain = this.ctx.createGain()
    gain.gain.value = SAMPLE_VOLUME

    src.connect(gain)
    this.connectWithPan(gain, panX)
    if (cue) src.start(0, cue.offset, cue.duration)
    else src.start()
  }

  private async loadSample(file: string): Promise<void> {
    if (!this.ctx) return
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}sounds/${file}`)
      if (!response.ok) return
      const buffer = await this.ctx.decodeAudioData(await response.arrayBuffer())
      this.samples.set(file, buffer)
    } catch {
      // The synth still works when a sample is unavailable.
    }
  }

  private async loadEffects(): Promise<void> {
    const files = new Set(Object.values(SAMPLE_FILES))
    await Promise.all([...files].map((file) => this.loadSample(file)))
  }

  private async loadClassicMusic(preload = false): Promise<void> {
    // After a cel launch, wait for a sample-loading gesture and audible
    // normal classic playback (including a failed cel track's fallback).
    if (!this.effectsLoad || (!preload && (this.musicInterval === null || this.musicMuted || this.silenced))) return
    this.classicMusicLoad ??= this.loadSample(MUSIC_FILE).then(() => {
      // Only the normal classic scheduler needs a late MP3. A cel loop
      // or a last stand may have replaced it during the decode.
      if (this.musicInterval !== null) this.startSampleLoop()
    })
    return this.classicMusicLoad
  }

  /** Pass includeMusic: false on a cel launch before gameplay selects its mode. */
  async loadSamples({ includeMusic = !this.cel }: { includeMusic?: boolean } = {}): Promise<void> {
    if (!this.ctx) return
    this.effectsLoad ??= this.loadEffects()
    await Promise.all([this.effectsLoad, this.loadClassicMusic(includeMusic)])
  }

  /** Every effect of the current style is decoded. A cue played sooner falls back to another sound. */
  async effectsReady(): Promise<void> {
    await Promise.all([this.loadSamples({ includeMusic: false }), this.cel?.preload('effects')])
  }

  /**
   * Quicken the current score with the fleet (see fleetRush). Recorded music
   * rises in pitch as it speeds up, so it can't move far.
   */
  setMusicRush(rush: number): void {
    if (rush === this.musicRush) return
    this.musicRush = rush
    if (this.musicSampleSource) this.musicSampleSource.playbackRate.value = this.loopRate
    this.musicPlayhead?.setRate(this.loopRate)
    this.cel?.setRate(this.loopRate)
  }

  // A last stand has its own urgent loop and keeps its written tempo.
  private get loopRate(): number {
    return this.musicTrack === 'last_stand' ? 1 : 1 + 0.08 * Math.min(1.5, this.musicRush)
  }

  startMusic(wave: number = 1, track: MusicTrack = 'normal'): void {
    if (!this.ctx || !this.masterGain) return
    const previous = this.musicWave
    this.musicWave = Math.max(1, wave)
    const changedTheme = this.cel && celTheme(previous, track) !== celTheme(this.musicWave, track)
    if (this.musicGain && this.musicTrack === track && !changedTheme) return
    if (this.musicGain) this.stopMusic()
    this.musicTrack = track

    this.musicGain = this.ctx.createGain()
    this.musicGain.connect(this.masterGain)
    this.syncPlayback()
    if (!this.cel) this.startClassicMusic()
  }

  private startClassicMusic(): void {
    if (!this.ctx) return
    this.beatIndex = 0
    const normal = this.musicTrack === 'normal'
    // A moment before the first beat, so that the scheduler is in time for it.
    this.musicPlayhead = new Playhead(this.ctx, normal ? -0.05 : 0, this.loopRate)
    this.startSampleLoop()
    if (normal) {
      this.musicInterval = setInterval(() => this.schedulerTick(), 25)
      void this.loadClassicMusic()
    }
  }

  private startSampleLoop(): void {
    if (!this.ctx || !this.musicGain || this.musicSampleSource) return
    const musicBuffer =
      this.musicTrack === 'last_stand' ? this.chapterBuffer('last_stand') : this.samples.get(MUSIC_FILE)
    if (musicBuffer) {
      const src = this.ctx.createBufferSource()
      src.buffer = musicBuffer
      src.loop = true
      src.playbackRate.value = this.loopRate
      const g = this.ctx.createGain()
      // The last stand loop replaces all the scheduled stems as well as the MP3.
      g.gain.value = this.musicTrack === 'last_stand' ? 1 : MUSIC_SAMPLE_VOLUME / MUSIC_BUS_GAIN
      src.connect(g)
      g.connect(this.musicGain)
      if (this.musicTrack === 'last_stand') src.start()
      else this.joinRecording(src, musicBuffer)
      this.musicSampleSource = src
      this.musicSampleGain = g
    }
  }

  /** The recording can arrive late. Bring it in at the beat the synth has got to. */
  private joinRecording(src: AudioBufferSourceNode, buffer: AudioBuffer): void {
    const head = this.musicPlayhead
    if (!head) return
    // Decoders leave a different length of silence before the first beat.
    const beatOne =
      Math.max(
        0,
        buffer.getChannelData(0).findIndex((v) => Math.abs(v) > 0.02),
      ) / buffer.sampleRate
    src.loopStart = beatOne
    src.loopEnd = beatOne + CLASSIC_LOOP
    const at = head.reached()
    if (at < 0) src.start(this.now - at / head.rate, beatOne)
    else src.start(this.now, beatOne + head.within(CLASSIC_LOOP))
  }

  stopMusic(): void {
    if (this.musicInterval) {
      clearInterval(this.musicInterval)
      this.musicInterval = null
    }
    this.musicPlayhead = null
    if (this.musicGain) {
      try {
        if (this.cel) this.cel.stopMusic(this.musicGain)
        else this.musicGain.disconnect()
      } catch {
        // ignore
      }
      this.musicGain = null
    }
    if (this.musicSampleSource) {
      try {
        this.musicSampleSource.stop()
      } catch {
        // already stopped
      }
      try {
        this.musicSampleSource.disconnect()
      } catch {
        // ignore
      }
      this.musicSampleSource = null
    }
    if (this.musicSampleGain) {
      try {
        this.musicSampleGain.disconnect()
      } catch {
        // ignore
      }
      this.musicSampleGain = null
    }
  }

  /**
   * Look-ahead scheduler: every 25ms we check if the next beat(s) fall within
   * the next 100ms window, and if so, schedule them via AudioContext's
   * precise currentTime. This yields tight timing even if setInterval jitters.
   */
  private schedulerTick(): void {
    const head = this.musicPlayhead
    if (!this.ctx || !this.musicGain || !head || this.silenced) return
    const lookahead = 0.1 // seconds
    const at = head.reached()
    // After a pause, or in a tab that was hidden, go on from here.
    this.beatIndex = Math.max(this.beatIndex, Math.ceil(at / CLASSIC_BEAT))
    for (; ; this.beatIndex++) {
      const wait = (this.beatIndex * CLASSIC_BEAT - at) / head.rate
      if (wait >= lookahead) return
      this.scheduleBeat(this.beatIndex, this.now + wait, CLASSIC_BEAT / head.rate, head.rate)
    }
  }

  /** `pitch` keeps the synth in tune with a recording that has sped up. */
  private scheduleBeat(beatIndex: number, when: number, beatDuration: number, pitch: number): void {
    const wave = this.musicWave

    // Bass: always on — pattern of 4 beats (E2, E2, A2, E2) then (F#2, E2, A2, E2)
    const bassPattern = [82.4, 82.4, 110, 82.4, 92.5, 82.4, 110, 82.4]
    const bassNote = bassPattern[beatIndex % bassPattern.length]
    this.scheduleSynthNote('triangle', bassNote * pitch, when, beatDuration * 0.9, 0.4)

    // Kick: wave ≥ 2, every beat
    if (wave >= 2) {
      this.scheduleKick(when)
    }

    // Arp: wave ≥ 3, two notes per beat from pentatonic (E-G-A-B-D)
    if (wave >= 3) {
      const arpPattern = [329.6, 392.0, 440.0, 493.9, 587.3]
      const n1 = arpPattern[(beatIndex * 2) % arpPattern.length]
      const n2 = arpPattern[(beatIndex * 2 + 1) % arpPattern.length]
      this.scheduleSynthNote('sawtooth', n1 * pitch, when, beatDuration * 0.4, 0.15)
      this.scheduleSynthNote('sawtooth', n2 * pitch, when + beatDuration * 0.5, beatDuration * 0.4, 0.15)
    }

    // Hat: wave ≥ 4, on off-beats
    if (wave >= 4) {
      this.scheduleHat(when + beatDuration * 0.5, 0.04)
    }
  }

  private scheduleSynthNote(type: OscillatorType, freq: number, when: number, duration: number, volume: number): void {
    if (!this.ctx || !this.musicGain) return
    const osc = this.ctx.createOscillator()
    osc.type = type
    osc.frequency.value = freq
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(volume, when)
    g.gain.exponentialRampToValueAtTime(0.001, when + duration)
    osc.connect(g)
    g.connect(this.musicGain)
    osc.start(when)
    osc.stop(when + duration)
  }

  private scheduleKick(when: number): void {
    if (!this.ctx || !this.musicGain) return
    const osc = this.ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(120, when)
    osc.frequency.exponentialRampToValueAtTime(40, when + 0.12)
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0.6, when)
    g.gain.exponentialRampToValueAtTime(0.001, when + 0.15)
    osc.connect(g)
    g.connect(this.musicGain)
    osc.start(when)
    osc.stop(when + 0.15)
  }

  private scheduleHat(when: number, duration: number): void {
    if (!this.ctx || !this.musicGain) return
    const bufferSize = Math.floor(this.ctx.sampleRate * duration)
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize)
    }
    const src = this.ctx.createBufferSource()
    src.buffer = buffer
    const g = this.ctx.createGain()
    g.gain.setValueAtTime(0.15, when)
    g.gain.exponentialRampToValueAtTime(0.001, when + duration)
    src.connect(g)
    g.connect(this.musicGain)
    src.start(when)
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    this.syncPlayback()
  }

  isMuted(): boolean {
    return this.muted
  }

  /**
   * Mute music only, leaving SFX unaffected. The TUI exposes this as a
   * separate toggle (N) distinct from the SFX mute (M), so the web frontend
   * mirrors that split.
   */
  setMusicMuted(muted: boolean): void {
    this.musicMuted = muted
    this.syncPlayback()
  }

  isMusicMuted(): boolean {
    return this.musicMuted
  }

  /**
   * Resume a suspended AudioContext. Browsers create AudioContexts in
   * 'suspended' state until a user gesture allows audio playback.
   * Call this from click/keydown handlers.
   */
  resume(): void {
    if (!this.ctx) return
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {})
    }
  }

  // ─── Sound primitives ─────────────────────────────────────────────────────

  /** Route a node through the optional panner, then into the reverb bus. */
  private connectWithPan(node: AudioNode, panX: number): void {
    if (!this.ctx || !this.effectsGain) return
    if (panX !== 0 && typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner()
      panner.pan.value = panX
      node.connect(panner)
      panner.connect(this.effectsGain)
    } else {
      node.connect(this.effectsGain)
    }
  }

  private beep(
    freq: number,
    duration: number,
    type: OscillatorType = 'square',
    volume = 0.3,
    endFreq?: number,
    panX: number = 0,
  ): void {
    if (!this.ctx || !this.masterGain) return
    const osc = this.ctx.createOscillator()
    const gain = this.ctx.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(freq, this.ctx.currentTime)
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), this.ctx.currentTime + duration)
    }
    const now = this.ctx.currentTime
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.linearRampToValueAtTime(Math.max(0.001, volume), now + Math.min(BEEP_ATTACK_S, duration / 2))
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration)
    osc.connect(gain)
    this.connectWithPan(gain, panX)
    osc.start()
    osc.stop(this.ctx.currentTime + duration)
  }

  private noise(duration: number, volume = 0.3, panX: number = 0): void {
    if (!this.ctx || !this.masterGain) return
    const bufferSize = Math.floor(this.ctx.sampleRate * duration)
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize) // fade out
    }
    const src = this.ctx.createBufferSource()
    src.buffer = buffer
    const gain = this.ctx.createGain()
    gain.gain.value = volume
    src.connect(gain)
    this.connectWithPan(gain, panX)
    src.start()
  }

  private arpeggio(
    freqs: number[],
    stepDuration: number,
    type: OscillatorType,
    volume: number,
    panX: number = 0,
  ): void {
    if (!this.ctx) return
    freqs.forEach((freq, i) => {
      setTimeout(() => this.beep(freq, stepDuration, type, volume, undefined, panX), i * stepDuration * 1000)
    })
  }
}
