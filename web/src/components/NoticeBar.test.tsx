import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { newMatch } from '../workshop/game/room'
import { NoticeBar } from './NoticeBar'

afterEach(cleanup)

it('says who left, even when a busy browser skipped the update in which they went', () => {
  const full = newMatch({ wave: 1, crew: 3, from: 'start' }, 1)
  const { rerender } = render(<NoticeBar error={null} prevState={null} state={full} playerId="bot-1" />)
  // Two updates later. Nothing drew the one between.
  const later = structuredClone(full)
  later.tick += 2
  delete later.players['bot-2']
  rerender(<NoticeBar error={null} prevState={later} state={later} playerId="bot-1" />)
  expect(screen.getByTestId('player-departure-notice').textContent).toBe('Nova left the game')
})

it('says who left when the bar appears just after they went', () => {
  const full = newMatch({ wave: 1, crew: 3, from: 'start' }, 1)
  const later = structuredClone(full)
  delete later.players['bot-3']
  render(<NoticeBar error={null} prevState={full} state={later} playerId="bot-1" />)
  expect(screen.getByTestId('player-departure-notice').textContent).toBe('Comet left the game')
})
