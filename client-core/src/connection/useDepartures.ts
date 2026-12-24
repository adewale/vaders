import { useEffect, useRef, useState } from 'react'
import type { GameState, Player } from '../../../shared/types'

const SHOWN_MS = 3000

/** Players who were here in the last update and are gone in this one. */
export function departed(prev: GameState | null, state: GameState | null): Player[] {
  if (!prev || !state || prev === state || prev.roomCode !== state.roomCode) return []
  return Object.values(prev.players).filter((p) => !state.players[p.id])
}

export function departureText(gone: Pick<Player, 'name' | 'slot'>[]): string {
  if (!gone.length) return ''
  // The browser gives everyone the same name. The score line tells them apart by number.
  const who = (p: Pick<Player, 'name' | 'slot'>) =>
    p.name?.trim() && p.name !== 'Player' ? p.name.trim() : `P${p.slot}`
  return `${gone.map(who).join(' and ')} left the game`
}

/** "Alex left the game", for three seconds. */
export function useDepartures(prev: GameState | null, state: GameState | null, playerId: string | null): string {
  const [notice, setNotice] = useState<{ text: string } | null>(null)
  // Two updates can arrive between redraws, so compare with the last one drawn.
  // On the first draw there is none, and the update before has to do.
  const drawn = useRef<GameState | null>(null)
  useEffect(() => {
    const text = departureText(departed(drawn.current ?? prev, state).filter((p) => p.id !== playerId))
    drawn.current = state
    if (text) setNotice({ text })
  }, [prev, state, playerId])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), SHOWN_MS)
    return () => clearTimeout(timer)
  }, [notice])
  return notice?.text ?? ''
}
