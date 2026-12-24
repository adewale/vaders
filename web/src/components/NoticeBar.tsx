import type { GameState } from '../../../shared/types'
import { useDepartures } from '../../../client-core/src/connection/useDepartures'
import { useServerWarning } from '../../../client-core/src/connection/useServerWarning'

/**
 * News about the room: who left, or what the server objects to. It sits on
 * the strip below the board, clear of the wave title, the fleet and your ship.
 */
export function NoticeBar({
  error,
  prevState,
  state,
  playerId,
}: {
  error: string | null
  prevState: GameState | null
  state: GameState
  playerId: string | null
}) {
  const left = useDepartures(prevState, state, playerId)
  const warning = useServerWarning(error)

  return (
    <div className="notice-bar">
      <div role="alert">{warning && <span data-testid="server-warning">{warning}</span>}</div>
      <output>{left && <span data-testid="player-departure-notice">{left}</span>}</output>
    </div>
  )
}
