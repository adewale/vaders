import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { PauseOverlay } from './PauseOverlay'

afterEach(cleanup)

it('puts focus on Resume, so Enter or Space carries on', () => {
  const resume = vi.fn()
  const leave = vi.fn()
  render(<PauseOverlay onResume={resume} onLeave={leave} />)
  expect(document.activeElement).toBe(screen.getByTestId('resume'))
  fireEvent.click(screen.getByTestId('resume'))
  expect(resume).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByRole('button', { name: /Leave/ }))
  expect(leave).toHaveBeenCalledOnce()
})
