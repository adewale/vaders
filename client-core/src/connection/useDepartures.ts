import { useEffect, useState } from 'react'
import type { GameState, Player } from '../../../shared/types'

const SHOWN_MS = 3000

/** Players who were here in the last update and are gone in this one. */
export function departed(prev: GameState | null, state: GameState | null): Player[] {
  if (!prev || !state || prev === state || prev.roomCode !== state.roomCode) return []
  return Object.values(prev.players).filter((p) => !state.players[p.id])
}

export function departureText(gone: Pick<Player, 'name' | 'slot'>[]): string {
  if (!gone.length) return ''
  return `${gone.map((p) => p.name?.trim() || `P${p.slot}`).join(' and ')} left the game`
}

/** "Alex left the game", for three seconds. */
export function useDepartures(prev: GameState | null, state: GameState | null, playerId: string | null): string {
  const [notice, setNotice] = useState<{ text: string } | null>(null)
  useEffect(() => {
    const text = departureText(departed(prev, state).filter((p) => p.id !== playerId))
    if (text) setNotice({ text })
  }, [prev, state, playerId])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), SHOWN_MS)
    return () => clearTimeout(timer)
  }, [notice])
  return notice?.text ?? ''
}
