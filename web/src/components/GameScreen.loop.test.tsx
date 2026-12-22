import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { App } from '../App'
import { buildDrawCommands, executeDrawCommands, resetEffects, setReduceMotion } from '../renderer/canvasRenderer'
import { coopState } from '../testing/coopFixture'
import { waitForFonts } from '../typography'
import { DeviceGate } from './DeviceGate'
import { CANVAS_HEIGHT, CANVAS_WIDTH, GameScreen } from './GameScreen'

vi.mock('../renderer/canvasRenderer', () => ({
  buildDrawCommands: vi.fn(() => []),
  executeDrawCommands: vi.fn(),
  resetEffects: vi.fn(),
  setReduceMotion: vi.fn(),
}))
vi.mock('../typography', () => ({ waitForFonts: vi.fn() }))

const ctx = {} as CanvasRenderingContext2D
const pending = new Map<number, FrameRequestCallback>()
let now: number

beforeEach(() => {
  now = 0
  let nextId = 0
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  // Decorative menu canvases can mount briefly before a room link resolves.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    return this.dataset.testid === 'game-canvas' ? ctx : null
  })
  vi.mocked(waitForFonts).mockResolvedValue(undefined)
  vi.stubGlobal('innerWidth', CANVAS_WIDTH)
  vi.stubGlobal('innerHeight', CANVAS_HEIGHT)
  vi.stubGlobal(
    'requestAnimationFrame',
    vi.fn((callback: FrameRequestCallback) => {
      pending.set(nextId, callback)
      return nextId++
    }),
  )
  vi.stubGlobal(
    'cancelAnimationFrame',
    vi.fn((id: number) => pending.delete(id)),
  )
})

afterEach(() => {
  cleanup()
  pending.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

function runFrame(at: number) {
  expect(pending.size).toBe(1)
  const [[id, callback]] = pending
  pending.delete(id)
  now = at
  callback(now)
  expect(pending.size).toBe(1)
}

function resize(width: number, height: number) {
  vi.stubGlobal('innerWidth', width)
  vi.stubGlobal('innerHeight', height)
  act(() => {
    window.dispatchEvent(new Event('resize'))
  })
}

it('keeps the pending frame across syncs, player changes and resizes, with fresh draw inputs', async () => {
  // jsdom has no layout. Give the stage the space above a 36px shortcut row.
  vi.stubGlobal('innerHeight', CANVAS_HEIGHT + 36)
  vi.spyOn(HTMLDivElement.prototype, 'getBoundingClientRect').mockImplementation(
    () => new DOMRect(0, 0, window.innerWidth, window.innerHeight - 36),
  )
  const first = coopState(2, { tick: 10 })
  first.config.tickIntervalMs = 40
  const initial = vi.fn(() => first)
  const { rerender, unmount } = render(<GameScreen state={first} playerId={null} getRenderState={initial} />)
  await Promise.resolve()
  runFrame(10)
  expect(initial).toHaveBeenCalledWith(0.25, false)
  expect(buildDrawCommands).toHaveBeenLastCalledWith(first, null, null, 1, 0.25, 'classic')

  now = 15
  const predict = vi.fn(() => null)
  rerender(<GameScreen state={first} playerId="player-1" getRenderState={predict} />)
  resize(CANVAS_WIDTH, CANVAS_HEIGHT * 0.75 + 36)
  runFrame(20)
  expect(buildDrawCommands).toHaveBeenLastCalledWith(first, 'player-1', null, 0.75, 0.5, 'classic')
  runFrame(35)
  expect(buildDrawCommands).toHaveBeenLastCalledWith(first, 'player-1', null, 0.75, 0.875, 'classic')

  // Multiple updates can land between paints. Only the newest pair is drawn.
  const second = coopState(2, { tick: 11 })
  const third = coopState(2, { tick: 12 })
  third.config.tickIntervalMs = 20
  now = 40
  rerender(<GameScreen state={second} prevState={first} playerId="player-1" />)
  now = 45
  rerender(<GameScreen state={third} prevState={second} playerId="player-2" />)
  runFrame(50)
  expect(initial).toHaveBeenCalledTimes(1)
  expect(predict.mock.calls).toEqual([
    [0.5, false],
    [0.875, false],
  ])
  expect(buildDrawCommands).toHaveBeenLastCalledWith(third, 'player-2', second, 0.75, 0.25, 'classic')
  expect(executeDrawCommands).toHaveBeenLastCalledWith(ctx, [], third.tick, 0.75)
  expect(waitForFonts).toHaveBeenCalledTimes(1)
  expect(HTMLCanvasElement.prototype.getContext).toHaveBeenCalledTimes(1)
  expect(requestAnimationFrame).toHaveBeenCalledTimes(5)
  expect(cancelAnimationFrame).not.toHaveBeenCalled()
  expect(resetEffects).not.toHaveBeenCalled()
  unmount()
  expect(pending.size).toBe(0)
  expect(resetEffects).toHaveBeenCalledTimes(1)
})

it('shows key presses and releases through App on the next frame without another sync', async ({ onTestFinished }) => {
  let socket: TestSocket
  class TestSocket {
    static OPEN = 1
    readyState = TestSocket.OPEN
    onopen!: () => void
    onmessage!: (event: { data: string }) => void
    send = vi.fn()
    close = vi.fn()
    constructor() {
      socket = this
    }
  }
  vi.stubGlobal('WebSocket', TestSocket)
  window.history.replaceState(null, '', '/room/TESTCC')
  onTestFinished(() => window.history.replaceState(null, '', '/'))
  render(<App />)
  const state = coopState(2, { tick: 10 })
  state.config.tickIntervalMs = 50
  act(() => {
    socket.onopen()
    socket.onmessage({ data: JSON.stringify({ type: 'sync', state, playerId: 'player-1' }) })
  })
  await Promise.resolve()
  runFrame(10)
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
  runFrame(20)
  runFrame(70)
  window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight' }))
  runFrame(80)
  expect(vi.mocked(buildDrawCommands).mock.calls[0][5]).toBe('cel')
  const x = state.players['player-1'].x
  const predictedX = x + state.config.playerMoveSpeed
  expect(vi.mocked(buildDrawCommands).mock.calls.map(([frame, , , , t]) => [frame.players['player-1'].x, t])).toEqual([
    [x, 0.2],
    [predictedX, 0.4],
    [predictedX, 1],
    [x, 1],
  ])
})

it('keeps listening between paced paints and samples the newest state once without catching up', async () => {
  const screen = (tick: number) => <GameScreen state={coopState(2, { tick })} playerId="player-1" />
  const { rerender } = render(screen(10))
  await Promise.resolve()
  for (let t = 0; t <= 2000; t += 50) runFrame(t)
  vi.mocked(executeDrawCommands).mockClear()
  rerender(screen(11))
  runFrame(2017)
  expect(executeDrawCommands).not.toHaveBeenCalled()
  rerender(screen(12))
  runFrame(2033)
  expect(executeDrawCommands).toHaveBeenCalledExactlyOnceWith(ctx, [], 12, 1)
  expect(cancelAnimationFrame).not.toHaveBeenCalled()
})

it('waits for fonts once and ignores a late resolution after unmount', async () => {
  let ready!: () => void
  const fonts = new Promise<void>((resolve) => {
    ready = resolve
  })
  vi.mocked(waitForFonts).mockReturnValue(fonts)
  const { rerender, unmount } = render(<GameScreen state={coopState(2)} playerId={null} />)
  rerender(<GameScreen state={coopState(2)} playerId="player-1" />)
  await Promise.resolve()
  expect(waitForFonts).toHaveBeenCalledTimes(1)
  expect(pending.size).toBe(0)
  unmount()
  ready()
  await fonts
  expect(requestAnimationFrame).not.toHaveBeenCalled()
})

it('suspends while hidden or rotated and resumes once with the latest snapshot', async () => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(pointer: coarse)' || query === '(hover: none)',
  }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const screen = (tick: number) => (
    <DeviceGate>
      <GameScreen state={coopState(2, { tick })} playerId={null} />
    </DeviceGate>
  )
  const { rerender, unmount } = render(screen(1))
  await Promise.resolve()
  expect(pending.size).toBe(1)
  hidden.mockReturnValue(true)
  document.dispatchEvent(new Event('visibilitychange'))
  expect(cancelAnimationFrame).toHaveBeenCalledWith(0)
  expect(pending.size).toBe(0)
  hidden.mockReturnValue(false)
  document.dispatchEvent(new Event('visibilitychange'))
  runFrame(10)
  resize(390, 844)
  rerender(screen(2))
  document.dispatchEvent(new Event('visibilitychange'))
  await Promise.resolve()
  expect(pending.size).toBe(0)
  resize(844, 390)
  await Promise.resolve()
  runFrame(100)
  expect(executeDrawCommands).toHaveBeenLastCalledWith(ctx, [], 2, 1)
  expect(waitForFonts).toHaveBeenCalledTimes(1)
  expect(resetEffects).not.toHaveBeenCalled()
  unmount()
  document.dispatchEvent(new Event('visibilitychange'))
  expect(pending.size).toBe(0)
})

it('tracks reduced motion live without interrupting the loop and removes the listener', async () => {
  const query = Object.assign(new EventTarget(), { matches: true })
  vi.stubGlobal('matchMedia', () => query)
  const { unmount } = render(<GameScreen state={coopState(2)} playerId={null} />)
  await Promise.resolve()
  expect(setReduceMotion).toHaveBeenLastCalledWith(true)
  runFrame(10)
  query.matches = false
  query.dispatchEvent(new Event('change'))
  expect(setReduceMotion).toHaveBeenLastCalledWith(false)
  runFrame(20)
  expect(cancelAnimationFrame).not.toHaveBeenCalled()
  unmount()
  query.dispatchEvent(new Event('change'))
  expect(setReduceMotion).toHaveBeenCalledTimes(2)
})
