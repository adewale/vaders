import type { GameState, Player } from './types'

// The colour cycle and encounter order share the same eight-wave cadence.
// Later passes retain the full-size formation from the difficulty config.
const encounters = [
  ['FIRST CONTACT', 'MOVE AND FIRE'],
  ['REINFORCEMENTS', 'DODGE BETWEEN VOLLEYS'],
  ['THE INVASION', 'CLEAR COLUMNS TO CUT ENEMY FIRE'],
  ['THE BREAKAWAY', 'DODGE THE DIVERS'],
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
