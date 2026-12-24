// Manual-only: bun test ./client/src/App.render-check.tsx
// This real-render check is intentionally outside Bun's automatic test glob
// because it adds native-render CPU/time compared with the old source checks.
// Which screen the TUI shows for each GameStatus, observed by rendering the
// real <App> in OpenTUI's headless test renderer and reading the character
// frame. Guards the "no flash" contract: during countdown and wipe_hold the
// game screen (border + HUD) must not be drawn, and an auto-started solo game
// must not show the lobby while waiting for the server.
//
// Doubles: the WebSocket hook (a fake that holds server state in React state,
// as the real hook does), the audio hook (it spawns system audio players;
// sound is not under test here), and, in the solo test only, global fetch
// (the room-creation request).

import { describe, test, expect, mock, afterEach, spyOn } from 'bun:test'
import { useEffect, useState } from 'react'
import { KeyEvent, parseKeypress } from '@opentui/core'
import { GAME_STATE_DEFAULTS } from '../../shared/state-defaults'
import { matchHighlight, waveBrief, waveTitle } from '../../shared/chapter'
import { createTeamStats } from '../../shared/team'
import type { ClientMessage, GameState, GameStatus, Player, ServerEvent } from '../../shared/types'
import { DissolveSystem } from './animation/dissolve'
import { composeDigits } from './digitFont'
import { supportsBraille } from './terminal'

let initialState: GameState | null = null
let pushState: ((s: GameState, event?: ServerEvent) => void) | null = null
const sent: ClientMessage[] = []
const shot = mock(() => {})
const move = mock(() => {})
const disconnected = mock(() => {})

mock.module('./hooks/useGameConnection', () => ({
  useGameConnection: () => {
    const [state, setState] = useState<GameState | null>(initialState)
    const [prevState, setPrevState] = useState<GameState | null>(null)
    const [lastEvent, setLastEvent] = useState<ServerEvent | null>(null)
    useEffect(
      () => () => {
        disconnected()
      },
      [],
    )
    pushState = (next, event) => {
      setPrevState(state)
      if (event) setLastEvent(event)
      setState(next)
    }
    return {
      getRenderState: (progress?: number) => {
        // Terminal cells use the completed step. Only the canvas samples
        // fractional local steering between packets.
        expect(progress).toBe(1)
        return state
      },
      prevState,
      playerId: 'p1',
      connected: true,
      reconnecting: false,
      error: null,
      lastEvent,
      send: (msg: ClientMessage) => sent.push(msg),
      updateInput: () => {},
      move,
      shoot: shot,
    }
  },
}))

mock.module('./hooks/useGameAudio', () => ({
  useGameAudio: () => {},
  playShootSound: () => {},
  playMenuNavigateSound: () => {},
  playMenuSelectSound: () => {},
}))

// @opentui/react/test-utils bundles its own copy of the renderer context, so
// App's useRenderer() cannot see it. Mount with the same createRoot App uses.
const { createTestRenderer } = await import('@opentui/core/testing')
const { createRoot } = await import('@opentui/react')
const { act } = await import('react')
const { App } = await import('./App')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const alice: Player = {
  id: 'p1',
  name: 'Alice',
  x: 60,
  slot: 1,
  color: 'cyan',
  lastShotTick: 0,
  alive: true,
  lives: 3,
  respawnAtTick: null,
  invulnerableUntilTick: null,
  kills: 0,
  inputState: { left: false, right: false },
}

function stateFor(status: GameStatus): GameState {
  return {
    ...GAME_STATE_DEFAULTS,
    roomCode: 'TEST01',
    status,
    countdownRemaining: status === 'countdown' ? 3 : null,
    wipeWaveNumber: status.startsWith('wipe_') ? 2 : null,
    players: { p1: alice },
  }
}

let teardown: (() => void) | null = null
afterEach(() => {
  teardown?.()
  teardown = null
  initialState = null
  pushState = null
  sent.length = 0
  shot.mockClear()
  move.mockClear()
  disconnected.mockClear()
})

async function mountApp(props: { roomCode?: string; solo?: boolean }) {
  // Drive frames explicitly inside act, including during the idle seat countdown.
  const setup = await createTestRenderer({ width: 120, height: 36, targetFps: 1, maxFps: 1 })
  setup.renderer.pause()
  const root = createRoot(setup.renderer)
  act(() => {
    root.render(<App playerName="Alice" matchmake={false} solo={false} {...props} />)
  })
  teardown = () => {
    act(() => root.unmount())
    setup.renderer.destroy()
  }
  // Let App's effects run (room URL, fetch promise chains) and paint.
  const frame = async () => {
    await act(async () => {
      for (let i = 0; i < 3; i++) await new Promise((resolve) => setTimeout(resolve, 0))
    })
    await act(() => setup.renderOnce())
    return setup.captureCharFrame()
  }
  const press = (key: string) => act(() => setup.mockInput.pressKey(key))
  const repeat = (key: string) =>
    act(() => {
      setup.renderer.keyInput.emit('keypress', new KeyEvent({ ...parseKeypress(key)!, repeated: true }))
    })
  const sync = (state: GameState, event?: ServerEvent) => act(() => pushState?.(state, event))
  return { frame, press, repeat, sync, renderer: setup.renderer }
}

// Text each screen prints (from the components), used as the screen's marker.
const LOBBY = 'Room: TEST01'
const COUNTDOWN = 'GET READY!'
const WAVE_BANNER = '  WAVE  ' // Standalone banner, distinct from WAVE:n and WAVE CLEARED!
const GAME_HUD = 'SPACE Shoot'
const GAME_OVER = 'Final Score:'
const MARKERS = [LOBBY, COUNTDOWN, WAVE_BANNER, GAME_HUD, GAME_OVER]

const EXPECTED_SCREEN: Record<GameStatus, string> = {
  waiting: LOBBY,
  countdown: COUNTDOWN,
  wipe_hold: WAVE_BANNER,
  wipe_exit: GAME_HUD,
  wipe_reveal: GAME_HUD,
  playing: GAME_HUD,
  game_over: GAME_OVER,
}

function screensShown(frame: string): string[] {
  return MARKERS.filter((m) => frame.includes(m))
}

describe('TUI App renders one screen per GameStatus', () => {
  for (const [status, marker] of Object.entries(EXPECTED_SCREEN) as [GameStatus, string][]) {
    test(`${status} shows only its own screen`, async () => {
      initialState = stateFor(status)
      const app = await mountApp({ roomCode: 'TEST01' })
      expect(screensShown(await app.frame())).toEqual([marker])
    })
  }

  test('countdown shows the remaining seconds', async () => {
    initialState = stateFor('countdown')
    const app = await mountApp({ roomCode: 'TEST01' })
    const lines = (await app.frame()).split('\n').map((l) => l.trim())
    const nextText = lines.slice(lines.indexOf(COUNTDOWN) + 1).find(Boolean)
    expect(nextText).toBe('3')
  })

  test('the wave card keeps the chapter title and hint clear of the digits and border', async () => {
    initialState = stateFor('wipe_hold')
    const app = await mountApp({ roomCode: 'TEST01' })
    for (const wave of [1, 2, 3, 4, 5, 6, 7, 8, 17]) {
      app.sync({ ...initialState, wipeWaveNumber: wave })
      const frame = await app.frame()
      checkAscii(frame)
      expect(frame).toContain(WAVE_BANNER)
      const lines = frame.split('\n')
      const firstDigitRow = lines.findIndex((line) => line.includes(WAVE_BANNER)) + 2
      const digits = composeDigits(wave, !supportsBraille())
      for (const [i, row] of digits.text.split('\n').entries()) {
        expect(lines[firstDigitRow + i]).toContain(row.trim())
      }
      expect(frame).toContain(` ${waveTitle(wave)} `)
      expect(frame).toContain(` ${waveBrief(wave)} `)
      expect(frame).not.toContain(GAME_HUD)
    }
  })
})

describe('TUI App status transitions never flash the game screen early', () => {
  async function trace(statuses: GameStatus[]): Promise<string[][]> {
    initialState = stateFor(statuses[0])
    const app = await mountApp({ roomCode: 'TEST01' })
    const shown = [screensShown(await app.frame())]
    for (const status of statuses.slice(1)) {
      act(() => pushState?.(stateFor(status)))
      shown.push(screensShown(await app.frame()))
    }
    return shown
  }

  test('co-op start: lobby → countdown → wave banner → game', async () => {
    expect(await trace(['waiting', 'countdown', 'wipe_hold', 'wipe_reveal', 'playing'])).toEqual([
      [LOBBY],
      [COUNTDOWN],
      [WAVE_BANNER],
      [GAME_HUD],
      [GAME_HUD],
    ])
  })

  test('next wave: game → (iris closes in game) → wave banner → game', async () => {
    expect(await trace(['playing', 'wipe_exit', 'wipe_hold', 'wipe_reveal', 'playing'])).toEqual([
      [GAME_HUD],
      [GAME_HUD],
      [WAVE_BANNER],
      [GAME_HUD],
      [GAME_HUD],
    ])
  })
})

describe('TUI App solo start', () => {
  const realFetch = globalThis.fetch
  afterEach(() => {
    globalThis.fetch = realFetch
  })

  test('shows "Starting game..." instead of the lobby and asks the server to start', async () => {
    globalThis.fetch = (async () => Response.json({ roomCode: 'TEST01' })) as unknown as typeof fetch
    initialState = stateFor('waiting')
    const app = await mountApp({ solo: true })
    const frame = await app.frame()
    expect(frame).toContain('Starting game...')
    expect(screensShown(frame)).toEqual([])
    expect(sent).toEqual([{ type: 'start_solo' }])
  })
})

function teamGame(status: GameStatus): GameState {
  return {
    ...stateFor(status),
    mode: 'coop',
    players: {
      p1: alice,
      p2: { ...alice, id: 'p2', name: 'Ben', slot: 2, x: 30, kills: 17 },
      p3: { ...alice, id: 'p3', name: 'Cam', slot: 3, x: 90 },
      p4: { ...alice, id: 'p4', name: 'Donna', slot: 4, x: 116 },
    },
    teamStats: { ...createTeamStats(), shotsFired: 50, hits: 20, perfectWaves: 2, lastPlayerSaves: 1 },
  }
}

function checkAscii(frame: string) {
  if (process.env.VADERS_ASCII === '1') expect(frame).not.toMatch(/[^ -~\n]/)
}

describe('TUI multiplayer navigation at 120x36', () => {
  test('capture and rescue do not flash the damage border or explode the missing ship', async () => {
    const game = teamGame('playing')
    initialState = game
    const app = await mountApp({ roomCode: game.roomCode })
    const spawn = spyOn(DissolveSystem.prototype, 'spawn')
    const borderRed = () => app.renderer.currentRenderBuffer.buffers.fg[4 * (120 + 1)]
    try {
      await app.frame()
      const normal = borderRed()
      const sync = async (tick: number, player: Player) => {
        // Include a stale event to exercise the shrapnel guard independently of life loss.
        app.sync(
          { ...game, tick, players: { ...game.players, p1: player } },
          { type: 'event', name: 'player_died', data: { playerId: 'p1' } },
        )
        await app.frame()
      }
      await sync(1, { ...alice, alive: false, captured: true })
      expect(borderRed()).toBe(normal)
      await sync(2, { ...alice, alive: false, rescueY: 30, respawnAtTick: 3 })
      expect(borderRed()).toBe(normal)
      expect(spawn).not.toHaveBeenCalled()
      app.sync({ ...game, tick: 3 })
      await sync(4, { ...alice, alive: false, lives: alice.lives - 1, respawnAtTick: 34 })
      expect(borderRed()).toBeGreaterThan(normal)
      expect(spawn).toHaveBeenCalledTimes(1)
    } finally {
      spawn.mockRestore()
    }
  })

  test('four personal highlights stay with their ranked players and leave room for rematch controls', async () => {
    const results = teamGame('game_over')
    const { p1, p2, p3, p4 } = results.players
    p1.savedWave = 7
    p2.rescues = 2
    p3.interceptions = 3
    p4.shots = 12
    p4.hits = 9
    p4.rejoinUntil = Date.now() + 30_000
    initialState = results
    const app = await mountApp({ roomCode: results.roomCode })
    const frame = await app.frame()
    checkAscii(frame)
    const lines = frame.split('\n')
    for (const p of Object.values(results.players)) {
      const rank = lines.findIndex((line) => line.includes(`P${p.slot} ${p.name}`))
      expect(lines[rank]).toContain(`${p.kills} kills`)
      expect(matchHighlight(p)).toBeTruthy()
      expect(lines[rank + 1]).toContain(matchHighlight(p))
    }
    expect(frame).toContain('TEAM ACCURACY 40%')
    expect(frame).toContain('Seats reserved: P4')
    expect(frame).toContain('> [R] Vote for Rematch')
    expect(frame).toContain('Enter Select')
  })

  test('R and menu actions vote and withdraw in place until the server returns the team unready', async () => {
    const results = teamGame('game_over')
    initialState = { ...results, readyPlayerIds: ['p2'] }
    const app = await mountApp({ roomCode: results.roomCode })
    const scores = await app.frame()
    checkAscii(scores)
    expect(scores).toContain('TEAM ACCURACY 40% | PERFECT 2 | SAVES 1')
    expect(scores).toMatch(/P2 Ben.*17 kills/)
    expect(scores).toContain('Rematch votes: 1/4')
    expect(scores).toContain('> [R] Vote for Rematch')
    app.repeat('r')
    expect(sent).toEqual([])
    app.press('r')
    expect(sent).toEqual([{ type: 'rematch', want: true }])
    app.sync({ ...results, readyPlayerIds: ['p1', 'p2'] })
    const voted = await app.frame()
    expect(voted).toContain('Rematch votes: 2/4')
    expect(voted).toContain('> [R] Withdraw Vote')
    app.press('RETURN')
    expect(sent.at(-1)).toEqual({ type: 'rematch', want: false })
    app.sync(results)
    app.press(' ')
    expect(sent.at(-1)).toEqual({ type: 'rematch', want: true })
    expect(await app.frame()).toContain(GAME_OVER)
    app.sync({ ...teamGame('waiting'), teamStats: undefined })
    const lobby = await app.frame()
    checkAscii(lobby)
    expect(lobby).toContain('Room: TEST01')
    expect(lobby).toContain('0/4 ready')
    expect(lobby).toContain('> Ready Up')
    expect(lobby).not.toContain('Rematch')
    expect(sent).toHaveLength(3)
    expect(disconnected).not.toHaveBeenCalled()
    app.press('RETURN')
    expect(sent.at(-1)).toEqual({ type: 'ready' })
    app.press('l')
    expect(await app.frame()).toContain('CREATE ROOM')
    expect(disconnected).toHaveBeenCalledTimes(1)
  })

  test('seat countdown ticks on idle results, keeps reserved members in total and clears on rejoin', async () => {
    const game = teamGame('playing')
    const now = Date.now()
    const clock = spyOn(Date, 'now').mockReturnValue(now)
    try {
      game.players.p2.rejoinUntil = now + 78_000
      game.players.p3.rejoinUntil = now + 45_000
      initialState = game
      const app = await mountApp({ roomCode: game.roomCode })
      const playing = await app.frame()
      checkAscii(playing)
      expect(playing.split('\n')[1]).toMatch(/Seats reserved: P2 78s [·|] P3 45s/)
      expect(playing.split('\n')[35]).toContain('X Menu ? Help Q Quit')
      app.sync({ ...teamGame('game_over'), readyPlayerIds: ['p1', 'p2'] })
      expect(await app.frame()).toContain('Rematch votes: 2/4')
      // On a new disconnect the server withdraws the vote but holds the seat.
      app.sync({ ...game, status: 'game_over', readyPlayerIds: ['p1'] })
      const results = await app.frame()
      checkAscii(results)
      expect(results).toContain('Rematch votes: 1/4')
      expect(results).toContain('Reserved seats count too.')
      expect(results).toContain('Seats reserved: P2 78s')
      clock.mockReturnValue(now + 1000)
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 550))
      })
      expect(await app.frame()).toContain('Seats reserved: P2 77s')
      app.sync(teamGame('game_over'))
      expect(await app.frame()).not.toContain('Seats reserved')
    } finally {
      clock.mockRestore()
    }
  })

  test('X and repeats cannot end the game, Enter and Esc cancel, only Y confirms, including across waves', async () => {
    initialState = teamGame('playing')
    const app = await mountApp({ roomCode: 'TEST01' })
    await app.frame()
    app.repeat('x')
    expect(await app.frame()).not.toContain('End game for everyone?')
    app.press('x')
    const prompt = await app.frame()
    checkAscii(prompt)
    expect(prompt.split('\n')[35]).toMatch(/End game for everyone\?.*Cancel.*Leave to main menu.*Quit.*Yes/)
    app.press('x')
    app.repeat('y')
    app.press(' ')
    app.press('ARROW_LEFT')
    expect(shot).not.toHaveBeenCalled()
    expect(move).not.toHaveBeenCalled()
    app.press('RETURN')
    expect(await app.frame()).not.toContain('End game for everyone?')
    app.press('x')
    app.press('ESCAPE')
    // OpenTUI waits 5ms to distinguish a standalone Escape from an escape sequence.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 15))
    })
    expect(await app.frame()).not.toContain('End game for everyone?')
    expect(sent).toEqual([])
    app.press('x')
    for (const status of ['wipe_exit', 'wipe_hold', 'wipe_reveal'] as const) {
      app.sync(teamGame(status))
      expect(await app.frame()).toContain('End game for everyone?')
    }
    app.press('y')
    app.press('y')
    expect(sent).toEqual([{ type: 'forfeit', confirmTeam: true }])
  })

  test('the last teammate gets the confirmation and can leave personally without ending the game', async () => {
    initialState = { ...stateFor('playing'), teamStats: createTeamStats() }
    const app = await mountApp({ roomCode: 'TEST01' })
    await app.frame()
    app.press('x')
    expect(await app.frame()).toContain('End game for everyone?')
    app.press('l')
    const launch = await app.frame()
    checkAscii(launch)
    expect(launch).toContain('CREATE ROOM')
    expect(disconnected).toHaveBeenCalledTimes(1)
    expect(sent).toEqual([])
  })

  test('last teammate can still vote, navigate to Leave and return to main menu', async () => {
    initialState = { ...stateFor('game_over'), teamStats: createTeamStats() }
    const app = await mountApp({ roomCode: 'TEST01' })
    expect(await app.frame()).toContain('Rematch votes: 0/1')
    app.press('r')
    app.press('ARROW_DOWN')
    expect(await app.frame()).toContain('> [M] Leave to Main Menu')
    app.press('RETURN')
    expect(await app.frame()).toContain('SOLO GAME')
    expect(sent).toEqual([{ type: 'rematch', want: true }])
  })

  for (const shortcut of [false, true]) {
    test(`explicit quit by ${shortcut ? 'Q' : 'menu'} disconnects first and never forfeits`, async () => {
      initialState = teamGame(shortcut ? 'playing' : 'game_over')
      const app = await mountApp({ roomCode: 'TEST01' })
      await app.frame()
      const destroy = spyOn(app.renderer, 'destroy').mockImplementation(() => {})
      let closedBeforeExit = false
      const exit = spyOn(process, 'exit').mockImplementation(() => {
        closedBeforeExit = disconnected.mock.calls.length === 1
        return undefined as never
      })
      try {
        if (shortcut) {
          app.press('x')
          app.press('q')
        } else {
          app.press('ARROW_UP')
          expect(await app.frame()).toContain('> [Q] Quit')
          app.press('RETURN')
        }
        expect(exit).toHaveBeenCalledWith(0)
        expect(closedBeforeExit).toBe(true)
        expect(destroy).toHaveBeenCalled()
        expect(sent).toEqual([])
      } finally {
        exit.mockRestore()
        destroy.mockRestore()
      }
    })
  }

  test('solo X remains immediate and retry requests a fresh solo room', async () => {
    initialState = stateFor('playing')
    const app = await mountApp({ roomCode: 'TEST01' })
    await app.frame()
    app.press('x')
    expect(sent).toEqual([{ type: 'forfeit' }])
    app.sync(stateFor('game_over'))
    expect(await app.frame()).toContain('> [R] Play Again')
    const original = globalThis.fetch
    const createRoom = mock(async () => Response.json({ roomCode: 'TEST02' }))
    try {
      globalThis.fetch = createRoom as unknown as typeof fetch
      initialState = stateFor('waiting')
      app.press('r')
      expect(await app.frame()).toContain('Starting game...')
      expect(createRoom).toHaveBeenCalledTimes(1)
      expect(sent.at(-1)).toEqual({ type: 'start_solo' })
    } finally {
      globalThis.fetch = original
    }
  })
})
