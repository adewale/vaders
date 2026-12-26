// What the Feel room compares: each trick, the short scene that shows it, and
// the number behind it. The page and the game in its frame both read this.
import { FEEL } from '../../../../shared/feel'
import { type BulletEntity, DEFAULT_CONFIG, type GameState, HITBOX, LAYOUT } from '../../../../shared/types'
import { ME } from './room'

const seconds = (ticks: number) => `${(ticks / 30).toFixed(2)} s`
const round = (n: number, unit: string) => `${n} ${unit}`

export type Finger = 'ArrowLeft' | 'ArrowRight' | ' '
/** One thirtieth of a second in one of the two games, as the player lived it. */
export interface Beat {
  /** Ticks since this lap began. */
  at: number
  /** Fingers on keys, whatever the game makes of them. */
  left: boolean
  right: boolean
  fire: boolean
  /** Fire went down in this very tick. */
  tapped: boolean
  /** Nothing while there is no ship. */
  x?: number
  shield: boolean
  /** Shots fired, ships lost and quick kills in this tick. */
  shots: number
  lost: number
  streak: number
  /** Bells rung since the last tick, and how many ticks from now each sounds. */
  notes: { key: number; after: number; seconds: number; main?: boolean; stays?: boolean; tune?: boolean }[]
  /** An enemy shot level with the ship. */
  near: boolean
  /** Pixels. */
  shake: number
  /** How long the last press took to show, in milliseconds. */
  shown?: number
}

export type Lane =
  | { name: string; draw: 'bar'; of: (beat: Beat) => boolean; ink?: 'good' | 'bad' }
  | { name: string; draw: 'mark'; of: (beat: Beat) => boolean; ink?: 'good' | 'bad' }
  /** Every note at its own height. */
  | { name: string; draw: 'notes'; of: (beat: Beat) => Beat['notes']; from: number; to: number }
  /** A line that rises and falls between two values, with a gap where there is none. */
  | { name: string; draw: 'line' | 'steps'; of: (beat: Beat) => number | undefined; from: number; to: number }

export interface Trick {
  id: string
  name: string
  title: string
  note: string
  words: string
  /** Ticks in one lap of the scene. */
  lap: number
  /** Where the ship starts. */
  x?: number
  /** Where to look, if not at the ship. */
  eye?: number
  fingers: [tick: number, key: Finger, down: boolean][]
  /** Enemy shots that reach the ship's row at this tick, this far from where it started. */
  falling?: { at: number; dx: number }[]
  /** How far in to look. 1 shows the whole game. */
  zoom: number
  boxes?: boolean
  /** Worth hearing. */
  sound?: boolean
  /** Other bells can be tried in it. */
  bells?: boolean
  lanes: Lane[]
  /** One figure for the lap so far. */
  result: { name: string; of: (lap: Beat[], over: boolean) => string }
  number?: {
    name: string
    options: number[]
    /** What the game uses, and what "without" means. No "without" is a number both games share. */
    game: number
    without?: number
    /** Said while the number is untouched. */
    note?: string
    say: (value: number) => string
    set: (value: number, state: GameState | undefined) => void
  }
}

const fire: Lane = { name: 'Fire key', draw: 'bar', of: (b) => b.fire }
const shots: Lane = { name: 'Shots', draw: 'mark', of: (b) => b.shots > 0, ink: 'good' }
const hits: Lane = { name: 'Ship lost', draw: 'mark', of: (b) => b.lost > 0, ink: 'bad' }
const near: Lane = { name: 'Enemy shot', draw: 'mark', of: (b) => b.near || b.lost > 0 }
const presses: Lane = { name: 'Presses', draw: 'mark', of: (b) => b.tapped }
const left: Lane = { name: 'Left key', draw: 'bar', of: (b) => b.left }
const right: Lane = { name: 'Right key', draw: 'bar', of: (b) => b.right }
const where = (from: number, to: number): Lane => ({ name: 'Ship', draw: 'line', of: (b) => b.x, from, to })

const count = (lap: Beat[], of: (b: Beat, i: number) => number | boolean) =>
  lap.reduce((sum, b, i) => sum + Number(of(b, i)), 0)
const steered = (b: Beat) => b.left || b.right
const walled = ({ x }: Beat) => x === LAYOUT.PLAYER_MIN_X || x === LAYOUT.PLAYER_MAX_X
const taps = (at: number[]): Trick['fingers'] =>
  at.flatMap((t): Trick['fingers'] => [
    [t, ' ', true],
    [t + 2, ' ', false],
  ])
const steps = (from: number, to: number, by: number) =>
  Array.from({ length: Math.round((to - from) / by) + 1 }, (_, i) => from + i * by)

function hull(columns: number) {
  Object.assign(HITBOX, { PLAYER_HALF_WIDTH: (columns - 1) / 2 })
}

export const TRICKS: Trick[] = [
  {
    id: 'hold-to-fire',
    name: 'Hold to fire',
    title: 'Hold the key and the gun keeps firing',
    note: 'Without it, every shot costs a press, up to five a second. That hurts some hands.',
    words: 'autofire repeat mash accessibility',
    lap: 165,
    fingers: [
      [15, ' ', true],
      [135, ' ', false],
    ],
    zoom: 1,
    lanes: [fire, shots],
    result: { name: 'Shots', of: (lap) => String(count(lap, (b) => b.shots)) },
    number: {
      name: 'Between shots, in both games',
      options: steps(3, 15, 1),
      game: DEFAULT_CONFIG.playerCooldownTicks,
      say: seconds,
      set: (value, state) => {
        if (state) state.config.playerCooldownTicks = value
      },
    },
  },
  {
    id: 'newest-key',
    name: 'Newest key wins',
    title: 'Roll from one arrow to the other without stopping',
    note: 'Fingers overlap when they change direction. Without this rule, two keys at once cancel out and the ship stands still.',
    words: 'direction both arrows movement',
    lap: 165,
    x: 64,
    eye: 72,
    fingers: [
      [10, 'ArrowRight', true],
      [36, 'ArrowLeft', true],
      [46, 'ArrowRight', false],
      [70, 'ArrowRight', true],
      [80, 'ArrowLeft', false],
      [104, 'ArrowLeft', true],
      [114, 'ArrowRight', false],
      [140, 'ArrowLeft', false],
    ],
    zoom: 2,
    lanes: [left, right, where(48, 96)],
    result: {
      name: 'Stood still with a key down',
      // The first tick of a press can't have moved anything yet.
      of: (lap) =>
        seconds(count(lap.slice(1), (b, i) => steered(b) && steered(lap[i]) && b.x === lap[i].x && !walled(b))),
    },
  },
  {
    id: 'held-through',
    name: 'Held keys carry over',
    title: 'A new ship obeys the key you are already holding',
    note: 'Without it, a new ship ignores that key until you let go and press again.',
    words: 'respawn stuck ignore',
    lap: 120,
    x: 40,
    eye: 62,
    fingers: [
      [4, 'ArrowRight', true],
      [82, 'ArrowRight', false],
    ],
    falling: [{ at: 14, dx: 10 }],
    zoom: 2,
    lanes: [right, where(36, 92), hits],
    result: {
      name: 'From new ship to first move',
      of(lap, over) {
        const back = lap.findIndex((b, i) => i > 0 && b.x !== undefined && lap[i - 1].x === undefined)
        if (back < 0) return '–'
        const move = lap.findIndex((b, i) => i > back && b.x !== lap[back].x)
        return move < 0 ? (over || lap.length - back > 35 ? 'Never' : '–') : seconds(move - back)
      },
    },
  },
  {
    id: 'early-press',
    name: 'Early presses count',
    title: 'Press a moment too soon and the shot still fires',
    note: 'The gun needs a fifth of a second between shots. Nobody taps that evenly, so a press just before it is ready is kept.',
    words: 'buffer queue tap eaten dropped',
    lap: 165,
    x: 75,
    fingers: taps([10, 15, 23, 27, 35, 40, 48, 53, 61, 65, 73, 78, 86, 91, 99, 103, 111, 116, 124, 129]),
    zoom: 2,
    lanes: [presses, shots],
    result: {
      name: 'Presses that did nothing',
      // The last press may still be waiting its turn.
      of: (lap) =>
        `${Math.max(0, count(lap.slice(0, -5), (b) => b.tapped) - count(lap, (b) => b.shots))} of ${count(lap, (b) => b.tapped)}`,
    },
    number: {
      name: 'How early still counts',
      options: steps(0, 6, 1),
      game: FEEL.shotBufferTicks,
      without: 0,
      say: seconds,
      set: (value) => {
        FEEL.shotBufferTicks = value
      },
    },
  },
  {
    id: 'instant-shot',
    name: 'Instant shot',
    title: 'The flash and the shot appear as you press',
    note: 'The server decides whether a shot counts, and its answer takes time. The game shows yours at once and corrects itself later. The game’s own beat adds a little to the wait.',
    words: 'lag latency prediction feedback delay',
    lap: 150,
    x: 75,
    fingers: taps([15, 40, 65, 90, 115]),
    zoom: 3,
    lanes: [presses, { name: 'On screen', draw: 'mark', of: (b) => b.shown !== undefined, ink: 'good' }],
    result: {
      name: 'From press to picture',
      of(lap) {
        const waits = lap.flatMap((b) => b.shown ?? [])
        return waits.length ? round(Math.round(waits.reduce((a, b) => a + b) / waits.length / 10) * 10, 'ms') : '–'
      },
    },
    number: {
      name: 'To the server and back, in both games',
      options: steps(0, 300, 25),
      game: 150,
      note: 'A long way from the server.',
      say: (ms) => round(ms, 'ms'),
      set: () => {},
    },
  },
  {
    id: 'hit-area',
    name: 'Fair hit area',
    title: 'Only the hull can be hit',
    note: 'The wing tips are low, with empty air above them. When they count, shots that look like misses take a ship.',
    words: 'hitbox hurtbox collision near miss',
    lap: 180,
    x: 75,
    fingers: [],
    falling: [
      { at: 30, dx: 3 },
      { at: 130, dx: -3 },
    ],
    zoom: 3.4,
    boxes: true,
    lanes: [near, hits],
    result: { name: 'Ships lost', of: (lap) => String(count(lap, (b) => b.lost)) },
    number: {
      name: 'Hull that can be hit',
      options: [1, 3, 5, 7],
      game: 2 * HITBOX.PLAYER_HALF_WIDTH + 1,
      without: LAYOUT.PLAYER_WIDTH,
      say: (columns) => `${columns} of ${LAYOUT.PLAYER_WIDTH} columns`,
      set: hull,
    },
  },
  {
    id: 'shield',
    name: 'Shield on return',
    title: 'A new ship gets a moment of safety',
    note: 'You come back where you were hit, and the next shot may already be falling there.',
    words: 'respawn protection invulnerable',
    lap: 150,
    x: 75,
    fingers: [],
    falling: [
      { at: 16, dx: 0 },
      { at: 52, dx: 0 },
      { at: 66, dx: 0 },
    ],
    zoom: 2.6,
    lanes: [near, { name: 'Shield', draw: 'bar', of: (b) => b.shield, ink: 'good' }, hits],
    result: { name: 'Ships lost', of: (lap) => String(count(lap, (b) => b.lost)) },
    number: {
      name: 'How long it lasts',
      options: steps(0, 60, 5),
      game: DEFAULT_CONFIG.invulnerabilityTicks,
      without: 0,
      say: seconds,
      set: (value, state) => {
        if (state) state.config.invulnerabilityTicks = value
      },
    },
  },
  {
    id: 'rising-pitch',
    name: 'Rising pitch',
    title: 'Quick kills join the music',
    note: 'Each kill soon after the last adds quiet notes that fit the music, a step higher each time. Wait too long and they start again. Turn the sound on for this one.',
    words: 'sound streak combo music reward bell chord arpeggio notes',
    lap: 180,
    x: 59,
    fingers: [
      [10, ' ', true],
      [170, ' ', false],
      [52, 'ArrowRight', true],
      [61, 'ArrowRight', false],
      [112, 'ArrowRight', true],
      [121, 'ArrowRight', false],
    ],
    zoom: 1,
    sound: true,
    bells: true,
    lanes: [shots, { name: 'Notes', draw: 'notes', of: (b) => b.notes, from: 62, to: 91 }],
    result: { name: 'Notes climbed', of: (lap) => String(Math.max(1, ...lap.map((b) => b.streak)) - 1) },
    number: {
      name: 'Longest gap between kills',
      options: steps(0, 60, 5),
      game: FEEL.killStreakTicks,
      without: 0,
      say: seconds,
      set: (value) => {
        FEEL.killStreakTicks = value
      },
    },
  },
  {
    id: 'screen-shake',
    name: 'Screen shake',
    title: 'A hit rocks the screen',
    note: 'It is small on purpose, and only your own hits cause it. The browser’s setting for less motion turns it off.',
    words: 'impact juice motion damage',
    lap: 180,
    x: 75,
    fingers: [],
    falling: [
      { at: 25, dx: 0 },
      { at: 115, dx: 0 },
    ],
    zoom: 2,
    lanes: [hits, { name: 'Shake', draw: 'line', of: (b) => b.shake, from: 0, to: FEEL.shake }],
    result: { name: 'Furthest', of: (lap) => round(Math.max(0, ...lap.map((b) => b.shake)), 'px') },
    number: {
      name: 'How far',
      options: steps(0, 8, 1),
      game: FEEL.shake,
      without: 0,
      say: (px) => round(px, 'px'),
      set: (value) => {
        FEEL.shake = value
      },
    },
  },
]
export const trickById = (id: string) => TRICKS.find((t) => t.id === id) ?? TRICKS[0]

const FALL = 30 // Ticks an enemy shot is in sight before it reaches the ship.
const EVERY = 60 // Ticks between enemy shots while a player flies.

/** Set the scene, and carry on counting ticks from where the last one stopped. */
export function stage(fresh: GameState, trick: Trick, from: number): GameState {
  const state = { ...fresh, tick: from }
  const me = state.players[ME]
  me.x = trick.x ?? me.x
  me.lastShotTick = from - 100
  return state
}

const inside = (x: number) => Math.max(LAYOUT.PLAYER_MIN_X, Math.min(LAYOUT.PLAYER_MAX_X, x))

/**
 * Let go of the enemy shots that are due. The fleet's own would only get in the way.
 * `way` is where a player is heading. Their shots keep coming, aimed at where the ship will be.
 */
export function drop(state: GameState, trick: Trick, now: number, way?: number) {
  state.entities = state.entities.filter((e) => e.kind !== 'bullet' || e.dy === -1 || e.id.startsWith('scene_'))
  const { falling = [] } = trick
  if (way === undefined) {
    for (const { at, dx } of falling) {
      if (now === Math.max(0, at - FALL)) fall(state, (trick.x ?? 0) + dx, Math.min(at, FALL))
    }
  } else if (falling.length && now % EVERY === 0) {
    const { x } = state.players[ME]
    const { dx } = falling[(now / EVERY) % falling.length]
    // A shot meant for the end of a demo's run is meant for the ship itself here.
    fall(state, inside(x + way * FALL) + (Math.abs(dx) > 3 ? 0 : dx), FALL)
  }
}

/** A shot falls four rows in every five ticks. */
function fall(state: GameState, x: number, ticks: number) {
  const y = LAYOUT.PLAYER_Y - Math.round(0.8 * ticks)
  const shot: BulletEntity = { kind: 'bullet', id: `scene_${state.tick}`, x, y, ownerId: null, dy: 1 }
  state.entities.push(shot)
}
