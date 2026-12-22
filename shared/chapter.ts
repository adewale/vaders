import {
  LAYOUT,
  type AlienEntity,
  type DifficultyConfig,
  type FlagshipSalvo,
  type Flight,
  type GameState,
  type Player,
} from './types'

// The colour cycle and encounter order share the same eight-wave cadence.
// Later passes retain the full-size formation from the difficulty config.
const encounters = [
  ['FIRST CONTACT', 'MOVE AND FIRE'],
  ['REINFORCEMENTS', 'DODGE BETWEEN VOLLEYS'],
  ['THE INVASION', 'CLEAR COLUMNS TO CUT ENEMY FIRE'],
  ['THE BREAKAWAY', 'DODGE THE MARKED LANES'],
  ['HUNTING SEASON', 'HIT THE COMMANDER TO DISRUPT ATTACKS'],
  ['THE GAUNTLET', 'BONUS WAVE  /  NO ENEMY FIRE'],
  ['ABDUCTION', 'EVADE THE BEAM  /  SHOOT THE CAPTOR'],
  ['THE FLAGSHIP', 'BREAK THE HULL  /  DESTROY THE CORE'],
] as const

export function chapterWave(wave: number): number {
  return 1 + ((wave - 1) % encounters.length)
}

/** The most this wave's fleet will quicken. Zero for a steady march. */
export function peakRush(wave: number, { arc }: DifficultyConfig): number {
  if (!arc || wave <= arc.opening.length) return 0
  const cleared = Math.min(arc.maxChapters, Math.floor((wave - 1) / encounters.length))
  return arc.rush[chapterWave(wave) - 1] * (1 + arc.chapterRush * cleared)
}

/**
 * How much the fleet has quickened so far. It stays near zero for the first
 * half of a wave and climbs hardest over the last few aliens.
 * The server paces the march with it and the browser paces the music.
 */
export function fleetRush(state: Pick<GameState, 'wave' | 'march' | 'difficulty' | 'entities'>): number {
  const fleet = state.march?.fleet
  if (!fleet) return 0
  const left = state.entities.reduce((n, e) => n + (e.kind === 'alien' && e.alive ? 1 : 0), 0)
  return peakRush(state.wave, state.difficulty) * Math.max(0, 1 - left / fleet) ** 2
}

export function waveTitle(wave: number): string {
  return encounters[chapterWave(wave) - 1][0]
}

export function waveBrief(wave: number): string {
  return encounters[chapterWave(wave) - 1][1]
}

export function chapterComplete(nextWave: number): boolean {
  return nextWave > 1 && chapterWave(nextWave) === 1
}

// The reducer advances the wave before the exit animation starts.
export function clearTitle(nextWave: number): string {
  return chapterComplete(nextWave) ? `CHAPTER ${(nextWave - 1) / encounters.length} CLEAR!` : 'WAVE CLEARED!'
}

export const DIVE_TICKS = 54
export const TRACK_TICKS = DIVE_TICKS / 2
export const COMMIT_TICKS = Math.ceil(DIVE_TICKS * 0.75)
export const BEAM_TICKS = 36
export const RETURN_TICKS = 42
export const ARMOUR_HIT_TICKS = 4

const HULL_CENTRE = Math.floor(LAYOUT.ALIEN_WIDTH / 2)

function lerp(from: number, to: number, t: number) {
  return from + (to - from) * t
}

/**
 * Where a flight path runs at any moment, before rounding to the grid.
 * The simulation rounds this to whole cells. A browser can draw the curve
 * itself, never more than half a cell from the hull that takes the hit.
 */
export function flightPoint(alien: AlienEntity, f: Flight, tick: number): { x: number; y: number } {
  const age = tick - f.start
  const within = (x: number) => Math.max(0, Math.min(LAYOUT.PLAYER_MAX_X - HULL_CENTRE, x))
  if (f.phase === 'warning') return { x: f.homeX, y: f.homeY }
  if (f.phase === 'return') {
    const t = Math.min(1, age / RETURN_TICKS)
    return {
      x: within(lerp(f.fromX, f.homeX, t) - f.bend * Math.sin(Math.PI * t)),
      y: lerp(f.fromY, f.homeY, t),
    }
  }
  const t = Math.min(1, age / DIVE_TICKS)
  // Ease into the committed lane. Hold it on final approach so dodging is
  // meaningful and an interception predicts a real imminent collision.
  const u = Math.min(1, age / COMMIT_TICKS)
  const x = within(lerp(f.fromX, f.aim, u * u * (3 - 2 * u)) + f.bend * Math.sin(u * Math.PI))
  if (alien.role === 'captor') return { x, y: lerp(f.fromY, 21, t) }
  // Low formations used to make contact while still moving sideways. Leave
  // at least three rows of descent once the diver has reached its marked lane.
  const approachY = Math.min(lerp(f.fromY, LAYOUT.PLAYER_Y, COMMIT_TICKS / DIVE_TICKS), LAYOUT.PLAYER_Y - 3)
  const descent = (age - COMMIT_TICKS) / (DIVE_TICKS - COMMIT_TICKS)
  return { x, y: age < COMMIT_TICKS ? lerp(f.fromY, approachY, u) : lerp(approachY, LAYOUT.PLAYER_Y, descent) }
}

/** The bonus wave's weaving targets, also before rounding. */
export function weavePoint(alien: AlienEntity, age: number): { x: number; y: number } {
  const t = (age * Math.PI) / 105
  const x = 56 + (alien.col - 2.5) * 10
  return {
    x: x + Math.sin(t + (alien.row * Math.PI * 2) / 3) * 30,
    y: 6 + alien.row * 6 + Math.sin(2 * t + alien.col * 0.8 + alien.row) * 2.5,
  }
}

// A lock always promises the final seven-cell footprint. Hunters can still
// change course during the first half. An active beam replaces its marker.
export function diveLock(alien: AlienEntity, tick: number) {
  const f = alien.flight
  if (f?.phase !== 'dive' || alien.beamUntil != null || tick - f.start < TRACK_TICKS) return
  return { x: f.aim, committed: tick - f.start >= COMMIT_TICKS }
}

const mid = Math.floor(LAYOUT.ALIEN_WIDTH / 2)
const fan = [0, mid, LAYOUT.ALIEN_WIDTH - 1] as const
const single = [mid] as const
const inactive = [] as const

// Both renderers and the server read the same muzzle positions. The ship can
// move or lose a section during the charge, but can't switch firing patterns.
export function batteryPorts(alien: AlienEntity, salvo: FlagshipSalvo) {
  if (alien.role === 'core') return salvo.fan ? fan : single
  if (alien.role === 'wing' && (alien.col % 2 === 0) === salvo.outer) return single
  return inactive
}

// A temporary respawn, rescue in progress, or network absence isn't a last stand.
export function lastStand(state: GameState): Player | undefined {
  if (state.status !== 'playing' || !state.teamStats || state.teamStats.departureThisWave) return
  const crew = Object.values(state.players)
  if (crew.length < 2 || crew.some((p) => p.rejoinUntil != null)) return
  const survivors = crew.filter((p) => p.lives > 0)
  if (survivors.length === 1 && survivors[0].alive) return survivors[0]
}

export function chapterBanner(state: GameState): string {
  if (state.status !== 'playing' && state.status !== 'wipe_exit') return ''
  const notice = state.chapter?.notice
  if (notice && notice.until > state.tick) return notice.text
  if (state.status !== 'playing') return ''
  const captive = Object.values(state.players).find((p) => p.captured)
  if (captive) {
    const carrier = state.entities.find((a) => a.kind === 'alien' && a.captive === captive.slot)
    const expires = carrier?.kind === 'alien' ? carrier.captiveUntil : undefined
    const seconds = expires && Math.ceil(((expires - state.tick) * state.config.tickIntervalMs) / 1000)
    return `FREE P${captive.slot}${seconds ? ` IN ${seconds}s` : ''}  /  SHOOT THE CAPTOR`
  }
  const survivor = lastStand(state)
  return survivor ? `LAST STAND  /  P${survivor.slot}` : ''
}

export function matchHighlight(player: Player): string {
  if (player.savedWave) return `LAST STAND  W${player.savedWave}`
  if (player.rescues) return `RESCUER  x${player.rescues}`
  if (player.interceptions) return `GUARDIAN  x${player.interceptions}`
  if (player.shots && player.shots >= 10 && (player.hits ?? 0) >= player.shots / 2)
    return `SHARPSHOOTER  ${Math.round((100 * (player.hits ?? 0)) / player.shots)}%`
  return player.kills ? `ACE  x${player.kills}` : ''
}
