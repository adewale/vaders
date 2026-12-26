// What the workshop page and the game in its frame say to each other.
import type { Bell } from './bells'
import type { Device } from './screens'
import type { Match } from './room'
import type { Beat } from './tricks'

/** Fixed for the life of a frame. It travels in the frame's address. */
export interface Plan {
  look: 'cel' | 'classic'
  device: Device
  /** Turn shaking and other large movements off, as the browser setting does. */
  calm: boolean
  screen?: string
  match?: Match
  /** The page keeps time, so two games stay together. */
  feel?: boolean
}

/** Can change while a match runs. */
export interface Knobs {
  look: Plan['look']
  calm: boolean
  /** 1 is full speed and 0 is paused. */
  speed: number
  /** Milliseconds to the server and back. */
  lag: number
  /** How much that varies, as a fraction. */
  wobble: number
  boxes: boolean
  /** Things say what they are called, and can be picked. */
  names: boolean
  /** The page writes names beside the picture, so they need not be in it. */
  margins?: boolean
  /** Leave names off the picture unless the mouse is over it. Three pictures share one list. */
  quiet?: boolean
  /** What the page points at in its margins. */
  point?: string
  /** The part of a screen a link points to. */
  mark?: string
  /** How large the page shows the game, so names stay readable. */
  scale?: number
  autopilot: boolean
  sound: boolean
  /** What a quick kill rings. */
  bell: Bell
  /** Lost ships always come back. */
  endless: boolean
  /** The same wave comes round again. */
  repeat: boolean
  wave: number
  skill: Match['skill']
  /** A scene from the Feel room. */
  feel?: Feel
}

export interface Feel {
  trick: string
  /** The game as it would be without this trick. */
  without: boolean
  /** The trick's own number, if it has one. */
  amount?: number
  /** The scene presses the keys. Otherwise the player does. */
  demo: boolean
  /** Goes up by one to start the lap again. */
  turn: number
}

export const STRIKES = { dive: 'Dive', hunter: 'Hunter', beam: 'Beam', volley: 'Volley', saucer: 'Saucer' }
export type Strike = keyof typeof STRIKES

export type ToFrame =
  | { knobs: Partial<Knobs> }
  | { step: true }
  /** One tick of a scene, for both of its games at once. */
  | { beat: true }
  | { strike: Strike }
  /** A key pressed on the page, for the game. */
  | { key: string; down: boolean }

export interface Report {
  /** No match is on once the player goes back to the menu. */
  status: string
  wave: number
  aliens: number
  /** Ticks between marching steps right now. Nothing marches between waves, or in a bonus wave. */
  march?: number
  /** Enemy shots in the air. */
  shots: number
  lives: number
  /** Your ships lost since the match began. */
  lost: number
  score: number
  /** Ticks of play since the match began. */
  ticks: number
  /** Pictures drawn in the last second, and the longest wait between two, in milliseconds. */
  frames: number
  wait: number
  /** Bytes a second the real server would send each player. */
  data: number
}
type Box = [x: number, y: number, width: number, height: number]
export interface Names {
  pointed?: string
  marked?: string
  /** The entry in the sprite sheet of what is marked. */
  of?: string
  /** What the margins of a screen can name, with places as fractions of the picture. */
  aside: { name: string; of?: string; box: Box }[]
}
export interface Picked {
  name: string
  /** Which one of that name. */
  id: string
  /** Its entry in the sprite sheet, if it has one. */
  of?: string
}
export type FromFrame =
  /** `shown` is false when a screen never said what it should. */
  | { ready: true; shown: boolean }
  | { report: Report }
  | { beat: Beat }
  | { focus: [x: number, y: number, floor: number] }
  | { tookOver: true }
  | { names: Names }
  /** What was clicked. Nothing takes the mark away. */
  | { picked: Picked | undefined }
  | { pressed: 'pause' | 'step' | 'escape' }

export const planToHash = (plan: Plan) => `#${encodeURIComponent(JSON.stringify(plan))}`
export const planFromHash = (hash: string): Plan => JSON.parse(decodeURIComponent(hash.slice(1)))
