// client/src/audio/AudioManager.ts
// Singleton audio controller using afplay (macOS) for sound effects

import { spawn } from 'bun'
import { existsSync } from 'fs'
import { getUserConfig, setUserConfig } from '../config/userConfig'
import type { StreakSound } from '../../../client-core/src/audio/chapter'
import { bells, soundFile, type SoundName } from './sounds'
import { isPlayerAvailable, resolveWavPlayer, type ResolvedPlayer } from './audioPlayers'
import { getAudioPlayer, playTerminalBell } from '../terminal'

// Debounce cooldown per sound type (ms)
const DEBOUNCE_MS = 50

/**
 * AudioManager - Singleton audio controller
 * Plays WAV/MP3 files via afplay (macOS) or aplay (Linux)
 * Falls back to terminal bell if sound files don't exist
 */
class AudioManager {
  private static instance: AudioManager
  private muted: boolean
  private lastPlayTime: Map<SoundName | StreakSound, number> = new Map()
  private player: ResolvedPlayer | null

  private constructor() {
    // Load mute state from config
    this.muted = getUserConfig().audioMuted

    // Prefer the usual effects player, then any installed WAV-capable player.
    const player = getAudioPlayer()
    this.player = isPlayerAvailable(player) ? { player, args: [] } : resolveWavPlayer()
  }

  static getInstance(): AudioManager {
    if (!AudioManager.instance) {
      AudioManager.instance = new AudioManager()
    }
    return AudioManager.instance
  }

  /**
   * Play a sound effect
   */
  play(sound: SoundName | StreakSound): void {
    if (this.muted) return

    // Debounce: prevent sound spam
    const now = Date.now()
    const lastTime = this.lastPlayTime.get(sound) ?? 0
    if (now - lastTime < DEBOUNCE_MS) return
    this.lastPlayTime.set(sound, now)

    const soundPath = this.player && soundFile(sound)
    if (this.player && soundPath && existsSync(soundPath)) {
      this.playFile(this.player, soundPath)
    } else {
      this.playBell(sound)
    }
  }

  /**
   * Play a sound file using system audio player
   */
  private playFile({ player, args }: ResolvedPlayer, path: string): void {
    try {
      spawn({
        cmd: [player, ...args, path],
        stdout: 'ignore',
        stderr: 'ignore',
      })
    } catch {
      // Silently fail - audio is not critical
    }
  }

  /**
   * Play terminal bell pattern (fallback)
   */
  private playBell(sound: SoundName | StreakSound): void {
    const count = bells(sound)
    playTerminalBell(count)
  }

  /**
   * Toggle mute state and persist to config
   * Note: Music is controlled separately via MusicManager
   * @returns New mute state
   */
  toggleMute(): boolean {
    this.muted = !this.muted
    setUserConfig({ audioMuted: this.muted })
    return this.muted
  }

  /**
   * Get current mute state
   */
  isMuted(): boolean {
    return this.muted
  }

  /**
   * Set mute state directly
   */
  setMuted(muted: boolean): void {
    this.muted = muted
    setUserConfig({ audioMuted: this.muted })
  }
}

export { AudioManager }
export type { SoundName }
