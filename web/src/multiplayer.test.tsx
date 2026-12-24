import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useGameConnection } from '../../client-core/src/connection/useGameConnection'
import { createTeamStats } from '../../shared/team'
import type { GameState } from '../../shared/types'
import { App } from './App'
import * as rooms from './api/roomApi'
import { DeviceGate } from './components/DeviceGate'
import { coopPlayer, coopState } from './testing/coopFixture'

vi.mock('../../client-core/src/connection/useGameConnection', () => ({ useGameConnection: vi.fn() }))

const send = vi.fn()
const shoot = vi.fn()
const updateInput = vi.fn()
const solo = () => coopState(2, { mode: 'solo', players: { 'player-1': coopPlayer(1) } })
const results = () => coopState(2, { status: 'game_over', result: 'defeat', teamStats: createTeamStats() })
const key = (key: string, repeat = false) => fireEvent.keyDown(window, { key, repeat })
const click = (id: string) => fireEvent.click(screen.getByTestId(id))

beforeEach(() => {
  window.history.replaceState(null, '', '/room/TESTCC')
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})

afterEach(() => {
  cleanup()
  window.history.replaceState(null, '', '/')
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

function mount(state: GameState, touch = false) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: touch && (query === '(pointer: coarse)' || query === '(hover: none)'),
  }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  const connection = {
    serverState: state,
    prevState: null,
    playerId: 'player-1',
    connected: true,
    reconnecting: false,
    error: null,
    lastEvent: null,
    gameResult: null,
    send,
    updateInput,
    move: vi.fn(),
    shoot,
    showShot: vi.fn(),
    getRenderState: () => null,
  }
  vi.mocked(useGameConnection).mockReturnValue(connection)
  const app = () => (
    <DeviceGate>
      <App />
    </DeviceGate>
  )
  const { rerender } = render(app())
  return (next: GameState) => {
    vi.mocked(useGameConnection).mockReturnValue({ ...connection, serverState: next, prevState: state })
    state = next
    rerender(app())
  }
}

it('requires a single explicit team confirmation, releases movement and isolates the dialog across syncs', () => {
  const sync = mount(coopState(2))
  key('ArrowLeft')
  key('x')
  expect(screen.getByRole('dialog', { name: 'End game for everyone?' })).toBe(screen.getByTestId('forfeit-dialog'))
  expect(updateInput).toHaveBeenLastCalledWith({ left: false, right: false })
  sync(coopState(2, { tick: 3 }))
  expect(document.activeElement).toBe(screen.getByTestId('cancel-forfeit'))
  key('X', true)
  key('X')
  key(' ')
  key('?')
  expect(screen.queryByTestId('controls-cheatsheet')).toBeNull()
  expect(shoot).not.toHaveBeenCalled()
  key('Escape')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(location.pathname).toBe('/room/TESTCC')
  expect(send).not.toHaveBeenCalled()
  key('X')
  click('confirm-forfeit')
  key('x')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(send.mock.calls).toEqual([[{ type: 'forfeit', confirmTeam: true }]])
})

it('keeps the team prompt for the last teammate and lets them leave personally', () => {
  mount({ ...solo(), teamStats: createTeamStats(), status: 'wipe_hold' })
  key('x')
  click('leave-game')
  expect(location.pathname).toBe('/')
  expect(send).not.toHaveBeenCalled()
})

it('drops the confirmation when someone else ends the game and never leaks it into the next round', () => {
  const sync = mount(coopState(2))
  key('x')
  sync(results())
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(screen.getByTestId('game-over-headline'))
  sync(coopState(2, { status: 'waiting' }))
  sync(coopState(2))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(send).not.toHaveBeenCalled()
  key('x')
  expect(screen.getByRole('dialog')).toBeDefined()
})

it('offers the same safe choices from the touch menu', () => {
  mount(coopState(2), true)
  fireEvent.click(screen.getByRole('button', { name: 'Menu' }))
  const forfeit = screen.getByRole('button', { name: 'Forfeit for all' })
  fireEvent.click(forfeit)
  click('cancel-forfeit')
  expect(send).not.toHaveBeenCalled()
  fireEvent.click(forfeit)
  click('confirm-forfeit')
  expect(send.mock.calls).toEqual([[{ type: 'forfeit', confirmTeam: true }]])
})

it('keeps solo forfeit immediate and starts a new solo room on Play Again', async () => {
  const retry = vi
    .spyOn(rooms, 'createSoloRoom')
    .mockResolvedValue({ roomCode: 'SOLO01', wsUrl: 'ws://localhost/room/SOLO01/ws' })
  const sync = mount(solo())
  key('x')
  expect(send.mock.calls).toEqual([[{ type: 'forfeit' }]])
  sync({ ...solo(), status: 'game_over' })
  expect(screen.getByTestId('replay-button').textContent).toBe('Play Again')
  expect(screen.queryByTestId('rematch-button')).toBeNull()
  expect(screen.queryByTestId('team-summary')).toBeNull()
  await act(async () => {
    click('replay-button')
  })
  expect(retry).toHaveBeenCalledTimes(1)
  expect(send).toHaveBeenCalledTimes(1)
})

it('offers solo replay on co-op results from a Worker predating rematch votes', async () => {
  const retry = vi
    .spyOn(rooms, 'createSoloRoom')
    .mockResolvedValue({ roomCode: 'SOLO01', wsUrl: 'ws://localhost/room/SOLO01/ws' })
  mount({ ...results(), teamStats: undefined })
  expect(screen.queryByTestId('rematch-button')).toBeNull()
  expect(screen.getByTestId('replay-button').textContent).toBe('Play Solo')
  await act(async () => {
    key('r')
  })
  expect(retry).toHaveBeenCalledTimes(1)
  expect(send).not.toHaveBeenCalled()
})

it.each([false, true])('votes and withdraws on scores until a same-room unready lobby sync (touch %s)', (touch) => {
  const state = results()
  const sync = mount(state, touch)
  expect(screen.getByTestId('rematch-votes').textContent).toBe('Rematch votes 0/2')
  expect(screen.getByTestId('rematch-button').textContent).toBe('Rematch')
  click('rematch-button')
  expect(send).toHaveBeenLastCalledWith({ type: 'rematch', want: true })
  sync({ ...state, readyPlayerIds: ['player-1'] })
  expect(screen.getByTestId('rematch-votes').textContent).toBe('Rematch votes 1/2')
  expect(screen.getByTestId('rematch-button').textContent).toBe('Withdraw vote')
  click('rematch-button')
  expect(send).toHaveBeenLastCalledWith({ type: 'rematch', want: false })
  sync({ ...state, readyPlayerIds: ['player-2'] })
  expect(screen.getByTestId('leaderboard')).toBeDefined()
  expect(screen.queryByTestId('replay-button')).toBeNull()
  key('r')
  key('r', true)
  expect(send).toHaveBeenCalledTimes(3)
  expect(send).toHaveBeenLastCalledWith({ type: 'rematch', want: true })
  sync(coopState(2, { status: 'waiting' }))
  expect(location.pathname).toBe('/room/TESTCC')
  expect(screen.getByTestId('lobby-ready-ticker').textContent).toContain('0/2 ready')
  expect(send).toHaveBeenCalledTimes(3)
})

it('counts reserved seats but removes their votes, even while the results have no network updates', () => {
  vi.useFakeTimers()
  const state = results()
  const sync = mount({ ...state, readyPlayerIds: ['player-2'] })
  expect(screen.getByTestId('rematch-votes').textContent).toBe('Rematch votes 1/2')
  const reserved = coopPlayer(2, { rejoinUntil: Date.now() + 80_000 })
  sync({ ...state, players: { ...state.players, 'player-2': reserved } })
  expect(screen.getByTestId('rematch-votes').textContent).toBe('Rematch votes 0/2')
  expect(screen.getByTestId('reserved-seats').textContent).toContain('P2 80s')
  act(() => {
    vi.advanceTimersByTime(2000)
  })
  expect(screen.getByRole('timer').textContent).toBe('P2 78s')
  sync(state)
  expect(screen.queryByTestId('reserved-seats')).toBeNull()
  expect(screen.getByTestId('rematch-votes').textContent).toBe('Rematch votes 0/2')
  sync({ ...state, readyPlayerIds: ['player-1'], players: { ...state.players, 'player-2': reserved } })
  expect(screen.getByTestId('rematch-votes').textContent).toBe('Rematch votes 1/2')
  click('rematch-button')
  expect(send).toHaveBeenCalledWith({ type: 'rematch', want: false })
  sync({ ...state, players: { ...state.players, 'player-2': reserved } })
  act(() => {
    vi.advanceTimersByTime(78_000)
  })
  expect(screen.queryByTestId('reserved-seats')).toBeNull()
  sync({ ...solo(), status: 'game_over', teamStats: createTeamStats() })
  expect(screen.getByTestId('rematch-votes').textContent).toBe('Rematch votes 0/1')
  key('Enter')
  expect(send).toHaveBeenCalledWith({ type: 'rematch', want: true })
})

it('counts down in the lobby, where Enter can still call it off, and opens the board with the first wave', () => {
  const sync = mount(
    coopState(2, { status: 'countdown', countdownRemaining: 3, readyPlayerIds: ['player-1', 'player-2'] }),
  )
  expect(screen.getByTestId('lobby-ready-ticker').textContent).toBe('Starting in 3…')
  expect(screen.queryByTestId('game-canvas')).toBeNull()
  key('Enter')
  expect(send).toHaveBeenCalledExactlyOnceWith({ type: 'unready' })
  sync(coopState(2, { status: 'wipe_hold' }))
  expect(screen.getByTestId('game-canvas')).toBeTruthy()
})

it('scopes X to sharing on scores and lets help and focused buttons consume their own keys', () => {
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  const sync = mount(coopState(2, { status: 'countdown' }))
  key('x')
  expect(screen.queryByRole('dialog')).toBeNull()
  sync(results())
  key('?')
  key('x')
  key('Escape')
  expect(open).not.toHaveBeenCalled()
  expect(location.pathname).toBe('/room/TESTCC')
  key('x')
  key('x', true)
  expect(open).toHaveBeenCalledTimes(1)
  const button = screen.getByTestId('quit-button')
  expect(fireEvent.keyDown(button, { key: 'Enter' })).toBe(true)
  expect(fireEvent.keyDown(button, { key: ' ' })).toBe(true)
  expect(shoot).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})

it('shows teammate timers in play, announces the wave award only on clear and displays team results', () => {
  const teamStats = { ...createTeamStats(), perfectWaves: 1, lastPlayerSaves: 2, shotsFired: 10, hits: 6 }
  const state = coopState(2, { teamStats, wave: 2 })
  const sync = mount(
    { ...state, players: { ...state.players, 'player-2': coopPlayer(2, { rejoinUntil: Date.now() + 80_000 }) } },
    true,
  )
  expect(screen.getByTestId('reserved-seats').textContent).toContain('Seats reserved P2')
  sync({ ...state, status: 'wipe_exit', teamStats: { ...teamStats, lastAward: { kind: 'perfect', wave: 1 } } })
  expect(screen.queryByTestId('reserved-seats')).toBeNull()
  expect(screen.getByTestId('wave-award').textContent).toBe('PERFECT WAVE!')
  sync({ ...state, status: 'wipe_hold' })
  expect(screen.queryByTestId('wave-award')).toBeNull()
  sync({ ...state, status: 'game_over' })
  expect(screen.getByTestId('team-summary').textContent).toMatch(/60%.*PERFECT 1.*SAVES 2/)
})
