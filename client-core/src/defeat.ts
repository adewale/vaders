import { isTeamGame } from '../../shared/team'
import type { GameState, HitCause } from '../../shared/types'

/** How each loss reads after "Last ship lost to", how it is counted, and how to avoid the next one. */
export const HITS: Record<HitCause, { lost: string; count: string; tip: string }> = {
  shot: {
    lost: 'an alien’s shot',
    count: 'alien shots',
    tip: 'Only the hull counts. A shot past a wing tip misses.',
  },
  volley: {
    lost: 'the Flagship’s guns',
    count: 'Flagship guns',
    tip: 'Down arrows show which guns fire next. Wait between them.',
  },
  dive: {
    lost: 'a diving alien',
    count: 'divers',
    tip: 'The marked lane shows where it will land. Leave that lane.',
  },
  hunter: {
    lost: 'a Hunter',
    count: 'Hunters',
    tip: 'It follows you until the brackets appear. Move when they do.',
  },
  splitter: {
    lost: 'half of a Splitter',
    count: 'Splitter halves',
    tip: 'Both halves dive as soon as a Splitter breaks. Be ready to move.',
  },
  beam: {
    lost: 'the Captor’s beam',
    count: 'Captor beams',
    tip: 'The lane is marked before the beam. Stay out of it.',
  },
  captive: {
    lost: 'capture, with no rescue in time',
    count: 'captures',
    tip: 'Shoot the Captor to free a ship before the count runs out.',
  },
}

export interface DefeatReason {
  reason: string
  tip?: string
  /** Every loss in the match, commonest first. Left out when the reason already says it all. */
  tally?: string
}

/** Say why the match ended. An older server sends neither field, so say nothing. */
export function explainDefeat(state: GameState, playerId: string | null): DefeatReason | null {
  if (state.status !== 'game_over' || state.result === 'victory') return null
  const me = playerId ? state.players[playerId] : undefined
  const losses = Object.entries(me?.losses ?? {}).filter(([cause]) => Object.hasOwn(HITS, cause)) as [
    HitCause,
    number,
  ][]
  const total = losses.reduce((n, [, count]) => n + count, 0)
  const tally =
    total > 1
      ? `Ships lost: ${losses
          .sort((a, b) => b[1] - a[1])
          .map(([cause, count]) => `${count} to ${count > 1 ? HITS[cause].count : HITS[cause].lost}`)
          .join(', ')}`
      : undefined

  if (state.ending === 'invaded') {
    return { reason: 'The aliens landed.', tip: 'Clear the lowest row first. One landing ends the game.', tally }
  }
  if (state.ending === 'forfeit') {
    return { reason: isTeamGame(state) ? 'Your team ended the game.' : 'You ended the game.', tally }
  }
  if (!me?.lastHit || !Object.hasOwn(HITS, me.lastHit)) return null
  const { lost, tip } = HITS[me.lastHit]
  return { reason: `${total > 1 ? 'Last ship' : 'Ship'} lost to ${lost}.`, tip, tally }
}
