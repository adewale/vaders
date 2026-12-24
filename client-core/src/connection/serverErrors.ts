import type { ErrorCode } from '../../../shared/types'

/** What a player reads. Codes and server wording are for logs. */
const TEXT: Record<ErrorCode, string> = {
  room_full: 'That room is full. A room holds four players.',
  game_in_progress: 'That match has already started.',
  countdown_in_progress: 'That match is about to start, so it’s too late to join.',
  invalid_room: 'There’s no room with that code.',
  already_joined: 'You’re already in this room.',
  invalid_rejoin: 'Your place in this room has gone.',
  rate_limited: 'Too many key presses at once. Slow down for a second.',
  invalid_message: 'The server didn’t understand that. If it happens again, restart the game.',
}

export function describeServerError(code: ErrorCode | undefined, message: string): string {
  return code && Object.hasOwn(TEXT, code) ? TEXT[code] : message
}

const REFUSALS = new Set<ErrorCode>(['room_full', 'game_in_progress', 'countdown_in_progress', 'invalid_room'])

/** The room said no. Knocking again would get the same answer. */
export const isRefusal = (code: ErrorCode): boolean => REFUSALS.has(code)
