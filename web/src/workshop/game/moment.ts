// One moment of a match as text, so that a link can open it again.
import { decodeCompactSync, compactSync, packSync } from '../../../../shared/sync'
import type { PackedSync } from '../../../../shared/protocol'
import type { GameState } from '../../../../shared/types'
import type { GameAction } from '../../../../worker/src/game/reducer'
import { ME, newMatch } from './room'
import { lengthen, type Short, shorten } from './shorten'

export interface Moment {
  /** A little before the moment itself, so that explosions are under way when it comes. */
  state: GameState
  /** What the local player did in each tick from there on. */
  did: GameAction[][]
  /** What the bots roll their dice with. */
  seed: number
  /** Ships the local player had lost, and ticks played. */
  lost: number
  ticks: number
}
type Written = [
  /** All of it where the short way can't say it, and in links from before there was one. */
  Short | PackedSync['state'],
  string[],
  seed: number,
  lost: number,
  ticks: number,
]

const HELD = ['N', 'L', 'R', 'B']
const write = (action: GameAction) =>
  action.type === 'PLAYER_INPUT'
    ? HELD[Number(action.input.left) + 2 * Number(action.input.right)]
    : action.type === 'PLAYER_MOVE'
      ? action.direction[0]
      : 'S'
const read = (letter: string): GameAction => {
  if (letter === 'S') return { type: 'PLAYER_SHOOT', playerId: ME }
  const held = HELD.indexOf(letter)
  if (held < 0) return { type: 'PLAYER_MOVE', playerId: ME, direction: letter === 'l' ? 'left' : 'right' }
  return { type: 'PLAYER_INPUT', playerId: ME, input: { left: !!(held & 1), right: !!(held & 2) } }
}

const through = async (bytes: Uint8Array<ArrayBuffer>, by: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Response(bytes).body!.pipeThrough(by)).arrayBuffer())

export async function writeMoment({ state, did, seed, lost, ticks }: Moment): Promise<string> {
  const going = { ...state, paused: undefined }
  const packed = shorten(going) ?? packSync(compactSync(going)).state
  const text = JSON.stringify([packed, did.map((tick) => tick.map(write).join('')), seed, lost, ticks] as Written)
  const small = await through(new TextEncoder().encode(text), new CompressionStream('deflate-raw'))
  return btoa(String.fromCharCode(...small))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}

/** Nothing, if the text was cut short or isn't a moment at all. */
export async function readMoment(text: string): Promise<Moment | undefined> {
  try {
    const small = Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
    const whole = new TextDecoder().decode(await through(small, new DecompressionStream('deflate-raw')))
    const [state, did, seed, lost, ticks] = JSON.parse(whole) as Written
    const rules = newMatch({ wave: 1, crew: 1, from: 'title' })
    return {
      state: Array.isArray(state)
        ? lengthen(state)
        : decodeCompactSync({ type: 'sync', compact: true, packed: 1, state }, rules),
      did: did.map((tick) => [...tick].map(read)),
      seed,
      lost,
      ticks,
    }
  } catch {
    return
  }
}
