import { LAYOUT, type AlienEntity, type FlagshipSalvo, type GameState, type Player } from './types'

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
export const ARMOUR_HIT_TICKS = 4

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
