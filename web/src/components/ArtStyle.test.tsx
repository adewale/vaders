import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ArtStyleProvider } from './ArtStyle'
import { LaunchScreen } from './LaunchScreen'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.removeItem('vaders.artStyle')
})

function launch() {
  const solo = vi.fn()
  const view = render(
    <ArtStyleProvider>
      <LaunchScreen onStartSolo={solo} onCreateRoom={vi.fn()} onJoinRoom={vi.fn()} onMatchmake={vi.fn()} />
    </ArtStyleProvider>,
  )
  return { ...view, solo }
}

it('selects cel on first launch, isolates the art button from menu shortcuts and remembers Classic', () => {
  localStorage.removeItem('vaders.artStyle')
  const { solo, unmount } = launch()
  const toggle = screen.getByRole('button', { name: /Art Cel/i })
  fireEvent.keyDown(toggle, { key: 'Enter' })
  expect(solo).not.toHaveBeenCalled()
  fireEvent.click(toggle)
  expect(screen.getByTestId('menu-background-canvas').dataset.art).toBe('classic')
  unmount()
  const again = launch()
  fireEvent.click(screen.getByRole('button', { name: /Art Classic/i }))
  expect(screen.getByTestId('menu-background-canvas').dataset.art).toBe('cel')
  fireEvent.keyDown(window, { key: '1' })
  expect(again.solo).toHaveBeenCalledOnce()
})

it('still lets a player choose a style with browser storage disabled', () => {
  const blocked = () => {
    throw new Error('storage disabled')
  }
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked)
  launch()
  fireEvent.click(screen.getByRole('button', { name: /Art Cel/i }))
  expect(screen.getByTestId('menu-background-canvas').dataset.art).toBe('classic')
})
