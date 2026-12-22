// worker/src/game/scaling.ts
// Player count scaling logic

import type { DifficultyConfig, GameConfig, ScaledConfig, GameState } from '../../../shared/types'
import {
  CHAPTER_WAVES,
  LAYOUT,
  ALIEN_MOVE_STEP,
  ALIEN_DROP_STEP,
  getBullets,
  getAliens,
  applyPlayerInput,
} from '../../../shared/types'
import { chapterWave } from '../../../shared/chapter'

/**
 * Resolve the effective game parameters for a player count and wave from a
 * DifficultyConfig document (see specs/difficulty-tuning-spec.md §2.3).
 *
 * Speed and fire rate ramps (both zero by default):
 *   speedMult(wave) = speedMult * (1 + speedPctPerWave * (min(wave, maxWaveForRamp) - 1))
 *   shootMult(wave) = shootMult * (1 + shootPctPerWave * (min(wave, maxWaveForRamp) - 1))
 *
 * An `arc` then shapes fire across the chapter. `rush` is the live value of
 * fleetRush(). Adding it to the march speed, not multiplying, gives every crew
 * the same quickening, so a four-player fleet can't outrun its defenders.
 */
export function getScaledConfig(
  playerCount: number,
  wave: number,
  difficulty: DifficultyConfig,
  solo = playerCount === 1,
  rush = 0,
): ScaledConfig {
  // Out-of-range player counts (0, 5, …) fall back to the 1-player entry,
  // matching the old hardcoded table's `?? scaleTable[1]` behavior.
  const entry = difficulty.perPlayerCount[playerCount as 1 | 2 | 3 | 4] ?? difficulty.perPlayerCount[1]

  const { speedPctPerWave, shootPctPerWave, maxWaveForRamp, soloStartCols } = difficulty.waveRamp
  const rampWaves = Math.min(wave, maxWaveForRamp) - 1
  const speedMult = entry.speedMult * (1 + speedPctPerWave * rampWaves)
  const shootMult = entry.shootMult * (1 + shootPctPerWave * rampWaves)

  const { arc } = difficulty
  const teammates = Math.max(0, Math.min(4, playerCount) - 1)
  const chapters = arc ? Math.min(arc.maxChapters, Math.floor((wave - 1) / CHAPTER_WAVES)) : 0
  const fire = arc
    ? (arc.opening[wave - 1] ?? arc.fire[chapterWave(wave) - 1]) *
      (1 + arc.chapterFire * chapters) *
      (1 + arc.rushFire * rush)
    : 1
  // Older snapshots and custom configs without a solo ramp keep their original width.
  const alienCols =
    solo && soloStartCols !== undefined ? Math.min(entry.cols, soloStartCols + 2 * rampWaves) : entry.cols

  // GameRoom and the simulator give each player this many lives.
  // The 'per-player' config mode scales that grant by group size.
  const lives = difficulty.livesMode === 'per-player' ? entry.lives * playerCount : entry.lives

  return {
    alienMoveIntervalTicks: Math.max(1, Math.floor(difficulty.base.alienMoveIntervalTicks / (speedMult + rush))),
    alienShootProbability: difficulty.base.alienShootRate * shootMult * fire, // Per occupied column per tick
    alienCols,
    alienRows: entry.rows,
    lives,
    barriers: entry.barriers,
    flagshipHull: arc
      ? arc.flagshipHull + arc.flagshipHullPerPlayer * teammates + arc.flagshipHullPerChapter * chapters
      : 1,
    attackPace: arc ? 1 + arc.attackPacePerPlayer * teammates + arc.attackPacePerChapter * chapters : 1,
    // Six ranks fit above the shelters. The flagship takes two of them.
    escortRows: Math.min(4, 2 + (arc?.flagshipEscortsPerChapter ?? 0) * chapters),
  }
}

export function getPlayerSpawnX(slot: number, playerCount: number, screenWidth: number): number {
  const positions: Record<number, number[]> = {
    1: [Math.floor(screenWidth / 2)],
    2: [Math.floor(screenWidth / 3), Math.floor((2 * screenWidth) / 3)],
    3: [Math.floor(screenWidth / 4), Math.floor(screenWidth / 2), Math.floor((3 * screenWidth) / 4)],
    4: [
      Math.floor(screenWidth / 5),
      Math.floor((2 * screenWidth) / 5),
      Math.floor((3 * screenWidth) / 5),
      Math.floor((4 * screenWidth) / 5),
    ],
  }
  return positions[playerCount]?.[slot - 1] ?? Math.floor(screenWidth / 2)
}

// Pure movement-only tick for testing (no collisions, shooting, waves, etc.)
// Does NOT validate full game loop - only tests basic movement physics
export function tickMovementOnly(state: GameState, config: GameConfig): GameState {
  const playerCount = Object.keys(state.players).length
  const scaled = getScaledConfig(playerCount, state.wave, state.difficulty)

  // Clone state to avoid mutation
  const next = structuredClone(state)
  next.tick++

  // Process player input using shared utility
  for (const player of Object.values(next.players)) {
    if (!player.alive) continue
    player.x = applyPlayerInput(player.x, player.inputState, config.playerMoveSpeed)
  }

  // Move bullets using shared filter helper
  const bullets = getBullets(next.entities)
  for (const bullet of bullets) {
    bullet.y += bullet.dy * config.baseBulletSpeed
  }

  // Remove off-screen bullets (y <= 0 is top, y >= height is bottom)
  next.entities = next.entities.filter((e) => e.kind !== 'bullet' || (e.y > 0 && e.y < config.height))

  // Move aliens (if on move interval) using shared filter helper
  if (next.tick % scaled.alienMoveIntervalTicks === 0) {
    const aliens = getAliens(next.entities).filter((a) => a.alive)
    for (const alien of aliens) {
      alien.x += next.alienDirection * ALIEN_MOVE_STEP
    }
    // Check for wall collision and reverse
    const hitWall = aliens.some((a) => a.x <= LAYOUT.ALIEN_MIN_X || a.x >= LAYOUT.ALIEN_MAX_X)
    if (hitWall) {
      next.alienDirection = (next.alienDirection * -1) as 1 | -1
      for (const alien of aliens) {
        alien.y += ALIEN_DROP_STEP
      }
    }
  }

  return next
}
