// The numbers behind a match, read from the rules themselves.
import {
  BEAM_TICKS,
  chapterWave,
  COMMIT_TICKS,
  DIVE_TICKS,
  peakRush,
  RETURN_TICKS,
  TRACK_TICKS,
} from '../../../shared/chapter'
import { FEEL } from '../../../shared/feel'
import {
  ALIEN_BULLET_SKIP_INTERVAL,
  ALIEN_REGISTRY,
  type AlienEntity,
  COUNTDOWN_SECONDS,
  createBarrierSegments,
  DEFAULT_CONFIG,
  DEFAULT_DIFFICULTY,
  type GameState,
  HITBOX,
  LAYOUT,
  UFO_SPAWN_PROBABILITY,
  WIPE_TIMING,
} from '../../../shared/types'
import {
  CAPTIVITY,
  CHARGE_TICKS,
  createWave,
  DISRUPTION,
  INTERCEPT_BONUS,
  raidEvery,
  volleyEvery,
  WARNING,
} from '../../../worker/src/game/chapter'
import { getScaledConfig } from '../../../worker/src/game/scaling'
import { newMatch } from './game/room'

/** The length of one step of the rules, in seconds. */
export const TICK = DEFAULT_CONFIG.tickIntervalMs / 1000
const { playerCooldownTicks, playerMoveSpeed, baseBulletSpeed, respawnDelayTicks, invulnerabilityTicks } =
  DEFAULT_CONFIG

export interface Timing {
  name: string
  note: string
  seconds: number
  /** Other words people might search for. */
  words?: string
}

export const TIMINGS: { title: string; list: Timing[] }[] = [
  {
    title: 'Your ship',
    list: [
      {
        words: 'cooldown fire rate reload',
        name: 'Between shots',
        note: 'The least time from one shot to the next.',
        seconds: playerCooldownTicks * TICK,
      },
      {
        name: 'Early press still counts',
        note: 'Press fire this close to the end of that wait and the shot is kept, not dropped.',
        seconds: FEEL.shotBufferTicks * TICK,
      },
      {
        words: 'respawn death dead delay',
        name: 'Gone after a hit',
        note: 'From explosion to a new ship.',
        seconds: respawnDelayTicks * TICK,
      },
      {
        words: 'respawn invulnerable invincible',
        name: 'Shield on return',
        note: 'Nothing can hurt you.',
        seconds: invulnerabilityTicks * TICK,
      },
      {
        name: 'Across the screen',
        note: 'Holding one arrow from wall to wall.',
        seconds: ((LAYOUT.PLAYER_MAX_X - LAYOUT.PLAYER_MIN_X) / playerMoveSpeed) * TICK,
      },
      {
        name: 'Your shot to the top',
        note: 'If it misses everything.',
        seconds: ((LAYOUT.PLAYER_Y - LAYOUT.BULLET_SPAWN_OFFSET) / baseBulletSpeed) * TICK,
      },
    ],
  },
  {
    title: 'Enemy attacks',
    list: [
      {
        name: 'Alien shot from the front row',
        note: 'From a five-row fleet at the start of a wave down to your ship.',
        seconds:
          ((LAYOUT.PLAYER_Y - LAYOUT.ALIEN_START_Y - 4 * LAYOUT.ALIEN_ROW_SPACING - LAYOUT.ALIEN_HEIGHT) *
            TICK *
            ALIEN_BULLET_SKIP_INTERVAL) /
          (ALIEN_BULLET_SKIP_INTERVAL - 1),
      },
      { name: 'Dive warning', note: 'The alien shakes before it leaves the fleet.', seconds: WARNING * TICK },
      { name: 'Dive', note: 'From leaving the fleet to your row.', seconds: DIVE_TICKS * TICK },
      {
        name: 'Hunter follows you',
        note: 'The first part of its dive. Then the lane is fixed.',
        seconds: TRACK_TICKS * TICK,
      },
      {
        name: 'Last chance to dodge',
        note: 'From the marker closing to impact.',
        seconds: (DIVE_TICKS - COMMIT_TICKS) * TICK,
      },
      { name: 'Flying home', note: 'A diver that missed.', seconds: RETURN_TICKS * TICK },
      {
        name: 'Tractor beam',
        note: 'On before it takes a ship. Shoot the captor or move.',
        seconds: BEAM_TICKS * TICK,
      },
      { name: 'Time to rescue a teammate', note: 'Then the captured ship is lost.', seconds: CAPTIVITY * TICK },
      { name: 'Fleet stunned', note: 'After the commander falls, nobody fires or dives.', seconds: DISRUPTION * TICK },
      { name: 'Flagship charges', note: 'The guns glow before each volley.', seconds: CHARGE_TICKS * TICK },
      {
        words: 'ufo chance',
        name: 'Between mystery saucers',
        note: 'On average. It is a roll of the dice.',
        seconds: TICK / UFO_SPAWN_PROBABILITY,
      },
    ],
  },
  {
    title: 'Between waves',
    list: [
      { name: 'Lobby countdown', note: 'Team games only.', seconds: COUNTDOWN_SECONDS },
      { name: 'Wave cleared', note: 'Fireworks and any award.', seconds: WIPE_TIMING.EXIT_TICKS * TICK },
      { name: 'Title card', note: 'Time to read the title and the advice.', seconds: WIPE_TIMING.HOLD_TICKS * TICK },
      { name: 'Fleet arrives', note: 'You can’t shoot yet.', seconds: WIPE_TIMING.REVEAL_TICKS * TICK },
    ],
  },
]

export const howLong = (s: number) => (s < 1 ? `${Math.round(s * 1000)} ms` : `${s.toFixed(1).replace('.0', '')} s`)

// ─── Points ──────────────────────────────────────────────────────────────────

export interface Prize {
  name: string
  /** The row on the Graphics tab that shows it. */
  picture: string
  points: string
  note?: string
}

/** Fly each wave out of the hangar and read the price on every alien. */
function prices(): Map<string, number> {
  const found = new Map<string, number>()
  for (const wave of [4, 5, 6, 7, 8]) {
    const state = { ...newMatch({ wave, crew: 1, from: 'title' }, 1) }
    for (const a of createWave(state, getScaledConfig(1, wave, DEFAULT_DIFFICULTY))) {
      if (a.role) found.set(a.role, a.points)
    }
  }
  return found
}

export function prizes(): Prize[] {
  const role = prices()
  const worth = (key: string) => String(role.get(key) ?? 0)
  return [
    { name: 'Octopus', picture: 'alien-octopus', points: String(ALIEN_REGISTRY.octopus.points), note: 'Bottom rows' },
    { name: 'Crab', picture: 'alien-crab', points: String(ALIEN_REGISTRY.crab.points), note: 'Middle rows' },
    { name: 'Squid', picture: 'alien-squid', points: String(ALIEN_REGISTRY.squid.points), note: 'Top row' },
    { name: 'Diver', picture: 'alien-diver', points: worth('diver') },
    { name: 'Hunter', picture: 'alien-hunter', points: worth('hunter') },
    { name: 'Escort', picture: 'alien-escort', points: worth('escort') },
    { name: 'Splitter', picture: 'alien-splitter', points: worth('splitter'), note: 'Then 20 for each half' },
    { name: 'Weaver', picture: 'alien-weaver', points: worth('weaver'), note: 'Bonus wave' },
    { name: 'Commander', picture: 'alien-commander', points: worth('commander'), note: 'Also stuns the fleet' },
    { name: 'Captor', picture: 'alien-captor', points: worth('captor') },
    { name: 'Flagship wing', picture: 'flagship-0', points: worth('wing'), note: 'Each of four' },
    { name: 'Flagship core', picture: 'flagship-2', points: worth('core') },
    { name: 'Mystery saucer', picture: 'alien-saucer', points: '50 to 300', note: 'By chance' },
    {
      name: 'Saving a teammate',
      picture: '',
      points: `+${INTERCEPT_BONUS}`,
      note: 'For shooting the diver above them',
    },
  ]
}

/** The room a sprite takes on the board, in cells of 8 by 16 pixels. */
export function cells(id: string): string | undefined {
  const { ALIEN_WIDTH, ALIEN_HEIGHT, UFO_WIDTH, BARRIER_SEGMENT_WIDTH, BARRIER_SEGMENT_HEIGHT } = HITBOX
  const block = createBarrierSegments()
  const across = Math.max(...block.map((s) => s.offsetX)) + 1
  const down = Math.max(...block.map((s) => s.offsetY)) + 1
  const kinds: [RegExp, number, number][] = [
    [/^alien-saucer$/, UFO_WIDTH, ALIEN_HEIGHT],
    [/^(alien-|flagship-[0-4])/, ALIEN_WIDTH, ALIEN_HEIGHT],
    [/^flagship-whole$/, 5 * ALIEN_WIDTH, ALIEN_HEIGHT],
    [/^ship-[1-4]$/, LAYOUT.PLAYER_WIDTH, LAYOUT.PLAYER_HEIGHT],
    [/^barrier-/, across * BARRIER_SEGMENT_WIDTH, down * BARRIER_SEGMENT_HEIGHT],
    [/^shot-(players|alien|flagship)$/, 1, 1],
  ]
  const [, wide, high] = kinds.find(([like]) => like.test(id)) ?? []
  if (wide) return `${wide} × ${high} cells`.replace('1 × 1 cells', 'One cell')
}

// ─── What Grows with the Crew ────────────────────────────────────────────────

export const CREWS = [1, 2, 3, 4] as const

export interface Fact {
  name: string
  values: string[]
}
const perCrew = (name: string, value: (crew: (typeof CREWS)[number]) => string | number): Fact => ({
  name,
  values: CREWS.map((crew) => String(value(crew))),
})
const scaled = (crew: number, wave: number, rush = 0) =>
  getScaledConfig(crew, wave, DEFAULT_DIFFICULTY, crew === 1, rush)

export const CREW_FACTS: Fact[] = [
  perCrew('Ships each', (crew) => scaled(crew, 1).lives),
  perCrew('Barriers', (crew) => scaled(crew, 1).barriers),
  perCrew('Aliens in wave 1', (crew) => scaled(crew, 1).alienCols * scaled(crew, 1).alienRows),
  perCrew('Aliens from wave 3', (crew) => scaled(crew, 3).alienCols * scaled(crew, 3).alienRows),
  perCrew('Seconds between steps', (crew) => (scaled(crew, 1).alienMoveIntervalTicks * TICK).toFixed(2)),
  perCrew('Shots to sink the flagship', (crew) => hull(crew, 8)),
]

export function hull(crew: number, wave: number): number {
  const state: GameState = { ...newMatch({ wave, crew, from: 'title' }, 1) }
  return createWave(state, scaled(crew, wave)).reduce((sum: number, a: AlienEntity) => sum + (a.hp ?? 0), 0)
}

// ─── Pressure, Wave by Wave ──────────────────────────────────────────────────

export interface Pressure {
  /** Marching steps a second with the whole fleet, and with one alien left. */
  steps: [start: number, end: number]
  /** Unaimed shots a second from the whole fleet. */
  fire: number
  /** Dives and flagship volleys a minute. */
  aimed: number
}

export function pressure(crew: number, wave: number): Pressure {
  const start = scaled(crew, wave)
  const last = scaled(crew, wave, peakRush(wave, DEFAULT_DIFFICULTY))
  const stage = chapterWave(wave)
  const bonus = stage === 6
  const columns = stage === 8 ? 7 : start.alienCols
  const perMinute = (ticks: number) => 60 / (ticks * TICK)
  return {
    steps: bonus ? [0, 0] : [1 / (start.alienMoveIntervalTicks * TICK), 1 / (last.alienMoveIntervalTicks * TICK)],
    fire: bonus ? 0 : (columns * start.alienShootProbability) / TICK,
    aimed:
      stage < 4 || bonus
        ? 0
        : perMinute(raidEvery(stage, start.attackPace)) +
          (stage === 8 ? perMinute(volleyEvery(false, start.attackPace)) : 0),
  }
}

/** Ships each player starts a match with. */
export const shipsOwned = (crew: number) => newMatch({ wave: 1, crew, from: 'title' }, 1).maxLives
