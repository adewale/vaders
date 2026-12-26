import type { MusicTrack } from '../../../client-core/src/audio/chapter'
import { chapterWave } from '../../../shared/chapter'
import cues from './celAudioCues.json'

// art/cel/music.py renders a little of the same music either side of each
// loop. Start 20 ms before beat one, well clear of encoder delay and padding.
const LOOP_START = 0.1
const LEVEL = 1.25
const SECONDS = { hunt: 24, abduction: 16, flagship: 16, stand: 12 }
type Theme = keyof typeof SECONDS
type Asset = Theme | 'effects'

export function celTheme(wave: number, track: MusicTrack): Theme {
  if (track === 'last_stand') return 'stand'
  switch (chapterWave(wave)) {
    case 7:
      return 'abduction'
    case 8:
      return 'flagship'
    default:
      return 'hunt'
  }
}

// MP3 frames at the two cut points may quantize the same sound differently.
// Blend the last 10 ms into the identical pickup just before the loop start.
function joinLoop(buffer: AudioBuffer, theme: Theme): void {
  const start = Math.round(LOOP_START * buffer.sampleRate)
  const length = SECONDS[theme] * buffer.sampleRate
  const blend = Math.round(0.01 * buffer.sampleRate)
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch)
    for (let i = start - blend; i < start; i++) {
      data[length + i] += (data[i] - data[length + i]) * (1 - (start - i) / blend)
    }
  }
}

function holdLevel(gain: AudioParam, now: number): void {
  const current = gain.value
  gain.cancelScheduledValues?.(now)
  gain.setValueAtTime(current, now)
}

/** Decode each theme at most once per game. Never enqueue an effect for later. */
export class CelAudio {
  private readonly files = new Map<Asset, Promise<AudioBuffer | null>>()
  private effects: AudioBuffer | null = null
  private musicBus: GainNode | null = null
  /** `from` is the place in the written music at the time `since`. */
  private loop: { source: AudioBufferSourceNode; level: GainNode; theme: Theme; from: number; since: number } | null =
    null

  private rate = 1

  constructor(private readonly ctx: AudioContext) {}

  /** Applies to the current loop and to one that is still decoding. */
  setRate(rate: number): void {
    if (this.loop) {
      Object.assign(this.loop, { from: this.reached(), since: this.ctx.currentTime })
      this.loop.source.playbackRate.value = rate
    }
    this.rate = rate
  }

  private reached(): number {
    return this.loop ? this.loop.from + (this.ctx.currentTime - this.loop.since) * this.rate : 0
  }

  /** Where the music has got to, in seconds from its first beat as written. */
  where(): { theme: Theme; seconds: number; rate: number } | undefined {
    if (!this.loop) return
    const { theme } = this.loop
    const whole = SECONDS[theme]
    return { theme, seconds: ((this.reached() % whole) + whole) % whole, rate: this.rate }
  }

  private async decode(asset: Asset): Promise<AudioBuffer | null> {
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}sounds/cel-${asset}.mp3`)
      if (!response.ok) return null
      const buffer = await this.ctx.decodeAudioData(await response.arrayBuffer())
      if (asset === 'effects') this.effects = buffer
      else joinLoop(buffer, asset)
      return buffer
    } catch {
      // Each file can fall back independently to the classic adapter.
      return null
    }
  }

  private load(asset: Asset): Promise<AudioBuffer | null> {
    let pending = this.files.get(asset)
    if (!pending) {
      pending = this.decode(asset)
      this.files.set(asset, pending)
    }
    return pending
  }

  async preload(asset: Asset): Promise<void> {
    await this.load(asset)
  }

  cue(sound: string) {
    if (!this.effects || !Object.hasOwn(cues, sound)) return
    const [offset, duration] = cues[sound as keyof typeof cues]
    return { buffer: this.effects, offset, duration }
  }

  async startMusic(theme: Theme, bus: GainNode, fallback: () => void): Promise<void> {
    if (this.musicBus === bus) return
    this.musicBus = bus
    const buffer = await this.load(theme)
    // A stop, mode switch or new theme retires the bus. A late decode
    // must never revive an old track or start its fallback.
    if (this.musicBus !== bus) return
    if (!buffer) return fallback()

    const source = this.ctx.createBufferSource()
    source.buffer = buffer
    source.loop = true
    source.playbackRate.value = this.rate
    source.loopStart = LOOP_START
    source.loopEnd = LOOP_START + SECONDS[theme]

    const level = this.ctx.createGain()
    source.connect(level)
    level.connect(bus)
    const now = this.ctx.currentTime
    level.gain.setValueAtTime(0, now)
    level.gain.linearRampToValueAtTime(LEVEL, now + 0.012)
    source.start(now, LOOP_START)
    this.loop = { source, level, theme, from: -0.02, since: now }
  }

  /** Recreate the film's dips under the beam and rescue at actual event time. */
  duck(sound: string): void {
    if (!this.loop || (sound !== 'beam_warning' && sound !== 'rescue' && sound !== 'player_died')) return
    const now = this.ctx.currentTime
    const gain = this.loop.level.gain
    const beam = sound === 'beam_warning'
    const reduced = LEVEL * (beam ? 0.74 : 0.67)
    holdLevel(gain, now)
    gain.linearRampToValueAtTime(reduced, now + 0.04)
    gain.setValueAtTime(reduced, now + (beam ? 1.5 : 0.55))
    gain.linearRampToValueAtTime(LEVEL, now + (beam ? 2 : 1.05))
  }

  stopMusic(bus: GainNode): void {
    this.musicBus = null
    if (!this.loop) {
      bus.disconnect()
      return
    }
    const { source, level } = this.loop
    this.loop = null
    const now = this.ctx.currentTime
    holdLevel(level.gain, now)
    level.gain.linearRampToValueAtTime(0, now + 0.02)
    source.onended = () => bus.disconnect()
    source.stop(now + 0.02)
  }
}
