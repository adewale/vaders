// Platform-agnostic audio trigger detection from consecutive server snapshots.
import { ARMOUR_HIT_TICKS, chapterWave, lastStand } from '../../../shared/chapter'
import type { AlienEntity, GameState } from '../../../shared/types'
import { inFinalImpact } from '../animation/waveTheme'
import type { ChapterEffect, MusicTrack } from './chapter'

export type SoundEvent =
  | ChapterEffect
  | 'shoot'
  | 'alien_killed'
  | 'player_died'
  | 'wave_complete'
  | 'game_over'
  | 'game_start'
  | 'countdown_tick'
  | 'ufo'
  | 'menu_navigate'
  | 'menu_select'

export interface AudioTriggerResult {
  sounds: SoundEvent[]
  startMusic: boolean
  musicTrack: MusicTrack
  stopMusic: boolean
}

function newWarning(prev: GameState, curr: GameState, active: (alien: AlienEntity, tick: number) => boolean): boolean {
  // Coalesce simultaneous warnings, but still warn if a second alien starts
  // while another is winding up. Position and array order change every tick.
  return curr.entities.some(
    (e) =>
      e.kind === 'alien' &&
      e.alive &&
      active(e, curr.tick) &&
      !prev.entities.some((p) => p.id === e.id && p.kind === 'alien' && active(p, prev.tick)),
  )
}

function chapterSounds(prev: GameState, curr: GameState, sounds: SoundEvent[]): void {
  if (curr.status === 'playing') {
    // A burst of co-op hits in one update should produce one knock.
    // Replayed frames, late joins and stale hits must stay quiet.
    if (
      curr.chapter &&
      chapterWave(curr.wave) === 8 &&
      prev.roomCode === curr.roomCode &&
      prev.wave === curr.wave &&
      curr.entities.some(
        (e) =>
          e.kind === 'alien' &&
          e.hitTick != null &&
          prev.tick < e.hitTick &&
          e.hitTick <= curr.tick &&
          curr.tick - e.hitTick < ARMOUR_HIT_TICKS,
      )
    ) {
      sounds.push('armour_hit')
    }
    if (newWarning(prev, curr, (alien) => alien.flight?.phase === 'warning')) sounds.push('dive_warning')
    if (newWarning(prev, curr, (alien, tick) => (alien.beamUntil ?? 0) > tick)) sounds.push('beam_warning')
  }

  // A notice persists for many ticks. Use its expiry as the event identity,
  // and player deltas when a simultaneous event took the banner slot.
  const notice = curr.chapter?.notice
  const prior = prev.chapter?.notice
  const cue =
    notice && notice.until > curr.tick && (notice.kind !== prior?.kind || notice.until !== prior.until)
      ? notice.kind
      : undefined
  let capture = cue === 'capture'
  let rescue = cue === 'rescue' || cue === 'save'
  let intercept = cue === 'intercept'
  for (const player of Object.values(curr.players)) {
    const before = prev.players[player.id]
    if (!before) continue
    capture ||= !!player.captured && !before.captured
    rescue ||= (player.rescueY != null && before.rescueY == null) || (player.rescues ?? 0) > (before.rescues ?? 0)
    intercept ||= (player.interceptions ?? 0) > (before.interceptions ?? 0)
  }
  if (capture) sounds.push('capture')
  if (rescue) sounds.push('rescue')
  if (intercept) sounds.push('intercept')
}

export function detectAudioTriggers(
  prevState: GameState | null,
  currentState: GameState | null,
  playerId: string | null,
): AudioTriggerResult {
  const result: AudioTriggerResult = {
    sounds: [],
    startMusic: false,
    musicTrack: 'normal',
    stopMusic: false,
  }

  if (!currentState) return result

  // Sync the soundtrack even on a mid-wave join, without replaying old effects.
  const playing = currentState.status === 'playing'
  const standing = !!lastStand(currentState)
  const wasStanding = !!prevState && !!lastStand(prevState)
  result.musicTrack = standing ? 'last_stand' : 'normal'
  result.startMusic =
    (playing && (prevState?.status !== 'playing' || prevState.wave !== currentState.wave)) ||
    (standing !== wasStanding && (playing || currentState.status.startsWith('wipe_')))
  if (!prevState) return result

  if (prevState.status !== currentState.status) {
    if (playing && currentState.wave === 1) result.sounds.push('game_start')
    if (currentState.status === 'game_over') {
      result.sounds.push('game_over')
      result.stopMusic = true
    }
  }

  if (
    currentState.status === 'countdown' &&
    currentState.countdownRemaining !== null &&
    prevState.countdownRemaining !== currentState.countdownRemaining
  ) {
    result.sounds.push('countdown_tick')
  }

  if (playing || currentState.status === 'wipe_exit') chapterSounds(prevState, currentState, result.sounds)

  // Co-op cues take priority. The impact and fanfare use the title's clock
  // so a missed sync can't stack both sounds or schedule a late replay.
  const rescue = result.sounds.includes('rescue')
  const impact = inFinalImpact(currentState)
  if (!rescue && !result.sounds.includes('intercept')) {
    const hit = currentState.finalHit
    if (impact && hit && hit.tick > prevState.tick) result.sounds.push('final_hit')
    else if (!hit && currentState.score > prevState.score) result.sounds.push('alien_killed')
  }

  const afterImpact =
    prevState.status === 'wipe_exit' && inFinalImpact(prevState) && currentState.status === 'wipe_exit' && !impact
  const advanced = currentState.wave > prevState.wave && !impact
  if ((advanced || afterImpact) && prevState.wave > 0 && !rescue && currentState.chapter?.notice?.kind !== 'save') {
    result.sounds.push('wave_complete')
  }

  if (playerId) {
    const prevPlayer = prevState.players[playerId]
    const currentPlayer = currentState.players[playerId]
    // A capture and its timeout are both silent on the death channel.
    // Only a ship lost directly from active play gets the death effect.
    if (
      prevPlayer?.alive &&
      !prevPlayer.captured &&
      currentPlayer &&
      !currentPlayer.alive &&
      !currentPlayer.captured &&
      currentPlayer.rescueY == null
    ) {
      result.sounds.push('player_died')
    }
  }

  const prevUFOs = prevState.entities.filter((e) => e.kind === 'ufo')
  const currentUFOs = currentState.entities.filter((e) => e.kind === 'ufo')
  if (currentUFOs.length > prevUFOs.length) {
    result.sounds.push('ufo')
  }

  return result
}
