import { describe, it, expect, afterEach, vi } from 'vitest'
import { render, screen, cleanup, act } from '@testing-library/react'
import { DeviceGate, useDevice } from './DeviceGate'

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

function Screen() {
  const { blocked } = useDevice()
  return <div data-testid="game">{blocked ? 'Menus' : 'Playing'}</div>
}

function renderGame() {
  render(
    <DeviceGate>
      <Screen />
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

  it('keeps touch menus mounted and gates only gameplay across rotation', () => {
    viewport(390, 844)
    renderGame()
    const game = screen.getByTestId('game')
    expect(game.closest('.touch-layout')).toBeTruthy()
    expect(game.textContent).toBe('Menus')
    expect(screen.queryByTestId('device-prompt')).toBeNull()
    viewport(844, 390)
    expect(game.textContent).toBe('Playing')
    viewport(390, 844)
    expect(screen.getByTestId('game')).toBe(game)
    expect(game.textContent).toBe('Menus')
    expect(game.parentElement?.style.display).toBe('contents')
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

  it('requires 600 × 260 for landscape gameplay while allowing smaller menus', () => {
    viewport(600, 259)
    renderGame()
    expect(screen.getByTestId('game').textContent).toBe('Menus')
    viewport(600, 260)
    expect(screen.getByTestId('game').textContent).toBe('Playing')
  })
})
