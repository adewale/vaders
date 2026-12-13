import { useEffect, useState } from 'react'
import type { GameState } from '../../../shared/types'

/** Only disconnected teammates have a deadline. The server owns seat expiry. */
export function formatReservedSeats(state: GameState | null, playerId: string | null, now: number): string {
  if (!state) return ''
  return Object.values(state.players)
    .filter((p) => p.id !== playerId && (p.rejoinUntil ?? 0) > now)
    .sort((a, b) => a.slot - b.slot)
    .map((p) => `P${p.slot} ${Math.ceil((p.rejoinUntil! - now) / 1000)}s`)
    .join(' · ')
}

export function useReservedSeats(state: GameState | null, playerId: string | null): string {
  // Results can sit idle between syncs. Only run a timer while a seat is held.
  const [, refresh] = useState(0)
  const label = formatReservedSeats(state, playerId, Date.now())
  const active = !!label
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => refresh((n) => n + 1), 500)
    return () => clearInterval(timer)
  }, [active])
  return label
}
