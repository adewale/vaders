import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, screen, cleanup, act } from '@testing-library/react'
import { DeviceGate } from './DeviceGate'

function viewport(width: number, height: number, coarse = true, hover = false) {
  vi.stubGlobal('innerWidth', width)
  vi.stubGlobal('innerHeight', height)
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(pointer: coarse)' ? coarse : query === '(hover: none)' && !hover,
  }))
  act(() => {
    window.dispatchEvent(new Event('resize'))
  })
}

function renderGame() {
  render(
    <DeviceGate>
      <div data-testid="game">Playing</div>
    </DeviceGate>,
  )
}

describe('DeviceGate', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('keeps the desktop width boundary and keyboard layout on hybrids', () => {
    viewport(599, 800, false, true)
    renderGame()
    expect(screen.queryByTestId('game')).toBeNull()
    viewport(600, 800, true, true)
    expect(screen.getByTestId('game').closest('.touch-layout')).toBeNull()
    expect(screen.queryByTestId('device-prompt')).toBeNull()
  })

  it('defers the initial join in portrait and keeps a live room mounted across rotation', () => {
    viewport(390, 844)
    renderGame()
    expect(screen.getByTestId('device-prompt').textContent).toMatch(/Rotate/)
    expect(screen.queryByTestId('game')).toBeNull()
    viewport(844, 390)
    const game = screen.getByTestId('game')
    expect(game.closest('.touch-layout')).toBeTruthy()
    viewport(390, 844)
    expect(game.parentElement?.style.display).toBe('none')
    viewport(844, 390)
    expect(screen.getByTestId('game')).toBe(game)
    expect(screen.queryByTestId('device-prompt')).toBeNull()
  })

  it('keeps Join tappable between the keyboard shrinking the viewport and the next resize', () => {
    viewport(844, 390)
    render(
      <DeviceGate>
        <input aria-label="Room code" />
        <button type="button">Join</button>
      </DeviceGate>,
    )
    const code = screen.getByLabelText('Room code')
    code.focus()
    viewport(844, 180)
    expect(screen.queryByTestId('device-prompt')).toBeNull()
    act(() => code.blur())
    expect(screen.getByRole('button', { name: 'Join' })).toBeDefined()
    viewport(844, 390)
    expect(screen.queryByTestId('device-prompt')).toBeNull()
  })

  it('explains small landscape windows and supports short phone screens', () => {
    viewport(600, 259)
    renderGame()
    expect(screen.getByTestId('device-prompt').textContent).toMatch(/600 × 260/)
    viewport(600, 260)
    expect(screen.getByTestId('game')).toBeTruthy()
  })
})
