import { useReservedSeats } from '../../../client-core/src/connection/useReservedSeats'
import type { GameState } from '../../../shared/types'
import { COLORS } from '../sprites'
import { supportsBraille } from '../terminal'

interface TeamControlsProps {
  state: GameState
  playerId: string
  confirmForfeit: boolean
}

export function useSeatNotice(state: GameState, playerId: string) {
  const seats = useReservedSeats(state, playerId)
  if (!seats) return ''
  return `Seats reserved: ${supportsBraille() ? seats : seats.replaceAll('·', '|')}`
}

// Use the top border and footer, leaving every live row visible during a decision.
export function TeamControls({ state, playerId, confirmForfeit }: TeamControlsProps) {
  const notice = useSeatNotice(state, playerId)
  return (
    <>
      {notice && (
        <box position="absolute" width="100%" height={1} top={1} alignItems="center" zIndex={7}>
          <text fg={COLORS.ui.warning} bg="#080d19">
            {` ${notice} `}
          </text>
        </box>
      )}
      {confirmForfeit && (
        <box
          position="absolute"
          width="100%"
          height={1}
          bottom={0}
          alignItems="center"
          backgroundColor="#262138"
          zIndex={7}
        >
          <text fg={COLORS.ui.selectedText}>
            <b>End game for everyone?</b>
            <span fg={COLORS.ui.selected}>{'  [Enter/Esc] Cancel'}</span>
            {'  [L] Leave to main menu  [Q] Quit'}
            <span fg="#ff9977">{'  [Y] Yes, end for everyone'}</span>
          </text>
        </box>
      )}
    </>
  )
}
