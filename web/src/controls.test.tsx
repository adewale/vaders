import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useGameConnection } from '../../client-core/src/connection/useGameConnection'
import type { GameState, Player } from '../../shared/types'
import { App } from './App'
import { bestStore } from './bests'
import { newMatch } from './workshop/game/room'

vi.mock('../../client-core/src/connection/useGameConnection', () => ({ useGameConnection: vi.fn() }))

const ME = 'bot-1'
const send = vi.fn()
const updateInput = vi.fn()
const shoot = vi.fn()
const showShot = vi.fn()
const down = (key: string, repeat = false) => fireEvent.keyDown(window, { key, repeat })
const up = (key: string) => fireEvent.keyUp(window, { key })

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  window.history.replaceState(null, '', '/room/TESTCC')
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
})
afterEach(() => {
  cleanup()
  window.history.replaceState(null, '', '/')
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

function play(crew = 1) {
  let state = newMatch({ wave: 1, crew, from: 'start' }, 7)
  let prevState: GameState | null = null
  let error: string | null = null
  const connect = () =>
    vi.mocked(useGameConnection).mockReturnValue({
      serverState: state,
      prevState,
      playerId: ME,
      connected: true,
      reconnecting: false,
      error,
      lastEvent: null,
      gameResult: null,
      send,
      updateInput,
      move: vi.fn(),
      shoot,
      showShot,
      getRenderState: () => null,
    })
  connect()
  const { rerender } = render(<App />)
  return {
    sync(over: Partial<GameState>, me: Partial<Player> = {}, problem: string | null = null) {
      prevState = state
      state = { ...state, ...over }
      state.players = { ...state.players }
      if (state.players[ME]) state.players[ME] = { ...state.players[ME], ...me }
      error = problem
      connect()
      rerender(<App />)
    },
  }
}
const pauses = () => send.mock.calls.filter(([m]) => m.type === 'pause').map(([m]) => m.on)

it('fires while Space is held and stops when it lifts', () => {
  play()
  down(' ')
  down(' ', true)
  expect(shoot).toHaveBeenCalledTimes(1)
  act(() => void vi.advanceTimersByTime(1000))
  expect(shoot).toHaveBeenCalledTimes(6)
  expect(showShot).toHaveBeenCalledTimes(6)
  up(' ')
  act(() => void vi.advanceTimersByTime(1000))
  expect(shoot).toHaveBeenCalledTimes(6)
})

it('keeps a held trigger and direction through a lost ship', () => {
  const { sync } = play()
  down(' ')
  down('ArrowLeft')
  sync({}, { alive: false })
  act(() => void vi.advanceTimersByTime(1000))
  expect(shoot).toHaveBeenCalledTimes(1)
  sync({}, { alive: true })
  expect(shoot).toHaveBeenCalledTimes(2)
  expect(updateInput.mock.calls).toEqual([[{ left: true, right: false }]])
})

it('steers with the newest key', () => {
  play()
  down('ArrowLeft')
  down('ArrowRight')
  expect(updateInput).toHaveBeenLastCalledWith({ left: false, right: true })
  up('ArrowRight')
  expect(updateInput).toHaveBeenLastCalledWith({ left: true, right: false })
})

it('stops a solo match with P and carries on with Resume', () => {
  const { sync } = play()
  down(' ')
  down('p')
  expect(pauses()).toEqual([true])
  sync({ paused: true })
  expect(document.activeElement).toBe(screen.getByTestId('resume'))
  act(() => void vi.advanceTimersByTime(1000))
  expect(shoot).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByTestId('resume'))
  expect(pauses()).toEqual([true, false])
  sync({ paused: undefined })
  expect(screen.queryByTestId('pause-overlay')).toBeNull()
})

it('stops when you look away, lets go of the keys, and waits for you to say when', () => {
  const { sync } = play()
  down('ArrowLeft')
  fireEvent.blur(window)
  expect(pauses()).toEqual([true])
  expect(updateInput).toHaveBeenLastCalledWith({ left: false, right: false })
  sync({ paused: true })
  fireEvent.focus(window)
  expect(pauses()).toEqual([true])
  expect(screen.getByTestId('pause-overlay')).toBeDefined()
})

it('stops behind the help screen', () => {
  const { sync } = play()
  down('?')
  sync({ paused: true })
  expect(pauses()).toEqual([true])
  expect(screen.queryByTestId('pause-overlay')).toBeNull()
  down('?')
  expect(screen.getByTestId('pause-overlay')).toBeDefined()
})

it('never claims to pause a team', () => {
  play(2)
  down('p')
  fireEvent.blur(window)
  expect(pauses()).toEqual([])
  expect(screen.queryByTestId('pause-overlay')).toBeNull()
})

it('names the last hit and keeps the best score', () => {
  const { sync } = play()
  bestStore.save({ solo: { score: 100, wave: 9 } })
  sync(
    { status: 'game_over', result: 'defeat', ending: 'lives', score: 4200, wave: 5 },
    { alive: false, lives: 0, lastHit: 'hunter', losses: { hunter: 1, shot: 2 } },
  )
  expect(screen.getByTestId('defeat-reason').textContent).toContain('Last ship lost to a Hunter.')
  expect(screen.getByTestId('best-score').textContent).toBe('New best score. Before: 100')
  expect(bestStore.load()).toEqual({ solo: { score: 4200, wave: 9 } })
})

it('says who left and what the server objects to, below the board', () => {
  const { sync } = play(3)
  const players = { ...newMatch({ wave: 1, crew: 3, from: 'start' }, 7).players }
  delete players['bot-2']
  sync({ players }, {}, 'Slow down.')
  const strip = document.querySelector('.game-status')!
  expect(strip.textContent).toContain('Nova left the game')
  expect(strip.textContent).toContain('Slow down.')
  act(() => void vi.advanceTimersByTime(5000))
  expect(strip.textContent?.trim()).toBe('')
})
