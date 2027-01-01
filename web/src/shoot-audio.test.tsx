// shoot-audio.test.tsx
// Verifies the web frontend plays a local 'shoot' sound with stereo pan
// derived from the local player's x position when SPACE is pressed.
//
// This mirrors the TUI's `playShootSound()` call in `client/src/hooks/useGameAudio.ts`.
// The web GameContainer's keydown handler must both send the `shoot` protocol
// message AND fire `audio.play('shoot', { panX })` so local shots are audible.
//
// We mock `useGameConnection` (so no real WebSocket is opened) and
// `WebAudioAdapter` (so no real AudioContext is allocated), then assert the
// key handler wiring in App.tsx behaves as specified.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, cleanup, act } from '@testing-library/react'
import { GAME_STATE_DEFAULTS } from '../../shared/state-defaults'
import { createTeamStats } from '../../shared/team'
import type { GameState, Player, PlayerSlot } from '../../shared/types'

// ─── Mocks ──────────────────────────────────────────────────────────────────

// Shared spy handles exposed to the tests via the module mocks below. We
// declare them at module scope so the mock factories can close over them
// and tests can reach in to assert / reconfigure per test.
const playSpy = vi.fn()
const startMusicSpy = vi.fn()
const setMusicRushSpy = vi.fn()
const stopMusicSpy = vi.fn()
const setCelModeSpy = vi.fn()
const shootSpy = vi.fn()
const showShotSpy = vi.fn()
const sendSpy = vi.fn()
const updateInputSpy = vi.fn()
let mockConnectionState: {
  serverState: GameState | null
  prevState: GameState | null
  playerId: string | null
  connected: boolean
  reconnecting: boolean
  error: string | null
  lastEvent: null
  gameResult: null
} = {
  serverState: null,
  prevState: null,
  playerId: null,
  connected: false,
  reconnecting: false,
  error: null,
  lastEvent: null,
  gameResult: null,
}

vi.mock('../../client-core/src/connection/useGameConnection', () => {
  return {
    useGameConnection: () => ({
      serverState: mockConnectionState.serverState,
      prevState: mockConnectionState.prevState,
      getRenderState: () => mockConnectionState.serverState,
      playerId: mockConnectionState.playerId,
      connected: mockConnectionState.connected,
      reconnecting: mockConnectionState.reconnecting,
      error: mockConnectionState.error,
      lastEvent: mockConnectionState.lastEvent,
      gameResult: mockConnectionState.gameResult,
      send: sendSpy,
      updateInput: updateInputSpy,
      shoot: shootSpy,
      showShot: showShotSpy,
    }),
  }
})

vi.mock('./adapters/WebAudioAdapter', () => {
  // Fake WebAudioAdapter — records play() calls via the shared spy, no-ops
  // everything else. Constructor accepts (ctx?) to match the real signature.
  class FakeWebAudioAdapter {
    setCelMode = setCelModeSpy
    play = playSpy
    startMusic = startMusicSpy
    setMusicRush = setMusicRushSpy
    stopMusic = stopMusicSpy
    setPaused = vi.fn()
    resume = vi.fn()
    setMuted = vi.fn()
    isMuted = vi.fn(() => false)
    setMusicMuted = vi.fn()
    isMusicMuted = vi.fn(() => false)
    loadSamples = vi.fn(() => Promise.resolve())
  }
  return { WebAudioAdapter: FakeWebAudioAdapter }
})

// Stub navigator.clipboard so child components (LobbyScreen) don't throw
// during render. Not needed for this test's assertions but keeps the tree
// clean.
beforeEach(() => {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  })
})

// Import App AFTER vi.mock registrations. These are hoisted by vitest so
// the order actually does not matter — kept here for readability.
import { App } from './App'

// ─── Fixtures ──────────────────────────────────────────────────────────────

function makePlayer(overrides: Partial<Player> = {}): Player {
  return {
    id: 'p1',
    name: 'Alice',
    x: 60,
    slot: 1 as PlayerSlot,
    color: 'cyan',
    lastShotTick: 0,
    alive: true,
    lives: 3,
    respawnAtTick: null,
    invulnerableUntilTick: null,
    kills: 0,
    inputState: { left: false, right: false },
    ...overrides,
  }
}

function makeState(overrides: Partial<GameState> = {}): GameState {
  return {
    ...GAME_STATE_DEFAULTS,
    roomCode: 'ABC123',
    status: 'playing',
    ...overrides,
  }
}

function setConnection(opts: {
  serverState?: GameState | null
  prevState?: GameState | null
  playerId?: string | null
  connected?: boolean
}) {
  mockConnectionState = {
    ...mockConnectionState,
    serverState: opts.serverState ?? null,
    prevState: opts.prevState ?? null,
    playerId: opts.playerId ?? null,
    connected: opts.connected ?? true,
  }
}

function navigateToRoom(code: string = 'ABC123') {
  window.history.replaceState(null, '', `/room/${code}`)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

function dispatchKey(key: string, type: 'keydown' | 'keyup' = 'keydown') {
  window.dispatchEvent(new KeyboardEvent(type, { key, cancelable: true }))
}

// ─── Tests ──────────────────────────────────────────────────────────────────

describe('local shoot audio wiring', () => {
  beforeEach(() => {
    playSpy.mockClear()
    startMusicSpy.mockClear()
    shootSpy.mockClear()
    sendSpy.mockClear()
    updateInputSpy.mockClear()
    mockConnectionState = {
      serverState: null,
      prevState: null,
      playerId: null,
      connected: false,
      reconnecting: false,
      error: null,
      lastEvent: null,
      gameResult: null,
    }
  })

  afterEach(() => {
    cleanup()
    window.history.replaceState(null, '', '/')
  })

  it('passes co-op music and the squad save to the adapter on live state updates', () => {
    const p1 = makePlayer()
    const p2 = makePlayer({ id: 'p2', slot: 2, color: 'orange' })
    const prev = makeState({ mode: 'coop', wave: 7, players: { p1, p2 }, teamStats: createTeamStats() })
    const stand = { ...prev, players: { p1, p2: { ...p2, alive: false, lives: 0 } } }
    setConnection({ prevState: prev, serverState: stand, playerId: 'p1' })
    navigateToRoom()
    const view = render(<App />)
    expect(startMusicSpy).toHaveBeenCalledExactlyOnceWith(7, 'last_stand')
    const saved: GameState = {
      ...prev,
      wave: 8,
      status: 'wipe_exit',
      chapter: { started: 0, notice: { text: 'saved', kind: 'save', until: 60 } },
    }
    setConnection({ prevState: stand, serverState: saved, playerId: 'p1' })
    view.rerender(<App />)
    expect(startMusicSpy).toHaveBeenLastCalledWith(8, 'normal')
    expect(playSpy).toHaveBeenCalledWith('rescue')
  })

  it('keeps the last quick kill in the streak and plays the fanfare only with the title', () => {
    const alive = makeState({ wave: 1, tick: 80, players: { p1: makePlayer() } })
    const first = { ...alive, tick: 81, score: 10, players: { p1: makePlayer({ kills: 1 }) } }
    setConnection({ prevState: alive, serverState: first, playerId: 'p1' })
    navigateToRoom()
    const view = render(<App />)
    playSpy.mockClear()
    const hit: GameState = {
      ...first,
      players: { p1: makePlayer({ kills: 2 }) },
      wave: 2,
      status: 'wipe_exit',
      score: 20,
      tick: 84,
      wipeTicksRemaining: 45,
      finalHit: { id: 'last', x: 79, y: 10, tick: 84 },
    }
    setConnection({ prevState: first, serverState: hit, playerId: 'p1' })
    view.rerender(<App />)
    expect(playSpy.mock.calls).toEqual([
      ['final_hit', { panX: 0.1875 }],
      ['kill_streak_2', { panX: 0.375 }],
    ])
    playSpy.mockClear()
    setConnection({ prevState: hit, serverState: { ...hit, tick: 90, wipeTicksRemaining: 39 }, playerId: 'p1' })
    view.rerender(<App />)
    expect(playSpy).toHaveBeenCalledExactlyOnceWith('wave_complete')
  })

  it('keeps the music when the style changes, and stops it first when the match ends', () => {
    const playing = makeState({ players: { p1: makePlayer() } })
    setConnection({ serverState: playing, playerId: 'p1' })
    navigateToRoom()
    localStorage.setItem('vaders.artStyle', 'cel')
    const view = render(<App />)
    const choose = (style: string) =>
      act(() => {
        localStorage.setItem('vaders.artStyle', style)
        window.dispatchEvent(new StorageEvent('storage', { key: 'vaders.artStyle' }))
      })
    stopMusicSpy.mockClear()
    choose('classic')
    expect(setCelModeSpy).toHaveBeenLastCalledWith(false)
    expect(stopMusicSpy).not.toHaveBeenCalled()

    choose('cel')
    setCelModeSpy.mockClear()
    setConnection({ prevState: playing, serverState: { ...playing, status: 'game_over' }, playerId: 'p1' })
    view.rerender(<App />)
    expect(stopMusicSpy).toHaveBeenCalled()
    // Leaving Cel starts Classic's music if any is still playing.
    expect(stopMusicSpy.mock.invocationCallOrder[0]).toBeLessThan(setCelModeSpy.mock.invocationCallOrder[0])
  })

  it('passes the pace of a thinning fleet to the music', () => {
    const p1 = makePlayer()
    const full = makeState({ wave: 7, players: { p1 }, march: { fleet: 4 }, entities: [] })
    const alien = { kind: 'alien', type: 'crab', y: 5, row: 0, col: 0, points: 20, entering: false } as const
    const fleet = [1, 2, 3, 4].map((n) => ({ ...alien, id: `e_${n}`, x: n * 9, alive: true }))
    setConnection({ prevState: null, serverState: { ...full, entities: fleet }, playerId: 'p1' })
    navigateToRoom()
    const view = render(<App />)
    expect(setMusicRushSpy).toHaveBeenLastCalledWith(0)
    setConnection({ prevState: null, serverState: { ...full, entities: fleet.slice(2) }, playerId: 'p1' })
    view.rerender(<App />)
    expect(setMusicRushSpy).toHaveBeenLastCalledWith(0.25)
  })

  it('plays local shoot audio with panX≈0 when local player is centred (x=60)', () => {
    const player = makePlayer({ id: 'p1', x: 60 })
    setConnection({
      serverState: makeState({ players: { p1: player } }),
      playerId: 'p1',
      connected: true,
    })
    navigateToRoom()
    render(<App />)

    act(() => {
      dispatchKey(' ')
    })

    // Regression: the shoot protocol message still fires — audio is layered
    // on top, not a swap.
    expect(shootSpy).toHaveBeenCalledTimes(1)

    const shootCalls = playSpy.mock.calls.filter((c) => c[0] === 'shoot')
    expect(shootCalls).toHaveLength(1)
    const opts = shootCalls[0][1] as { panX?: number } | undefined
    expect(opts?.panX).toBeCloseTo(0, 5)
  })

  it('plays local shoot audio with panX≈-0.5 when player x=30 (left half)', () => {
    const player = makePlayer({ id: 'p1', x: 30 })
    setConnection({
      serverState: makeState({ players: { p1: player } }),
      playerId: 'p1',
      connected: true,
    })
    navigateToRoom()
    render(<App />)

    act(() => {
      dispatchKey(' ')
    })

    const shootCalls = playSpy.mock.calls.filter((c) => c[0] === 'shoot')
    expect(shootCalls).toHaveLength(1)
    const opts = shootCalls[0][1] as { panX?: number } | undefined
    expect(opts?.panX).toBeCloseTo(-0.5, 5)
  })

  it('plays local shoot audio with panX≈+0.5 when player x=90 (right half)', () => {
    const player = makePlayer({ id: 'p1', x: 90 })
    setConnection({
      serverState: makeState({ players: { p1: player } }),
      playerId: 'p1',
      connected: true,
    })
    navigateToRoom()
    render(<App />)

    act(() => {
      dispatchKey(' ')
    })

    const shootCalls = playSpy.mock.calls.filter((c) => c[0] === 'shoot')
    expect(shootCalls).toHaveLength(1)
    const opts = shootCalls[0][1] as { panX?: number } | undefined
    expect(opts?.panX).toBeCloseTo(0.5, 5)
  })

  it('clamps panX to [-1, +1] for extreme x positions', () => {
    // x=0 → (0/60)-1 = -1 ; x=120 → (120/60)-1 = +1. Both already on the
    // clamp boundary.
    const player = makePlayer({ id: 'p1', x: 0 })
    setConnection({
      serverState: makeState({ players: { p1: player } }),
      playerId: 'p1',
      connected: true,
    })
    navigateToRoom()
    render(<App />)

    act(() => {
      dispatchKey(' ')
    })

    const shootCalls = playSpy.mock.calls.filter((c) => c[0] === 'shoot')
    expect(shootCalls).toHaveLength(1)
    const opts = shootCalls[0][1] as { panX?: number } | undefined
    expect(opts?.panX).toBeGreaterThanOrEqual(-1)
    expect(opts?.panX).toBeLessThanOrEqual(1)
    expect(opts?.panX).toBeCloseTo(-1, 5)
  })

  it('does NOT play shoot audio when playerId is null', () => {
    // State exists but we don't know which slot is ours — pan would be
    // ambiguous, so skip the local audio entirely.
    setConnection({
      serverState: makeState({ players: {} }),
      playerId: null,
      connected: true,
    })
    navigateToRoom()
    render(<App />)

    act(() => {
      dispatchKey(' ')
    })

    // There is no gun to fire until the server has said which ship is ours.
    expect(shootSpy).not.toHaveBeenCalled()
    const shootCalls = playSpy.mock.calls.filter((c) => c[0] === 'shoot')
    expect(shootCalls).toHaveLength(0)
  })

  it('does NOT play shoot audio when pressing other mapped keys', () => {
    const player = makePlayer({ id: 'p1', x: 60 })
    setConnection({
      serverState: makeState({ players: { p1: player } }),
      playerId: 'p1',
      connected: true,
    })
    navigateToRoom()
    render(<App />)

    act(() => {
      dispatchKey('ArrowLeft')
      dispatchKey('ArrowRight')
      dispatchKey('x') // forfeit
    })

    const shootCalls = playSpy.mock.calls.filter((c) => c[0] === 'shoot')
    expect(shootCalls).toHaveLength(0)
    expect(shootSpy).not.toHaveBeenCalled()
  })

  describe('honest shoot sound (shot gate)', () => {
    function setup(status: GameState['status'] = 'playing', alive = true) {
      const player = makePlayer({ id: 'p1', x: 60, alive })
      setConnection({ serverState: makeState({ status, players: { p1: player } }), playerId: 'p1', connected: true })
      navigateToRoom()
      render(<App />)
    }
    const tap = () => {
      dispatchKey(' ')
      window.dispatchEvent(new KeyboardEvent('keyup', { key: ' ' }))
    }
    const shootSounds = () => playSpy.mock.calls.filter((c) => c[0] === 'shoot').length

    afterEach(() => {
      vi.useRealTimers()
    })

    it('stays silent for a press the server will drop (too early in the cooldown)', () => {
      vi.useFakeTimers()
      setup()
      act(() => {
        tap()
        vi.advanceTimersByTime(20)
        tap()
        vi.advanceTimersByTime(1000)
      })
      expect(shootSpy).toHaveBeenCalledTimes(2) // every press still reaches the server
      expect(shootSounds()).toBe(1)
    })

    it('plays a buffered shot when the cooldown ends, not on the press', () => {
      vi.useFakeTimers()
      setup()
      act(() => {
        tap()
        vi.advanceTimersByTime(150) // inside the last 4 ticks of the ~198ms cooldown
        tap()
      })
      expect(shootSounds()).toBe(1)
      act(() => {
        vi.advanceTimersByTime(60)
      })
      expect(shootSounds()).toBe(2)
    })

    it('stays silent when the game is not playing or the player is dead', () => {
      setup('countdown')
      act(() => dispatchKey(' '))
      expect(shootSounds()).toBe(0)
      cleanup()
      setup('playing', false)
      act(() => dispatchKey(' '))
      expect(shootSounds()).toBe(0)
    })
  })
})
