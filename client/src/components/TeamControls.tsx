import { useReservedSeats } from '../../../client-core/src/connection/useReservedSeats'
import { chapterBanner } from '../../../shared/chapter'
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
  const callout = state.status === 'playing' ? chapterBanner(state) : ''
  return (
    <>
      {(callout || notice) && (
        <box
          position="absolute"
          width="100%"
          height={1}
          top={1}
          flexDirection="row"
          justifyContent="center"
          gap={2}
          overflow="hidden"
          zIndex={7}
        >
          {callout && (
            <text fg={COLORS.ui.selectedText} bg="#262138" wrapMode="none">
              <b>{` ${callout.replace(/\s/g, ' ')} `}</b>
            </text>
          )}
          {notice && (
            <text fg={COLORS.ui.warning} bg="#080d19" flexShrink={0}>
              {` ${notice} `}
            </text>
          )}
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
