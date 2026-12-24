// client/src/hooks/useGameAudio.ts
// Hook to detect game state changes and trigger appropriate sounds

import { useRef, useEffect } from 'react'
import { AudioManager } from '../audio/AudioManager'
import { MusicManager } from '../audio/MusicManager'
import { didFormationStep } from '../../../client-core/src/animation/formation'
import { streakSound } from '../../../client-core/src/audio/chapter'
import { createKillStreak } from '../../../client-core/src/audio/killStreak'
import { detectAudioTriggers } from '../../../client-core/src/audio/triggers'
import type { GameState } from '../../../shared/types'

/**
 * Hook that monitors game state changes and triggers audio effects
 *
 * @param currentState - Current game state
 * @param playerId - Current player's ID (for player-specific sounds)
 */
export function useGameAudio(currentState: GameState | null, playerId: string | null): void {
  const prevStateRef = useRef<GameState | null>(null)
  const streakRef = useRef(createKillStreak())
  const audio = AudioManager.getInstance()
  const music = MusicManager.getInstance()

  useEffect(() => {
    const prevState = prevStateRef.current
    prevStateRef.current = currentState

    const { sounds, startMusic, musicTrack, stopMusic } = detectAudioTriggers(prevState, currentState, playerId)

    // The fleet's footsteps carry the pace. The external music players cannot
    // change tempo in the middle of a track.
    if (currentState && didFormationStep(prevState, currentState)) audio.play('alien_step')

    // Play all triggered sounds
    for (const sound of sounds) {
      audio.play(sound)
    }

    // Each quick kill in a row rings a note higher.
    const streak = currentState ? streakRef.current.next(prevState, currentState, playerId) : 0
    if (streak > 1) audio.play(streakSound(streak))

    // Control music playback
    // Switch tracks only when requested by the shared trigger detector.
    if (startMusic) {
      music.start(musicTrack)
    }
    if (stopMusic) {
      music.stop()
    }
  }, [currentState, playerId, audio, music])

  // Cleanup: stop music when component unmounts
  useEffect(() => {
    return () => {
      music.stop()
    }
  }, [music])
}

/**
 * Play a shoot sound (call from input handler)
 */
export function playShootSound(): void {
  AudioManager.getInstance().play('shoot')
}

/**
 * Play menu navigation sound
 */
export function playMenuNavigateSound(): void {
  AudioManager.getInstance().play('menu_navigate')
}

/**
 * Play menu select sound
 */
export function playMenuSelectSound(): void {
  AudioManager.getInstance().play('menu_select')
}
