import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useReservedSeats } from '../../client-core/src/connection/useReservedSeats'
import { createDefaultGameState } from '../../shared/state-defaults'
import type { Player, PlayerSlot } from '../../shared/types'

afterEach(() => vi.useRealTimers())

it('orders reserved teammates, ticks without syncs and stops on return or expiry', () => {
  vi.useFakeTimers()
  vi.setSystemTime(10_000)
  const state = createDefaultGameState('RETURN')
  function seat(slot: PlayerSlot, rejoinUntil?: number) {
    const id = `p${slot}`
    state.players[id] = { id, slot, rejoinUntil } as Player
  }
  seat(1, 90_000)
  seat(3, 12_000)
  seat(2, 89_800)
  seat(4)
  const { result, rerender } = renderHook(() => useReservedSeats(state, 'p1'))
  expect(result.current).toBe('P2 80s · P3 2s')
  act(() => vi.advanceTimersByTime(1000))
  expect(result.current).toBe('P2 79s · P3 1s')
  seat(2)
  rerender()
  expect(result.current).toBe('P3 1s')
  act(() => vi.advanceTimersByTime(1000))
  expect(result.current).toBe('')
  expect(vi.getTimerCount()).toBe(0)
})
