// Plays each sound through the adapter the game uses, so levels, echo and
// layering match a real match. The terminal has no mixer: it plays plain files.
import {
  isChapterEffect,
  isStreakSound,
  type RenderedSound,
  renderChapterAudio,
  SAMPLE_RATE,
} from '../../../client-core/src/audio/chapter'
import cues from '../adapters/celAudioCues.json'
import { MUSIC_FILE, SAMPLE_FILES, WebAudioAdapter } from '../adapters/WebAudioAdapter'
import type { Look } from './stage'
import type { SoundId, Tune } from './sounds'

/** What the adapters' mixers do to a recording, so terminal files sit beside them. */
const TERMINAL_LEVEL = 0.2
const RENDERED_GAIN = 0.5 // client/src/audio/chapterAudio.ts writes its files at half level.

/** The sounds the game makes itself, without a recording. */
const isRendered = (id: SoundId) => isChapterEffect(id) || isStreakSound(id) || id === 'alien_step'

export interface Clip {
  /** Lowest and highest point of each slice, from -1 to 1, for the picture of the sound. */
  shape: [low: number, high: number][]
  seconds: number
}

/** Seconds between the notes of a scale, about as fast as a good player kills. */
export const CLIMB_STEP = 0.3

export class WorkshopAudio {
  private readonly ctx = new AudioContext()
  private readonly cel = new WebAudioAdapter(this.ctx)
  private readonly classic = new WebAudioAdapter(this.ctx)
  private readonly files = new Map<string, Promise<AudioBuffer>>()
  private readonly ready: Promise<unknown>
  private readonly terminalOut = this.ctx.createGain()
  private source: AudioBufferSourceNode | null = null
  private turn = 0
  private climbing = 0

  constructor() {
    this.terminalOut.gain.value = TERMINAL_LEVEL
    this.terminalOut.connect(this.ctx.destination)
    this.cel.setCelMode(true)
    this.ready = Promise.all([this.cel.effectsReady(), this.classic.effectsReady()])
  }

  private file(name: string): Promise<AudioBuffer> {
    let buffer = this.files.get(name)
    if (!buffer) {
      buffer = fetch(`${import.meta.env.BASE_URL}sounds/${name}`)
        .then((r) => {
          if (!r.ok) throw new Error(`${name}: ${r.status}`)
          return r.arrayBuffer()
        })
        .then((data) => this.ctx.decodeAudioData(data))
      buffer.catch(() => this.files.delete(name))
      this.files.set(name, buffer)
    }
    return buffer
  }

  private rendered(sound: RenderedSound, gain = 1): AudioBuffer {
    const samples = renderChapterAudio(sound)
    const buffer = this.ctx.createBuffer(1, samples.length, SAMPLE_RATE)
    buffer.copyToChannel(gain === 1 ? new Float32Array(samples) : new Float32Array(samples.map((s) => s * gain)), 0)
    return buffer
  }

  private terminalSound(id: SoundId): Promise<AudioBuffer> | AudioBuffer {
    if (isRendered(id)) return this.rendered(id, RENDERED_GAIN)
    return this.file(SAMPLE_FILES[id])
  }

  /** Browsers allow sound only from a click. Call this first, inside one. */
  private async wake(): Promise<number> {
    const turn = ++this.turn
    await Promise.all([this.ctx.resume(), this.ready])
    return turn
  }

  private startFile(buffer: AudioBuffer, loop = false): AudioBufferSourceNode {
    const source = this.ctx.createBufferSource()
    source.buffer = buffer
    source.loop = loop
    source.connect(this.terminalOut)
    source.start()
    return source
  }

  async effect(look: Look, id: SoundId): Promise<void> {
    await Promise.all([this.ctx.resume(), this.ready])
    if (look === 'terminal') this.startFile(await this.terminalSound(id))
    else this[look].play(id)
  }

  /** Play a scale from the bottom, saying which note has started. Playing another one stops it. */
  async climb(look: Look, ids: SoundId[], onNote: (id?: SoundId) => void): Promise<void> {
    const turn = ++this.climbing
    for (const id of ids) {
      if (turn !== this.climbing) return
      await this.effect(look, id)
      onNote(id)
      await new Promise((done) => setTimeout(done, CLIMB_STEP * 1000))
    }
    if (turn === this.climbing) onNote()
  }

  async music(look: Look, tune: Tune): Promise<void> {
    this.stop()
    const turn = await this.wake()
    if (turn !== this.turn) return
    if (look === 'terminal') {
      const buffer = tune.track === 'last_stand' ? this.rendered('last_stand') : await this.file(MUSIC_FILE)
      if (turn === this.turn) this.source = this.startFile(buffer, true)
      return
    }
    this[look].setMusicRush(tune.rush ?? 0)
    this[look].startMusic(tune.wave, tune.track)
  }

  stop(): void {
    this.turn++
    this.cel.stopMusic()
    this.classic.stopMusic()
    this.source?.stop()
    this.source = null
  }

  /** What the terminal plays for an effect, or for its music. */
  readonly terminalFile = async (id: SoundId | 'music'): Promise<AudioBuffer> =>
    id === 'music' ? this.file(MUSIC_FILE) : this.terminalSound(id)

  /** The recording behind an effect. Classic also layers a quiet synth note over some of them. */
  async clip(look: Look, id: SoundId): Promise<Clip> {
    if (look === 'cel' && Object.hasOwn(cues, id)) {
      const [offset, seconds] = cues[id as keyof typeof cues]
      return measure(await this.file('cel-effects.mp3'), offset, seconds)
    }
    if (look === 'terminal') return measure(await this.terminalSound(id))
    if (isRendered(id)) return measure(this.rendered(id))
    return measure(await this.file(SAMPLE_FILES[id]))
  }
}

/** Enough slices to see each swing of a short sound. */
export const SLICES = 300

function measure(buffer: AudioBuffer, offset = 0, seconds = buffer.duration): Clip {
  const data = buffer.getChannelData(0)
  const start = Math.round(offset * buffer.sampleRate)
  const step = (seconds * buffer.sampleRate) / SLICES
  let top = 1e-6
  const shape = Array.from({ length: SLICES }, (_, slice): [number, number] => {
    let [low, high] = [1, -1]
    for (let i = Math.floor(start + slice * step); i <= start + (slice + 1) * step; i++) {
      low = Math.min(low, data[i] ?? 0)
      high = Math.max(high, data[i] ?? 0)
    }
    top = Math.max(top, -low, high)
    return [low, high]
  })
  // Each picture fills its own height. It shows the shape of a sound, not how loud it is.
  return { shape: shape.map(([low, high]) => [low / top, high / top]), seconds }
}
