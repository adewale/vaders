import { useReservedSeats } from '../../../client-core/src/connection/useReservedSeats'
import type { GameState } from '../../../shared/types'

export function ReservedSeats({ state, playerId }: { state: GameState; playerId: string | null }) {
  const seats = useReservedSeats(state, playerId)

  // Announce the reservation without reading a new number every second.
  return (
    <div
      className={seats ? 'reserved-seats active' : 'reserved-seats'}
      data-testid={seats ? 'reserved-seats' : undefined}
    >
      <span aria-live="polite">{seats && 'Seats reserved'}</span>{' '}
      {seats && (
        <span role="timer" aria-live="off">
          {seats}
        </span>
      )}
    </div>
  )
}
