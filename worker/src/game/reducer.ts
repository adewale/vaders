// worker/src/game/reducer.ts
// Pure game reducer - all game logic flows through here

import type {
  GameState,
  GameStatus,
  Player,
  AlienEntity,
  BulletEntity,
  UFOEntity,
  ServerEvent,
  InputState,
} from '../../../shared/types'
import {
  LAYOUT,
  HITBOX,
  WIPE_TIMING,
  ALIEN_MOVE_STEP,
  ALIEN_DROP_STEP,
  UFO_SPAWN_PROBABILITY,
  ALIEN_BULLET_SKIP_INTERVAL,
  COUNTDOWN_SECONDS,
  SHOT_BUFFER_TICKS,
  getAliens,
  getBullets,
  getBarriers,
  getUFOs,
  seededRandom,
  constrainPlayerX,
  applyPlayerInput,
  checkPlayerHit,
  checkAlienHit,
  checkUfoHit,
  checkBarrierSegmentHit,
  createBarrierSegments,
} from '../../../shared/types'
import { announce, createWave, fireFlagship, loseLife, moveRaid, onDestroyed, resolveRaid } from './chapter'
import { chapterComplete, chapterWave, fleetRush, lastStand, peakRush } from '../../../shared/chapter'
import { createTeamStats } from '../../../shared/team'
import { getScaledConfig } from './scaling'

// ─── Game Actions ─────────────────────────────────────────────────────────────

export type GameAction =
  | { type: 'TICK' } // Fixed cadence, no deltaTime needed
  | { type: 'PLAYER_JOIN'; player: Player }
  | { type: 'PLAYER_LEAVE'; playerId: string }
  | { type: 'PLAYER_INPUT'; playerId: string; input: InputState }
  | { type: 'PLAYER_MOVE'; playerId: string; direction: 'left' | 'right' } // Discrete movement (one step)
  | { type: 'PLAYER_SHOOT'; playerId: string }
  | { type: 'PLAYER_READY'; playerId: string }
  | { type: 'PLAYER_UNREADY'; playerId: string }
  | { type: 'START_SOLO' }
  | { type: 'START_COUNTDOWN' }
  | { type: 'COUNTDOWN_TICK' }
  | { type: 'COUNTDOWN_CANCEL'; reason: string }

// ─── Reducer Result ───────────────────────────────────────────────────────────

export interface ReducerResult {
  state: GameState
  events: ServerEvent[] // Events to broadcast to clients
  persist: boolean // Whether to persist state
  scheduleAlarm?: number // Schedule DO alarm (ms from now)
}

// ─── State Machine ────────────────────────────────────────────────────────────

const TRANSITIONS: Record<GameStatus, Partial<Record<GameAction['type'], GameStatus>>> = {
  waiting: {
    PLAYER_JOIN: 'waiting',
    PLAYER_READY: 'waiting',
    PLAYER_UNREADY: 'waiting',
    PLAYER_INPUT: 'waiting',
    START_SOLO: 'wipe_hold',
    START_COUNTDOWN: 'countdown',
    PLAYER_LEAVE: 'waiting',
  },
  countdown: {
    COUNTDOWN_TICK: 'countdown',
    COUNTDOWN_CANCEL: 'waiting',
    PLAYER_LEAVE: 'waiting',
    PLAYER_INPUT: 'countdown',
    PLAYER_MOVE: 'countdown',
  },
  wipe_exit: {
    TICK: 'wipe_exit',
    PLAYER_INPUT: 'wipe_exit',
    PLAYER_LEAVE: 'wipe_exit',
  },
  wipe_hold: {
    TICK: 'wipe_hold',
    PLAYER_INPUT: 'wipe_hold',
    PLAYER_LEAVE: 'wipe_hold',
  },
  wipe_reveal: {
    TICK: 'wipe_reveal',
    PLAYER_INPUT: 'wipe_reveal',
    PLAYER_LEAVE: 'wipe_reveal',
  },
  playing: {
    TICK: 'playing',
    PLAYER_INPUT: 'playing',
    PLAYER_MOVE: 'playing',
    PLAYER_SHOOT: 'playing',
    PLAYER_LEAVE: 'playing',
  },
  game_over: {
    // Terminal for gameplay progression — no path back into a running game.
    // PLAYER_LEAVE is the one exception: a disconnect at the game-over screen
    // must still remove the player so playerCount can reach 0 and the room
    // (and its matchmaker registry entry) can be cleaned up. Without this the
    // room leaks forever — the same class as the phantom-player bug.
    PLAYER_LEAVE: 'game_over',
  },
}

export function canTransition(currentStatus: GameStatus, actionType: GameAction['type']): boolean {
  const allowed = TRANSITIONS[currentStatus]
  return actionType in allowed
}

// ─── Main Reducer ─────────────────────────────────────────────────────────────

export function gameReducer(state: GameState, action: GameAction): ReducerResult {
  // Guard transitions with state machine
  if (!canTransition(state.status, action.type)) {
    return { state, events: [], persist: false }
  }

  switch (action.type) {
    case 'TICK':
      // Handle wipe phase ticks separately
      if (state.status === 'wipe_exit' || state.status === 'wipe_hold' || state.status === 'wipe_reveal') {
        return wipeTickReducer(state)
      }
      return tickReducer(state)
    case 'PLAYER_JOIN':
      return playerJoinReducer(state, action.player)
    case 'PLAYER_LEAVE':
      return playerLeaveReducer(state, action.playerId)
    case 'PLAYER_INPUT':
      return inputReducer(state, action.playerId, action.input)
    case 'PLAYER_MOVE':
      return moveReducer(state, action.playerId, action.direction)
    case 'PLAYER_SHOOT':
      return shootReducer(state, action.playerId)
    case 'PLAYER_READY':
      return readyReducer(state, action.playerId)
    case 'PLAYER_UNREADY':
      return unreadyReducer(state, action.playerId)
    case 'START_SOLO':
      return startSoloReducer(state)
    case 'START_COUNTDOWN':
      return startCountdownReducer(state)
    case 'COUNTDOWN_TICK':
      return countdownTickReducer(state)
    case 'COUNTDOWN_CANCEL':
      return countdownCancelReducer(state, action.reason)
    default:
      return { state, events: [], persist: false }
  }
}

// ─── Action Reducers ──────────────────────────────────────────────────────────

function playerJoinReducer(state: GameState, player: Player): ReducerResult {
  const next = structuredClone(state)
  next.players[player.id] = player
  next.mode = Object.keys(next.players).length === 1 ? 'solo' : 'coop'

  return {
    state: next,
    events: [{ type: 'event', name: 'player_joined', data: { player } }],
    persist: true,
  }
}

function playerLeaveReducer(state: GameState, playerId: string): ReducerResult {
  const next = structuredClone(state)
  if (next.teamStats && next.status === 'playing' && next.players[playerId]) {
    next.teamStats.departureThisWave = true
  }
  delete next.players[playerId]
  next.readyPlayerIds = next.readyPlayerIds.filter((id) => id !== playerId)

  // Clean up bullets belonging to the departing player (A3: orphaned bullet cleanup)
  next.entities = next.entities.filter((e) => e.kind !== 'bullet' || e.ownerId !== playerId)

  const playerCount = Object.keys(next.players).length
  if (playerCount === 1) {
    next.mode = 'solo'
  }

  return {
    state: next,
    events: [{ type: 'event', name: 'player_left', data: { playerId } }],
    persist: true,
  }
}

function inputReducer(state: GameState, playerId: string, input: InputState): ReducerResult {
  const player = state.players[playerId]
  if (!player) return { state, events: [], persist: false }

  // Ignore input while dead or respawning
  if (!player.alive) return { state, events: [], persist: false }

  const next = structuredClone(state)
  const nextPlayer = next.players[playerId]

  // Store input state - movement is applied in tickReducer
  // Space Invaders style: instant response, no inertia
  nextPlayer.inputState = input

  return { state: next, events: [], persist: false }
}

/**
 * Discrete movement reducer - moves player immediately.
 * Used by terminals without Kitty keyboard protocol (no key release events).
 * Each key press/repeat moves, eliminating "skating" on release.
 *
 * Moves 2 cells per press to compensate for key repeat rate (~30ms)
 * being slower than continuous movement (1 cell per 33ms tick).
 */
const DISCRETE_MOVE_SPEED = 2

function moveReducer(state: GameState, playerId: string, direction: 'left' | 'right'): ReducerResult {
  const player = state.players[playerId]
  if (!player) return { state, events: [], persist: false }

  // Ignore input while dead or respawning
  if (!player.alive) return { state, events: [], persist: false }

  const next = structuredClone(state)
  const nextPlayer = next.players[playerId]

  // Move immediately (2 cells per press for snappy feel)
  nextPlayer.x = constrainPlayerX(nextPlayer.x, direction, DISCRETE_MOVE_SPEED)

  return { state: next, events: [], persist: false }
}

/**
 * Input buffering for the fire button.
 *
 * A shot pressed during the last SHOT_BUFFER_TICKS of the cooldown is queued
 * (one at most) and fired by the tick reducer the moment the cooldown ends,
 * instead of being silently dropped. The fire rate is unchanged: shots are
 * still at least `playerCooldownTicks` apart. Only presses earlier than the
 * window (a near-double-tap) are dropped.
 *
 * 4 ticks ≈ 133ms at 30Hz, inside the usual 100–200ms buffering range and
 * shorter than the 6-tick (200ms) cooldown, so a queued shot never fires
 * long after the player meant it.
 */
export { SHOT_BUFFER_TICKS }

/** Spawn a player bullet at the ship's centre and start the cooldown. Mutates `next`. */
function spawnPlayerBullet(next: GameState, playerId: string): void {
  const player = next.players[playerId]
  player.lastShotTick = next.tick
  player.shotQueuedTick = null

  // Create bullet - ID will be assigned by shell
  // NOTE: player.x is the CENTER of the sprite (not left edge)
  // The client renders sprites with: leftEdge = player.x - SPRITE_WIDTH/2
  // So bullet.x = player.x places the bullet at the visual center
  const bullet: BulletEntity = {
    kind: 'bullet',
    id: `b_${next.tick}_${playerId}`, // Unique bullet ID
    x: player.x, // player.x IS the center, no offset needed
    y: LAYOUT.PLAYER_Y - LAYOUT.BULLET_SPAWN_OFFSET,
    ownerId: playerId,
    dy: -1, // Moving up
  }

  next.entities.push(bullet)
  player.shots = (player.shots ?? 0) + 1
  if (next.teamStats) next.teamStats.shotsFired++
}

function shootReducer(state: GameState, playerId: string): ReducerResult {
  const player = state.players[playerId]
  if (!player?.alive) return { state, events: [], persist: false }

  // Check cooldown
  const sinceShot = state.tick - player.lastShotTick
  if (sinceShot < state.config.playerCooldownTicks) {
    const remaining = state.config.playerCooldownTicks - sinceShot
    // Inside the buffer window and nothing queued yet: queue it.
    if (remaining <= SHOT_BUFFER_TICKS && (player.shotQueuedTick ?? null) === null) {
      const next = structuredClone(state)
      next.players[playerId].shotQueuedTick = next.tick
      return { state: next, events: [], persist: false }
    }
    return { state, events: [], persist: false }
  }

  const next = structuredClone(state)
  spawnPlayerBullet(next, playerId)

  return { state: next, events: [], persist: false }
}

function readyReducer(state: GameState, playerId: string): ReducerResult {
  const player = state.players[playerId]
  if (!player) return { state, events: [], persist: false }
  if (state.readyPlayerIds.includes(playerId)) return { state, events: [], persist: false }

  const next = structuredClone(state)
  next.readyPlayerIds.push(playerId)

  return {
    state: next,
    events: [{ type: 'event', name: 'player_ready', data: { playerId } }],
    persist: true,
  }
}

function unreadyReducer(state: GameState, playerId: string): ReducerResult {
  const player = state.players[playerId]
  if (!player) return { state, events: [], persist: false }
  if (!state.readyPlayerIds.includes(playerId)) return { state, events: [], persist: false }

  const next = structuredClone(state)
  next.readyPlayerIds = next.readyPlayerIds.filter((id) => id !== playerId)

  return {
    state: next,
    events: [{ type: 'event', name: 'player_unready', data: { playerId } }],
    persist: true,
  }
}

function startSoloReducer(state: GameState): ReducerResult {
  if (Object.keys(state.players).length !== 1) {
    return { state, events: [], persist: false }
  }

  const next = structuredClone(state)
  next.status = 'wipe_hold' // Skip exit, go straight to hold for game start
  next.mode = 'solo'
  next.teamStats = undefined
  // Lives come from the difficulty snapshot (3 with DEFAULT_DIFFICULTY)
  const scaled = getScaledConfig(1, 1, next.difficulty)
  next.maxLives = scaled.lives
  next.lives = scaled.lives
  // Patch all players' lives to match solo config
  for (const player of Object.values(next.players)) {
    player.lives = next.lives
  }
  next.tick = 0
  next.wipeTicksRemaining = WIPE_TIMING.HOLD_TICKS
  next.wipeWaveNumber = 1

  return {
    state: next,
    events: [{ type: 'event', name: 'game_start', data: undefined }],
    persist: true,
  }
}

function startCountdownReducer(state: GameState): ReducerResult {
  const playerCount = Object.keys(state.players).length
  if (playerCount < 2 || state.readyPlayerIds.length !== playerCount) {
    return { state, events: [], persist: false }
  }

  const next = structuredClone(state)
  next.status = 'countdown'
  next.countdownRemaining = COUNTDOWN_SECONDS

  return {
    state: next,
    events: [{ type: 'event', name: 'countdown_tick', data: { count: COUNTDOWN_SECONDS } }],
    persist: true,
  }
}

function countdownTickReducer(state: GameState): ReducerResult {
  if (state.countdownRemaining === null) return { state, events: [], persist: false }

  const next = structuredClone(state)
  next.countdownRemaining = state.countdownRemaining - 1

  if (next.countdownRemaining <= 0) {
    // Transition to wipe_hold (skip exit for game start)
    next.status = 'wipe_hold'
    next.countdownRemaining = null
    next.teamStats = next.mode === 'coop' ? createTeamStats() : undefined
    next.wipeTicksRemaining = WIPE_TIMING.HOLD_TICKS
    next.wipeWaveNumber = 1
    return {
      state: next,
      events: [{ type: 'event', name: 'game_start', data: undefined }],
      persist: true,
    }
  }

  return {
    state: next,
    events: [{ type: 'event', name: 'countdown_tick', data: { count: next.countdownRemaining } }],
    persist: false,
  }
}

function countdownCancelReducer(state: GameState, reason: string): ReducerResult {
  const next = structuredClone(state)
  next.status = 'waiting'
  next.countdownRemaining = null

  return {
    state: next,
    events: [{ type: 'event', name: 'countdown_cancelled', data: { reason } }],
    persist: true,
  }
}

// ─── Wipe Tick Reducer ─────────────────────────────────────────────────────────

function wipeTickReducer(state: GameState): ReducerResult {
  const next = structuredClone(state)
  next.tick++

  const events: ServerEvent[] = []
  let persist = false

  // Decrement wipe countdown
  if (next.wipeTicksRemaining !== null) {
    next.wipeTicksRemaining--

    if (next.wipeTicksRemaining <= 0) {
      // Transition to next wipe phase - persist on status changes
      persist = true
      switch (next.status) {
        case 'wipe_exit':
          // Exit complete → hold with wave title
          next.status = 'wipe_hold'
          delete next.chapter
          // Each chapter starts with fresh cover. Without it, a long match
          // is fought in the open from the first flagship onwards.
          if (chapterComplete(next.wave) && next.difficulty.arc?.repairShelters) {
            for (const barrier of getBarriers(next.entities)) barrier.segments = createBarrierSegments()
          }
          if (next.teamStats) next.teamStats.lastAward = null
          next.wipeTicksRemaining = WIPE_TIMING.HOLD_TICKS
          break

        case 'wipe_hold': {
          // Hold complete → reveal (create aliens with entering=true)
          next.status = 'wipe_reveal'
          next.wipeTicksRemaining = WIPE_TIMING.REVEAL_TICKS
          // Spawn the wave's alien formation when entering wipe_reveal
          const playerCount = Object.keys(next.players).length
          // A co-op match retains team stats even if a departure leaves one ship.
          const solo = next.mode === 'solo' && !next.teamStats
          const scaled = getScaledConfig(playerCount, next.wave, next.difficulty, solo)
          const fleet = createWave(next, scaled)
          next.entities.push(...fleet)
          if (peakRush(next.wave, next.difficulty)) next.march = { fleet: fleet.length }
          // Mark all aliens as entering
          for (const entity of next.entities) {
            if (entity.kind === 'alien') {
              entity.entering = true
            }
          }
          break
        }

        case 'wipe_reveal':
          // Reveal complete → playing (set entering=false)
          next.status = 'playing'
          if (chapterWave(next.wave) >= 4) next.chapter = { started: next.tick }
          next.wipeTicksRemaining = null
          next.wipeWaveNumber = null
          // Clear entering flag on all aliens
          for (const entity of next.entities) {
            if (entity.kind === 'alien') {
              entity.entering = false
            }
          }
          // Clear all players' input state so movement from previous wave doesn't carry over
          for (const player of Object.values(next.players)) {
            player.inputState = { left: false, right: false }
          }
          break
      }
    }
  }

  return {
    state: next,
    events,
    persist,
  }
}

// ─── Tick Reducer (Main Game Loop) ────────────────────────────────────────────

function recordWaveClear(next: GameState, finalShooter: string | null): void {
  const stats = next.teamStats
  if (!stats) return
  const players = Object.values(next.players)
  stats.lastAward = null
  // A removed seat or a disconnected ship must never stand in for a downed teammate.
  if (players.length >= 2 && !stats.departureThisWave && players.every((p) => p.rejoinUntil == null)) {
    const living = players.filter((p) => p.alive)
    // Eliminated teammates can carry over from an earlier wave. Count both
    // achievements on a deathless save, showing the save on the clear screen.
    if (stats.deathsThisWave === 0) {
      stats.perfectWaves++
      stats.lastAward = { wave: next.wave, kind: 'perfect' }
    }
    const survivor = lastStand(next)
    if (survivor) {
      survivor.savedWave = next.wave
      announce(next, 'save', `P${survivor.slot} SAVED THE SQUAD`)
      for (const player of players) {
        if (player === survivor) continue
        player.lives = 1
        player.alive = true
        player.respawnAtTick = null
        player.invulnerableUntilTick =
          next.tick +
          WIPE_TIMING.EXIT_TICKS +
          WIPE_TIMING.HOLD_TICKS +
          WIPE_TIMING.REVEAL_TICKS +
          next.config.invulnerabilityTicks
      }
    }
    if (survivor || (living.length === 1 && living[0].id === finalShooter)) {
      stats.lastPlayerSaves++
      stats.lastAward = { wave: next.wave, kind: 'save' }
    }
  }
  stats.deathsThisWave = 0
  stats.departureThisWave = false
}

// Airborne aliens draw over the formation in entity order. A shot should
// hit the topmost visible attacker. Keep the classic first-hit rule otherwise.
function shotTarget(bullet: BulletEntity, aliens: AlienEntity[], raid: boolean) {
  let target: AlienEntity | undefined
  for (const alien of aliens) {
    if (!alien.alive || !checkAlienHit(bullet.x, bullet.y, alien.x, alien.y)) continue
    if (!raid) return alien
    if (!target || (alien.flight && alien.flight.phase !== 'warning')) target = alien
  }
  return target
}

function tickReducer(state: GameState): ReducerResult {
  if (state.status !== 'playing') {
    return { state, events: [], persist: false }
  }

  const next = structuredClone(state)
  next.tick++

  const events: ServerEvent[] = []
  const playerCount = Object.keys(next.players).length
  const scaled = getScaledConfig(playerCount, next.wave, next.difficulty, playerCount === 1, fleetRush(next))

  // 1. Apply player movement from held input
  for (const player of Object.values(next.players)) {
    if (!player.alive) {
      if (player.rescueY != null) player.rescueY++
      // Check respawn - player respawns at death position
      if (player.respawnAtTick !== null && next.tick >= player.respawnAtTick) {
        player.alive = true
        delete player.rescueY
        player.respawnAtTick = null
        player.invulnerableUntilTick = next.tick + next.config.invulnerabilityTicks
        // Clear input state on respawn - player must press keys again to move
        player.inputState = { left: false, right: false }
        events.push({ type: 'event', name: 'player_respawned', data: { playerId: player.id } })
      }
      continue
    }

    // Space Invaders style movement: instant response, no inertia
    // Ship moves while key is held, stops immediately when released
    player.x = applyPlayerInput(player.x, player.inputState, next.config.playerMoveSpeed)
  }

  // 2. Move aliens (before bullets/collisions so collision checks use rendered positions)
  const aliens = getAliens(next.entities)
  const barriers = getBarriers(next.entities)

  const stage = chapterWave(next.wave)
  const gallery = stage === 6 && !!next.chapter
  // A quickening fleet counts from its last step. Taking the tick modulo an
  // interval that has just shortened could step twice in quick succession.
  const interval = scaled.alienMoveIntervalTicks
  const due = next.march?.at === undefined ? next.tick % interval === 0 : next.tick - next.march.at >= interval
  if (!gallery && due) {
    if (next.march) next.march.at = next.tick
    const liveAliens = aliens.filter((a) => a.alive)

    // Check if we need to change direction
    let hitWall = false
    for (const alien of liveAliens) {
      const nextX = (alien.flight?.homeX ?? alien.x) + next.alienDirection * ALIEN_MOVE_STEP
      if (nextX <= LAYOUT.ALIEN_MIN_X || nextX >= LAYOUT.ALIEN_MAX_X) {
        hitWall = true
        break
      }
    }

    if (hitWall) {
      next.alienDirection = (next.alienDirection * -1) as 1 | -1
      for (const alien of liveAliens) {
        if (alien.flight) alien.flight.homeY += ALIEN_DROP_STEP
        else alien.y += ALIEN_DROP_STEP
      }
    } else {
      for (const alien of liveAliens) {
        if (alien.flight) alien.flight.homeX += next.alienDirection * ALIEN_MOVE_STEP
        else alien.x += next.alienDirection * ALIEN_MOVE_STEP
      }
    }

    // Alien-barrier collision: aliens destroy barrier segments on contact
    // Uses HITBOX constants consistently for collision detection
    for (const alien of liveAliens) {
      if (alien.flight) continue
      let hitBarrier = false
      for (const barrier of barriers) {
        if (hitBarrier) break
        for (const seg of barrier.segments) {
          if (seg.health <= 0) continue

          // Segment position (matching visual rendering with segment size multiplier)
          const segX = barrier.x + seg.offsetX * HITBOX.BARRIER_SEGMENT_WIDTH
          const segY = LAYOUT.BARRIER_Y + seg.offsetY * HITBOX.BARRIER_SEGMENT_HEIGHT

          // Check if alien sprite overlaps segment (AABB overlap)
          // Alien occupies [alien.x, alien.x + width) x [alien.y, alien.y + height)
          // Segment occupies [segX, segX + width) x [segY, segY + height)
          const alienRight = alien.x + HITBOX.ALIEN_WIDTH
          const alienBottom = alien.y + HITBOX.ALIEN_HEIGHT
          const segRight = segX + HITBOX.BARRIER_SEGMENT_WIDTH
          const segBottom = segY + HITBOX.BARRIER_SEGMENT_HEIGHT

          if (alien.x < segRight && alienRight > segX && alien.y < segBottom && alienBottom > segY) {
            // Alien destroys the barrier segment completely
            seg.health = 0
            hitBarrier = true
            break // B4: aliens only damage one segment at a time
          }
        }
      }
    }

    // Game over if aliens reach player level (invasion)
    for (const alien of liveAliens) {
      if (!alien.flight && alien.y + HITBOX.ALIEN_HEIGHT >= LAYOUT.PLAYER_Y) {
        // Invasion! Game over regardless of lives
        next.status = 'game_over'
        next.result = 'defeat'
        next.lives = 0
        events.push({ type: 'event', name: 'invasion', data: undefined })
        return { state: next, events, persist: true }
      }
    }
  }

  if (next.chapter) moveRaid(next, aliens, scaled.attackPace)

  // 3. Move bullets
  const bullets = getBullets(next.entities)
  for (const bullet of bullets) {
    // Player bullets (dy=-1) move every tick
    // Alien bullets (dy=1) skip 1 out of every ALIEN_BULLET_SKIP_INTERVAL ticks (20% slower)
    if (bullet.dy === -1 || next.tick % ALIEN_BULLET_SKIP_INTERVAL !== 0) {
      bullet.y += bullet.dy * next.config.baseBulletSpeed
    }
  }

  // 4. Check collisions (aliens already at their rendered positions)
  // Track consumed bullets to avoid double-counting across collision phases
  const consumedBullets = new Set<string>()

  // Bullet-alien collisions
  let lastAlienHitBy: string | null = null
  for (const bullet of bullets) {
    if (bullet.dy !== -1) continue // Only player bullets hit aliens
    const alien = shotTarget(bullet, aliens, !!next.chapter)
    if (!alien) continue

    bullet.y = -100
    consumedBullets.add(bullet.id)
    const shooter = bullet.ownerId ? next.players[bullet.ownerId] : undefined
    if (shooter) {
      shooter.hits = (shooter.hits ?? 0) + 1
      if (next.teamStats) next.teamStats.hits++
    }
    if (alien.hp && alien.hp > 1) {
      alien.hp--
      alien.hitTick = next.tick
      continue
    }
    alien.alive = false
    lastAlienHitBy = bullet.ownerId
    const points = alien.points + onDestroyed(next, alien, shooter, aliens)
    next.score += points
    if (shooter) shooter.kills++

    events.push({
      type: 'event',
      name: 'alien_killed',
      data: { alienId: alien.id, playerId: bullet.ownerId },
    })
    events.push({
      type: 'event',
      name: 'score_awarded',
      data: { playerId: bullet.ownerId, points, source: 'alien' },
    })
  }

  // Bullet-UFO collisions
  const currentUfos = getUFOs(next.entities)
  for (const bullet of bullets) {
    if (bullet.dy !== -1) continue // Only player bullets hit UFOs
    if (consumedBullets.has(bullet.id)) continue

    for (const ufo of currentUfos) {
      if (!ufo.alive) continue

      if (checkUfoHit(bullet.x, bullet.y, ufo.x, ufo.y)) {
        ufo.alive = false
        bullet.y = -100 // Mark for removal
        consumedBullets.add(bullet.id)

        // Award mystery points
        next.score += ufo.points
        if (bullet.ownerId && next.players[bullet.ownerId]) {
          const shooter = next.players[bullet.ownerId]
          shooter.kills++
          shooter.hits = (shooter.hits ?? 0) + 1
          if (next.teamStats) next.teamStats.hits++
        }

        events.push({
          type: 'event',
          name: 'score_awarded',
          data: { playerId: bullet.ownerId, points: ufo.points, source: 'ufo' },
        })
        break
      }
    }
  }

  // Bullet-player collisions (alien bullets)
  for (const bullet of bullets) {
    if (bullet.dy !== 1) continue // Only alien bullets hit players
    if (consumedBullets.has(bullet.id)) continue

    for (const player of Object.values(next.players)) {
      if (!player.alive) continue
      if (player.invulnerableUntilTick !== null && next.tick < player.invulnerableUntilTick) continue

      if (checkPlayerHit(bullet.x, bullet.y, player.x, LAYOUT.PLAYER_Y)) {
        bullet.y = 100 // Mark for removal
        consumedBullets.add(bullet.id)
        loseLife(next, player, events)
        break
      }
    }
  }

  if (next.chapter && !gallery) resolveRaid(next, aliens, events)

  // Bullet-barrier collisions
  // Segments are rendered at 2x spacing to match visual position
  for (const bullet of bullets) {
    if (consumedBullets.has(bullet.id)) continue

    for (const barrier of barriers) {
      if (consumedBullets.has(bullet.id)) break

      for (const seg of barrier.segments) {
        if (seg.health <= 0) continue

        // Match visual rendering: offset * segment_size
        const segX = barrier.x + seg.offsetX * HITBOX.BARRIER_SEGMENT_WIDTH
        const segY = LAYOUT.BARRIER_Y + seg.offsetY * HITBOX.BARRIER_SEGMENT_HEIGHT

        if (checkBarrierSegmentHit(bullet.x, bullet.y, segX, segY)) {
          seg.health = Math.max(0, seg.health - 1) as 0 | 1 | 2 | 3 | 4
          bullet.y = bullet.dy === -1 ? -100 : 100 // Mark for removal
          consumedBullets.add(bullet.id)
          break
        }
      }
    }
  }

  // Remove off-screen and destroyed bullets
  next.entities = next.entities.filter((e) => e.kind !== 'bullet' || (e.y > 0 && e.y < next.config.height))

  // 5. Alien shooting (seeded RNG) - skip if aliens are entering, disabled, or all players dead
  // Note: uses `aliens` from step 2 (already moved this tick)
  const liveAliens = aliens.filter((a) => a.alive)
  const aliensEntering = liveAliens.some((a) => a.entering)
  const allPlayersDead = Object.values(next.players).every((p) => !p.alive)

  const canFire =
    !gallery &&
    !aliensEntering &&
    !next.alienShootingDisabled &&
    !allPlayersDead &&
    next.tick >= (next.chapter?.disruptedUntil ?? 0)
  if (stage === 8) fireFlagship(next, liveAliens, canFire, scaled.attackPace)
  if (canFire) {
    // Find bottom-row aliens (can shoot)
    const bottomAliens: AlienEntity[] = []
    const colToBottomAlien = new Map<number, AlienEntity>()
    for (const alien of liveAliens) {
      if (alien.flight || alien.role === 'wing' || alien.role === 'core') continue
      const existing = colToBottomAlien.get(alien.col)
      if (!existing || alien.row > existing.row) {
        colToBottomAlien.set(alien.col, alien)
      }
    }
    for (const alien of colToBottomAlien.values()) {
      bottomAliens.push(alien)
    }

    // Each bottom alien has a chance to shoot
    // NOTE: Unlike players, alien.x IS the left edge (aliens use left-edge coordinates)
    // So we DO need to add ALIEN_WIDTH/2 to get the center for bullet spawning
    for (const alien of bottomAliens) {
      if (seededRandom(next) < scaled.alienShootProbability) {
        const bullet: BulletEntity = {
          kind: 'bullet',
          id: `ab_${next.tick}_${alien.id}`,
          x: alien.x + Math.floor(LAYOUT.ALIEN_WIDTH / 2), // Left edge + offset = center
          y: alien.y + HITBOX.ALIEN_HEIGHT, // Below alien sprite
          ownerId: null, // Alien bullet
          dy: 1, // Moving down
        }
        next.entities.push(bullet)
      }
    }
  }

  // 6. UFO spawning and movement
  // Note: UFO collision was already checked in step 4
  const ufos = getUFOs(next.entities)
  const activeUfo = ufos.find((u) => u.alive)

  // Move existing UFO
  if (activeUfo) {
    activeUfo.x += activeUfo.direction * 1 // UFO moves 1 cell per tick
    // Remove if off-screen
    if (activeUfo.x < -3 || activeUfo.x > next.config.width + 3) {
      activeUfo.alive = false
    }
  }

  // Spawn new UFO (only if none active, ~0.5% chance per tick = roughly every 6-7 seconds)
  if (!gallery && stage !== 8 && !activeUfo && seededRandom(next) < UFO_SPAWN_PROBABILITY) {
    const direction = seededRandom(next) < 0.5 ? 1 : (-1 as 1 | -1)
    const startX = direction === 1 ? -3 : next.config.width + 3
    const mysteryPoints = [50, 100, 150, 200, 300][Math.floor(seededRandom(next) * 5)]

    const ufo: UFOEntity = {
      kind: 'ufo',
      id: `ufo_${next.tick}`,
      x: startX,
      y: 1,
      direction,
      alive: true,
      points: mysteryPoints,
    }
    next.entities.push(ufo)
    events.push({ type: 'event', name: 'ufo_spawn', data: { x: startX } })
  }

  // Remove dead UFOs
  next.entities = next.entities.filter((e) => e.kind !== 'ufo' || e.alive)

  // Remove dead aliens (cleanup to prevent memory leak)
  next.entities = next.entities.filter((e) => e.kind !== 'alien' || e.alive)

  // 6b. Fire buffered shots whose cooldown has ended (see SHOT_BUFFER_TICKS).
  // Spawned at the end of the tick, exactly as if the press had arrived just
  // after it, so a buffered bullet travels like any other. A queued shot that
  // could not fire within the window (death, a stale queue from a status
  // change) is discarded rather than fired late.
  if (next.status === 'playing') {
    for (const player of Object.values(next.players)) {
      const queuedAt = player.shotQueuedTick ?? null
      if (queuedAt === null) continue
      if (!player.alive || next.tick - queuedAt > SHOT_BUFFER_TICKS + 1) {
        player.shotQueuedTick = null
        continue
      }
      if (next.tick - player.lastShotTick >= next.config.playerCooldownTicks) {
        spawnPlayerBullet(next, player.id)
      }
    }
  }

  // 7. Check end conditions
  // Note: invasion game-over is checked in step 2 (alien movement)
  // Include shards born during collision resolution, absent from liveAliens.
  const allAliensKilled = !next.entities.some((e) => e.kind === 'alien' && e.alive)

  // Check if any enemy reached bottom
  const aliensReachedBottom = next.entities.some(
    (a) => a.kind === 'alien' && a.alive && !a.flight && a.y >= LAYOUT.GAME_OVER_Y,
  )
  // Game over when all players are dead AND have no lives remaining
  const allPlayersOutOfLives = Object.values(next.players).every((p) => !p.alive && p.lives <= 0)

  let waveCompleted = false
  // A final hit still scores, but a team with no respawns cannot advance.
  // If a captor was the last kill, let its prisoner land before the wipe.
  const rescuing = Object.values(next.players).some((p) => p.rescueY != null)
  if (allAliensKilled && rescuing) {
    // Do not leave enemy shots live on an already-cleared board during
    // the short descent, or an ally can die solely because of a rescue.
    next.entities = getBarriers(next.entities)
  } else if (allAliensKilled && !allPlayersOutOfLives) {
    recordWaveClear(next, lastAlienHitBy)
    events.push({ type: 'event', name: 'wave_complete', data: { wave: next.wave } })
    // Advance to the next wave in the same tick. Keep only barriers (drop
    // bullets and dead aliens) and start the wave transition wipe
    // (exit → hold → reveal); the new formation spawns at wipe_reveal.
    waveCompleted = true
    delete next.march // The music relaxes with the last explosion.
    next.wave++
    next.entities = [...getBarriers(next.entities)]
    next.alienDirection = 1
    next.status = 'wipe_exit'
    next.wipeTicksRemaining = WIPE_TIMING.EXIT_TICKS
    next.wipeWaveNumber = next.wave
  } else if (aliensReachedBottom || allPlayersOutOfLives) {
    next.status = 'game_over'
    next.result = 'defeat'
    // B6: Ensure lives reflects actual state at game_over
    next.lives = 0
    events.push({ type: 'event', name: 'game_over', data: { result: 'defeat' } })
  }

  return {
    state: next,
    events,
    persist: waveCompleted, // Only persist on key transitions
  }
}
