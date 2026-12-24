// client/src/audio/MusicManager.ts
// Background music manager with looping support

import type { Subprocess } from 'bun'
import { join, dirname } from 'path'
import { existsSync } from 'fs'
import { fileURLToPath } from 'url'
import { getUserConfig, setUserConfig } from '../config/userConfig'
import type { MusicTrack } from '../../../client-core/src/audio/chapter'
import { resolveMusicPlayer, resolveWavPlayer, isPlayerAvailable } from './audioPlayers'
import { chapterAudioPath } from './chapterAudio'

// Get the directory of this file (works in both Bun and Node ESM)
const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
const MUSIC_PATH = join(__dirname, '../../sounds/background-music.mp3')

/**
 * MusicManager - Handles background music playback with looping
 * Resolves the platform audio player via resolveMusicPlayer() (the same source
 * of truth the startup check uses), so detection and playback never disagree.
 */
class MusicManager {
  private static instance: MusicManager
  private process: Subprocess | null = null
  private muted: boolean
  private track: MusicTrack = 'normal'
  private lastError_: string | null = null
  private paused = false
  /** Asked to play while the game was paused. */
  private waiting = false

  private constructor() {
    this.muted = getUserConfig().musicMuted

    // Ensure music stops when process exits
    process.on('exit', () => this.stop())
    process.on('SIGINT', () => this.stop())
    process.on('SIGTERM', () => this.stop())
    process.on('beforeExit', () => this.stop())
  }

  static getInstance(): MusicManager {
    if (!MusicManager.instance) {
      MusicManager.instance = new MusicManager()
    }
    return MusicManager.instance
  }

  /** A parameterless start (the N key) resumes the track selected while muted. */
  async start(track: MusicTrack = this.track): Promise<void> {
    if (track !== this.track) {
      this.stopPlayback()
      this.track = track
    }
    if (this.process || this.muted) return
    this.waiting = this.paused
    if (this.paused) return
    const path = track === 'last_stand' ? chapterAudioPath(track) : MUSIC_PATH
    if (!existsSync(path)) {
      this.lastError_ = 'Music file not found'
      return
    }
    this.lastError_ = null
    void this.playLoop(track, path)
  }

  private async playLoop(track: MusicTrack, path: string): Promise<void> {
    while (!this.muted) {
      try {
        const resolved = track === 'last_stand' ? resolveWavPlayer() : resolveMusicPlayer()
        if (!resolved) {
          this.lastError_ = 'Audio player not found for background music (tried mpv/ffplay/...)'
          break
        }
        const { player, args } = resolved
        const playing = Bun.spawn({
          cmd: [player, ...args, path],
          stdout: 'ignore',
          stderr: 'pipe',
        })
        this.process = playing
        const exitCode = await playing.exited

        // A switch, mute or stop can replace the process before its exit
        // callback runs. Only the current process owns the next iteration.
        if (this.process !== playing) return
        if (exitCode !== 0) {
          this.lastError_ = `${player} exited with code ${exitCode}`
          break
        }
        if (track === 'normal') {
          await new Promise((r) => setTimeout(r, 100))
          if (this.process !== playing) return
        }
      } catch (err) {
        this.lastError_ = `Music playback failed: ${err instanceof Error ? err.message : String(err)}`
        break
      }
    }
    this.process = null
  }

  stop(): void {
    this.stopPlayback()
    this.track = 'normal'
  }

  private stopPlayback(): void {
    this.lastError_ = null
    this.waiting = false
    if (this.process) {
      try {
        this.process.kill()
        // A stopped player can't act on that until it wakes.
        if (this.paused) this.process.kill('SIGCONT')
      } catch {
        // Process may have already exited
      }
      this.process = null
    }
  }

  /** Hold the track where it is, and carry on from there. */
  setPaused(paused: boolean): void {
    if (paused === this.paused) return
    this.paused = paused
    if (this.process) {
      try {
        this.process.kill(paused ? 'SIGSTOP' : 'SIGCONT')
      } catch {
        // The track may have just ended.
      }
    } else if (!paused && this.waiting) void this.start()
  }

  /**
   * Set mute state and persist to config
   */
  setMuted(muted: boolean): void {
    this.muted = muted
    setUserConfig({ musicMuted: muted })
    if (muted) {
      this.stopPlayback()
    }
  }

  /**
   * Toggle mute state and persist to config
   * @returns New mute state
   */
  toggleMute(): boolean {
    this.muted = !this.muted
    setUserConfig({ musicMuted: this.muted })
    if (this.muted) {
      this.stopPlayback()
    }
    return this.muted
  }

  /**
   * Get current mute state
   */
  isMuted(): boolean {
    return this.muted
  }

  /**
   * Check if music is currently playing
   */
  isCurrentlyPlaying(): boolean {
    return this.process !== null && !this.muted
  }

  /**
   * Get the last error that occurred during playback, or null if none.
   */
  getLastError(): string | null {
    return this.lastError_
  }

  /**
   * Check if an error has occurred.
   */
  hasError(): boolean {
    return this.lastError_ !== null
  }

  /**
   * Check whether an audio player binary is available on the system.
   * Delegates to the shared isPlayerAvailable so detection logic lives in one
   * place. When no binary is given, reports whether ANY music player resolves.
   * @param player - Binary name to check; defaults to "any resolvable player".
   */
  static isPlayerAvailable(player?: string): boolean {
    if (player !== undefined) {
      return isPlayerAvailable(player)
    }
    return resolveMusicPlayer() !== null
  }
}

export { MusicManager }
