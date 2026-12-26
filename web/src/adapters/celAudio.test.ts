import { afterEach, describe, expect, it, vi } from 'vitest'
import { WebAudioAdapter } from './WebAudioAdapter'
import cues from './celAudioCues.json'

function node() {
  return {
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    buffer: null,
    playbackRate: { value: 1 },
    loop: false,
    loopStart: 0,
    loopEnd: 0,
  }
}

function gain() {
  return {
    ...node(),
    gain: {
      value: 1,
      setValueAtTime: vi.fn(),
      cancelScheduledValues: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
    },
  }
}

function setup() {
  vi.useFakeTimers()
  const fetch = vi.fn(async (_url: string) => new Response(new ArrayBuffer(8)))
  vi.stubGlobal('fetch', fetch)
  const sources: ReturnType<typeof node>[] = []
  const gains: ReturnType<typeof gain>[] = []
  const panner = { ...node(), pan: { value: 0 } }
  const ctx = Object.assign(new EventTarget(), {
    currentTime: 0,
    state: 'running',
    destination: {},
    createStereoPanner: () => panner,
    createGain: () => {
      const g = gain()
      gains.push(g)
      return g
    },
    createBufferSource: () => {
      const source = node()
      sources.push(source)
      return source
    },
    createBuffer: (_channels: number, length: number) => ({ getChannelData: () => new Float32Array(length) }),
    createOscillator: vi.fn(() => ({ ...node(), frequency: gain().gain })),
    decodeAudioData: vi.fn(async () => ({
      sampleRate: 1000,
      numberOfChannels: 2,
      getChannelData: () => new Float32Array(25000),
    })),
    resume: vi.fn(async () => {
      ctx.state = 'running'
      ctx.dispatchEvent(new Event('statechange'))
    }),
  })
  const audio = new WebAudioAdapter(ctx as unknown as AudioContext, () => 0)
  return { audio, ctx, sources, gains, panner, fetch }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('cel gameplay audio', () => {
  it('only loads enabled channels after unlock and plays individual cues with pan and pitch', async () => {
    const { ctx, audio, fetch, sources, panner } = setup()
    audio.play('menu_select')
    expect(fetch).not.toHaveBeenCalled()
    ctx.state = 'suspended'
    audio.setMusicMuted(true)
    audio.setCelMode(true)
    audio.startMusic(5)
    audio.play('shoot')
    expect(fetch).not.toHaveBeenCalled()
    expect(ctx.resume).not.toHaveBeenCalled()
    audio.resume()
    await vi.advanceTimersByTimeAsync(0)
    expect(fetch.mock.calls).toEqual([['/sounds/cel-effects.mp3']])
    expect(sources).toHaveLength(0)
    audio.play('shoot', { panX: -0.75 })
    audio.play('rescue')
    const [shot, rescue] = sources
    expect(shot.start).toHaveBeenCalledWith(0, ...cues.shoot)
    expect(shot.playbackRate.value).toBeCloseTo(0.96)
    expect(panner.pan.value).toBe(-0.75)
    expect(rescue.start).toHaveBeenCalledWith(0, ...cues.rescue)
    expect(rescue.buffer).toBe(shot.buffer)
    expect(ctx.createOscillator).toHaveBeenCalledOnce()
    audio.setMuted(true)
    audio.play('shoot')
    expect(sources).toHaveLength(2)
    audio.stopMusic()
    audio.setCelMode(false)
  })

  it('loops each arrangement once per transition and keeps the late classic load out of the mix', async () => {
    const { audio, ctx, fetch, sources } = setup()
    const loading = audio.loadSamples()
    audio.setCelMode(true)
    audio.startMusic(5)
    audio.startMusic(6)
    await loading
    await vi.advanceTimersByTimeAsync(200)
    expect(sources).toHaveLength(1)
    const hunt = sources[0]
    expect(hunt.loop).toBe(true)
    expect(hunt.start).toHaveBeenCalledWith(0, hunt.loopStart)
    expect(hunt.loopEnd - hunt.loopStart).toBe(24)
    audio.setMuted(true)
    audio.play('wave_complete')
    expect(fetch).toHaveBeenLastCalledWith('/sounds/cel-abduction.mp3')
    expect(hunt.stop).not.toHaveBeenCalled()
    audio.startMusic(7)
    await vi.advanceTimersByTimeAsync(0)
    expect(hunt.stop).toHaveBeenCalledOnce()
    audio.startMusic(7, 'last_stand')
    await vi.advanceTimersByTimeAsync(0)
    expect(sources[2].loopEnd - sources[2].loopStart).toBe(12)
    audio.startMusic(8)
    await vi.advanceTimersByTimeAsync(0)
    audio.startMusic(9)
    await vi.advanceTimersByTimeAsync(0)
    expect(sources[4].buffer).toBe(hunt.buffer)
    expect(fetch.mock.calls.flat().filter((url) => url.includes('cel-'))).toEqual([
      '/sounds/cel-effects.mp3',
      '/sounds/cel-hunt.mp3',
      '/sounds/cel-abduction.mp3',
      '/sounds/cel-stand.mp3',
      '/sounds/cel-flagship.mp3',
    ])
    expect(ctx.createOscillator).not.toHaveBeenCalled()
    audio.setCelMode(false)
    await vi.advanceTimersByTimeAsync(100)
    expect(sources[4].stop).toHaveBeenCalledOnce()
    expect(sources[5].loop).toBe(true)
    expect(ctx.createOscillator).toHaveBeenCalled()
    audio.stopMusic()
  })

  it('skips the classic MP3 at cel launch and fetches it once if classic later becomes audible', async () => {
    const { audio, fetch, sources } = setup()
    const classic = '/sounds/background-music.mp3'
    await audio.loadSamples({ includeMusic: false })
    expect(fetch).toHaveBeenCalledTimes(10)
    audio.setCelMode(true)
    audio.startMusic(5)
    await audio.loadSamples()
    await vi.advanceTimersByTimeAsync(0)
    audio.stopMusic()
    audio.setCelMode(false)
    expect(fetch).not.toHaveBeenCalledWith(classic)

    audio.setMusicMuted(true)
    audio.startMusic(1)
    expect(fetch).not.toHaveBeenCalledWith(classic)
    audio.setMusicMuted(false)
    await audio.loadSamples()
    expect(fetch.mock.calls.flat().filter((url) => url === classic)).toHaveLength(1)
    expect(sources[1].loop).toBe(true)
    audio.stopMusic()
  })

  it('loads the deferred MP3 on classic fallback after a failed cel music request', async () => {
    const { audio, fetch, sources } = setup()
    await audio.loadSamples({ includeMusic: false })
    audio.setCelMode(true)
    fetch.mockResolvedValueOnce(new Response(null, { status: 404 }))
    audio.startMusic(5)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetch).toHaveBeenLastCalledWith('/sounds/background-music.mp3')
    expect(sources).toHaveLength(1)
    expect(sources[0].loop).toBe(true)
    audio.stopMusic()
    audio.setCelMode(false)
  })

  it('switches an active classic last stand in place, and leaves menu sounds alone', async () => {
    const { audio, sources, ctx, fetch } = setup()
    audio.startMusic(8, 'last_stand')
    audio.setCelMode(true)
    audio.setCelMode(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetch).toHaveBeenLastCalledWith('/sounds/cel-stand.mp3')
    expect(sources[0].stop).toHaveBeenCalledOnce()
    expect(sources[1].loop).toBe(true)
    audio.play('menu_navigate')
    expect(ctx.createOscillator).toHaveBeenCalledOnce()
    audio.setMusicMuted(true)
    audio.setCelMode(false)
    expect(sources[1].stop).toHaveBeenCalledOnce()
    expect(sources[2].buffer).toBe(sources[0].buffer)
    expect(audio.isMusicMuted()).toBe(true)
    audio.stopMusic()
  })

  it('keeps M/N and visibility independent, even when a cue ducks the score', async () => {
    const { audio, gains, sources } = setup()
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    audio.setCelMode(true)
    audio.startMusic(15)
    await vi.advanceTimersByTimeAsync(0)
    const [, effects, music, level] = gains
    audio.play('rescue')
    expect(level.gain.cancelScheduledValues).toHaveBeenCalledOnce()
    audio.setMusicMuted(true)
    expect(music.gain.value).toBe(0)
    expect(effects.gain.value).toBe(1)
    hidden.mockReturnValue(true)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(effects.gain.value).toBe(0)
    audio.play('shoot')
    expect(sources).toHaveLength(2)
    hidden.mockReturnValue(false)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(music.gain.value).toBe(0)
    expect(effects.gain.value).toBe(1)
    audio.setMuted(true)
    audio.setMusicMuted(false)
    expect(effects.gain.value).toBe(0)
    expect(music.gain.value).toBe(0.5)
    expect(sources).toHaveLength(2)
    audio.stopMusic()
    audio.setCelMode(false)
  })

  it('discards late results after a new theme, stop or mode switch', async () => {
    const { audio, sources } = setup()
    audio.setCelMode(true)
    audio.startMusic(7)
    audio.startMusic(8)
    await vi.advanceTimersByTimeAsync(0)
    expect(sources).toHaveLength(1)
    audio.startMusic(8, 'last_stand')
    audio.stopMusic()
    await vi.advanceTimersByTimeAsync(0)
    expect(sources).toHaveLength(1)
    audio.startMusic(1)
    audio.setCelMode(false)
    await vi.advanceTimersByTimeAsync(0)
    expect(sources).toHaveLength(1)
    audio.stopMusic()
  })

  it('falls back to classic effects, scheduler and last stand on unavailable files', async () => {
    const { audio, fetch, ctx, sources } = setup()
    fetch.mockResolvedValueOnce(new Response(null, { status: 404 }))
    ctx.decodeAudioData.mockRejectedValue(new Error('codec unavailable'))
    audio.setCelMode(true)
    audio.startMusic(1)
    await vi.advanceTimersByTimeAsync(200)
    expect(ctx.createOscillator).toHaveBeenCalled()
    audio.play('rescue')
    expect(sources[0].start).toHaveBeenCalledWith()
    audio.startMusic(7, 'last_stand')
    await vi.advanceTimersByTimeAsync(0)
    expect(sources[1].loop).toBe(true)
    audio.stopMusic()
    audio.setCelMode(false)
  })

  it('quickens the hunt with the fleet, holds that through a theme change and leaves a last stand alone', async () => {
    const { audio, sources } = setup()
    audio.setCelMode(true)
    audio.setMusicRush(0.5)
    audio.startMusic(5)
    await vi.advanceTimersByTimeAsync(0)
    expect(sources[0].playbackRate.value).toBeCloseTo(1.04)
    audio.setMusicRush(1)
    expect(sources[0].playbackRate.value).toBeCloseTo(1.08)
    audio.setMusicRush(9)
    expect(sources[0].playbackRate.value).toBeCloseTo(1.12)
    audio.startMusic(5, 'last_stand')
    await vi.advanceTimersByTimeAsync(0)
    expect(sources[1].playbackRate.value).toBe(1)
    audio.setMusicRush(0)
    audio.startMusic(6)
    await vi.advanceTimersByTimeAsync(0)
    expect(sources[2].playbackRate.value).toBe(1)
    audio.stopMusic()
    audio.setCelMode(false)
  })

  it('knows its place in the tune, through a change of pace and round the loop', async () => {
    const { audio, ctx } = setup()
    const clock = ctx as unknown as { currentTime: number }
    clock.currentTime = 5
    audio.setCelMode(true)
    expect(audio['cel']?.where()).toBeUndefined()
    audio.startMusic(5)
    await vi.advanceTimersByTimeAsync(0)
    clock.currentTime = 15.02
    expect(audio['cel']?.where()).toMatchObject({ theme: 'hunt', rate: 1 })
    expect(audio['cel']?.where()?.seconds).toBeCloseTo(10)
    audio.setMusicRush(1)
    clock.currentTime = 25.02
    expect(audio['cel']?.where()?.seconds).toBeCloseTo(20.8)
    clock.currentTime = 30.02
    expect(audio['cel']?.where()?.seconds).toBeCloseTo(2.2)
    audio.stopMusic()
    expect(audio['cel']?.where()).toBeUndefined()
    audio.setCelMode(false)
  })
})
