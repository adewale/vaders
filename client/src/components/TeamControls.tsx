import { useReservedSeats } from '../../../client-core/src/connection/useReservedSeats'
import { useDepartures } from '../../../client-core/src/connection/useDepartures'
import { useServerWarning } from '../../../client-core/src/connection/useServerWarning'
import { chapterBanner } from '../../../shared/chapter'
import type { GameState } from '../../../shared/types'
import { COLORS } from '../sprites'
import { supportsBraille } from '../terminal'

interface TeamControlsProps {
  state: GameState
  playerId: string
  confirmForfeit: boolean
  news?: string
}

/** What the server objects to, or who just left. */
export function useNews(
  state: GameState | null,
  prev: GameState | null,
  playerId: string | null,
  error: string | null,
) {
  const left = useDepartures(prev, state, playerId)
  return useServerWarning(error) || left
}

export function useSeatNotice(state: GameState, playerId: string) {
  const seats = useReservedSeats(state, playerId)
  if (!seats) return ''
  return `Seats reserved: ${supportsBraille() ? seats : seats.replaceAll('·', '|')}`
}

// Use the top border and footer, leaving every live row visible during a decision.
export function TeamControls({ state, playerId, confirmForfeit, news }: TeamControlsProps) {
  const seats = useSeatNotice(state, playerId)
  // News only lasts a few seconds. The seats can wait.
  const notice = news || seats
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
              {` ${notice.replace(/\s/g, ' ')} `}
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
