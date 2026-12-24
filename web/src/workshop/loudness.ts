// How loud each effect is beside the music of its own style. Every sound runs
// through the game's own mixer, off line, so echo and layering are counted.
import type { WebSoundEvent } from '../adapters/WebAudioAdapter'
import { WebAudioAdapter } from '../adapters/WebAudioAdapter'
import type { Look } from './stage'

const RATE = 44100
const GAP = 4 // Seconds given to each effect. The longest rings for under three.
const TUNE = 8 // Seconds of music to average.
const EAR = 0.2 // Seconds over which the ear adds up a short sound.

/** An off-line context that says it is running, so the game's mixer plays into it. */
function deck(seconds: number): OfflineAudioContext {
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * RATE), RATE)
  Object.defineProperty(ctx, 'state', { value: 'running' })
  return ctx
}
/** Do something at an exact moment of the rendering. */
function at(ctx: OfflineAudioContext, seconds: number, act: () => void) {
  // Rendering can only pause on a block of 128 samples.
  void ctx.suspend((Math.round((seconds * RATE) / 128) * 128) / RATE).then(() => {
    act()
    return OfflineAudioContext.prototype.resume.call(ctx)
  })
}

/** Weigh each pitch as the ear does (ITU-R BS.1770), then give the power of every short slice. */
async function power(buffer: AudioBuffer): Promise<number[]> {
  const ctx = new OfflineAudioContext(buffer.numberOfChannels, buffer.length, buffer.sampleRate)
  const source = new AudioBufferSourceNode(ctx, { buffer })
  const shelf = new BiquadFilterNode(ctx, { type: 'highshelf', frequency: 1500, gain: 4 })
  const rumble = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 38, Q: 0.5 })
  source.connect(shelf).connect(rumble).connect(ctx.destination)
  source.start()
  const heard = await ctx.startRendering()
  const step = Math.round(heard.sampleRate * SLICE)
  const slices = new Array<number>(Math.floor(heard.length / step)).fill(0)
  for (let ch = 0; ch < heard.numberOfChannels; ch++) {
    const data = heard.getChannelData(ch)
    for (const i of slices.keys()) {
      let sum = 0
      for (let j = i * step; j < (i + 1) * step; j++) sum += data[j] * data[j]
      slices[i] += sum / step
    }
  }
  return slices
}
const SLICE = 0.02
const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length)
const decibels = (p: number) => 10 * Math.log10(Math.max(p, 1e-12))

/** The loudest moment, counted over as long as the ear needs. */
function loudest(slices: number[]): number {
  const span = EAR / SLICE
  let best = 0
  for (let i = 0; i < Math.max(1, slices.length - span); i++) {
    best = Math.max(best, slices.slice(i, i + span).reduce((a, b) => a + b, 0) / span)
  }
  return best
}

type Files = (id: WebSoundEvent | 'music') => Promise<AudioBuffer>

async function terminal(ids: WebSoundEvent[], file: Files) {
  const music = decibels(mean(await power(await file('music'))))
  const levels = await Promise.all(ids.map(async (id) => decibels(loudest(await power(await file(id)))) - music))
  return new Map(ids.map((id, i) => [id, levels[i]]))
}

async function browser(look: 'cel' | 'classic', ids: WebSoundEvent[]) {
  const mixer = async (ctx: OfflineAudioContext) => {
    // The middle of the random range, so two visits measure the same.
    const adapter = new WebAudioAdapter(ctx as unknown as AudioContext, () => 0.5)
    adapter.setCelMode(look === 'cel')
    await Promise.all([adapter.loadSamples({ includeMusic: look === 'classic' }), adapter.effectsReady()])
    return adapter
  }
  const [stage, band] = [deck(ids.length * GAP), deck(TUNE + 1)]
  const [player, group] = await Promise.all([mixer(stage), mixer(band)])
  for (const [i, id] of ids.entries()) at(stage, i * GAP, () => player.play(id))
  if (look === 'cel') await group['cel']?.preload('hunt')
  group.startMusic(1)
  await new Promise((done) => setTimeout(done, 50)) // Lets the decoded track take its place.
  if (look === 'classic') for (let t = 0; t < TUNE; t += 0.05) at(band, t, () => group['schedulerTick']())
  const [effects, tune] = await Promise.all([stage.startRendering(), band.startRendering()])
  group.stopMusic()
  const [slices, song] = await Promise.all([power(effects), power(tune)])
  const music = decibels(mean(song.slice(0, TUNE / SLICE)))
  const each = GAP / SLICE
  return new Map(ids.map((id, i) => [id, decibels(loudest(slices.slice(i * each, (i + 1) * each))) - music]))
}

/** Decibels above (or below) the music, for every effect of one style. */
export function loudness(look: Look, ids: WebSoundEvent[], file: Files): Promise<Map<WebSoundEvent, number>> {
  return look === 'terminal' ? terminal(ids, file) : browser(look, ids)
}
