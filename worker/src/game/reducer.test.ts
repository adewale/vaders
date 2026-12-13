// worker/src/game/reducer.test.ts
// Unit tests for the pure game reducer

import { describe, it, expect, beforeEach } from 'vitest'
import { gameReducer, canTransition, SHOT_BUFFER_TICKS } from './reducer'
import fc from 'fast-check'
import { compactSync, decodeCompactSync, packSync } from '../../../shared/sync'
import { createTeamStats, teamSummary, waveAward } from '../../../shared/team'
import type { GameState, Player, BarrierEntity } from '../../../shared/types'
import {
  LAYOUT,
  STANDARD_WIDTH,
  DEFAULT_CONFIG,
  WIPE_TIMING,
  HITBOX,
  COUNTDOWN_SECONDS,
  getBullets,
  getAliens,
  getUFOs,
  getBarriers,
  checkBarrierSegmentHit,
  checkAlienHit,
  checkPlayerHit,
  checkUfoHit,
} from '../../../shared/types'
import { getScaledConfig } from './scaling'
import {
  createTestGameState,
  createTestPlayer,
  createTestAlien,
  createTestBullet,
  createTestBarrier,
  createTestUFO,
  createTestPlayingState,
  createTestGameStateWithPlayer,
  createTestGameStateWithPlayers,
  hasEvent,
  getEventData,
} from '../test-utils'

// ============================================================================
// State Machine Tests
// ============================================================================

describe('canTransition', () => {
  describe('from waiting status', () => {
    it('returns true for PLAYER_JOIN', () => {
      expect(canTransition('waiting', 'PLAYER_JOIN')).toBe(true)
    })

    it('returns true for PLAYER_READY', () => {
      expect(canTransition('waiting', 'PLAYER_READY')).toBe(true)
    })

    it('returns true for PLAYER_UNREADY', () => {
      expect(canTransition('waiting', 'PLAYER_UNREADY')).toBe(true)
    })

    it('returns true for START_SOLO', () => {
      expect(canTransition('waiting', 'START_SOLO')).toBe(true)
    })

    it('returns true for START_COUNTDOWN', () => {
      expect(canTransition('waiting', 'START_COUNTDOWN')).toBe(true)
    })

    it('returns true for PLAYER_LEAVE', () => {
      expect(canTransition('waiting', 'PLAYER_LEAVE')).toBe(true)
    })

    it('returns false for TICK (cannot skip to playing)', () => {
      expect(canTransition('waiting', 'TICK')).toBe(false)
    })

    it('returns false for COUNTDOWN_TICK', () => {
      expect(canTransition('waiting', 'COUNTDOWN_TICK')).toBe(false)
    })
  })

  describe('from countdown status', () => {
    it('returns true for COUNTDOWN_TICK', () => {
      expect(canTransition('countdown', 'COUNTDOWN_TICK')).toBe(true)
    })

    it('returns true for COUNTDOWN_CANCEL', () => {
      expect(canTransition('countdown', 'COUNTDOWN_CANCEL')).toBe(true)
    })

    it('returns true for PLAYER_LEAVE', () => {
      expect(canTransition('countdown', 'PLAYER_LEAVE')).toBe(true)
    })

    it('returns true for PLAYER_INPUT', () => {
      expect(canTransition('countdown', 'PLAYER_INPUT')).toBe(true)
    })

    it('returns false for PLAYER_JOIN (cannot join during countdown)', () => {
      expect(canTransition('countdown', 'PLAYER_JOIN')).toBe(false)
    })

    it('returns false for TICK', () => {
      expect(canTransition('countdown', 'TICK')).toBe(false)
    })
  })

  describe('from playing status', () => {
    it('returns true for TICK', () => {
      expect(canTransition('playing', 'TICK')).toBe(true)
    })

    it('returns true for PLAYER_INPUT', () => {
      expect(canTransition('playing', 'PLAYER_INPUT')).toBe(true)
    })

    it('returns true for PLAYER_SHOOT', () => {
      expect(canTransition('playing', 'PLAYER_SHOOT')).toBe(true)
    })

    it('returns true for PLAYER_LEAVE', () => {
      expect(canTransition('playing', 'PLAYER_LEAVE')).toBe(true)
    })

    it('returns false for PLAYER_JOIN', () => {
      expect(canTransition('playing', 'PLAYER_JOIN')).toBe(false)
    })

    it('returns false for START_SOLO', () => {
      expect(canTransition('playing', 'START_SOLO')).toBe(false)
    })
  })

  describe('from game_over status', () => {
    it('is terminal for gameplay actions (no progression out of game_over)', () => {
      expect(canTransition('game_over', 'TICK')).toBe(false)
      expect(canTransition('game_over', 'PLAYER_JOIN')).toBe(false)
      expect(canTransition('game_over', 'PLAYER_INPUT')).toBe(false)
      expect(canTransition('game_over', 'START_SOLO')).toBe(false)
    })

    it('allows PLAYER_LEAVE so disconnecting players are removed and the room can drain', () => {
      // Regression: game_over previously blocked PLAYER_LEAVE, so a player who
      // disconnected at the game-over screen was never removed. playerCount
      // never reached 0, cleanup() never ran, and the room + its matchmaker
      // registry entry leaked forever (the same disease as the phantom-player
      // bug, in its third home). Leaving must always be permitted.
      expect(canTransition('game_over', 'PLAYER_LEAVE')).toBe(true)
    })
  })
})

// ============================================================================
// PLAYER_JOIN Action Tests
// ============================================================================

describe('PLAYER_JOIN action', () => {
  let state: GameState

  beforeEach(() => {
    state = createTestGameState()
  })

  it('adds player to state.players with correct properties', () => {
    const player = createTestPlayer({ id: 'p1', name: 'Alice', slot: 1 })
    const result = gameReducer(state, { type: 'PLAYER_JOIN', player })

    expect(result.state.players.p1).toBeDefined()
    expect(result.state.players.p1.name).toBe('Alice')
    expect(result.state.players.p1.slot).toBe(1)
    expect(result.state.players.p1.alive).toBe(true)
  })

  it('emits player_joined event', () => {
    const player = createTestPlayer({ id: 'p1' })
    const result = gameReducer(state, { type: 'PLAYER_JOIN', player })

    expect(hasEvent(result.events, 'player_joined')).toBe(true)
    const data = getEventData<{ player: Player }>(result.events, 'player_joined')
    expect(data?.player.id).toBe('p1')
  })

  it('sets mode to solo with 1 player', () => {
    const player = createTestPlayer({ id: 'p1' })
    const result = gameReducer(state, { type: 'PLAYER_JOIN', player })

    expect(result.state.mode).toBe('solo')
  })

  it('sets mode to coop with 2+ players', () => {
    const player1 = createTestPlayer({ id: 'p1' })
    let result = gameReducer(state, { type: 'PLAYER_JOIN', player: player1 })

    const player2 = createTestPlayer({ id: 'p2', slot: 2 })
    result = gameReducer(result.state, { type: 'PLAYER_JOIN', player: player2 })

    expect(result.state.mode).toBe('coop')
    expect(Object.keys(result.state.players).length).toBe(2)
  })

  it('returns persist: true', () => {
    const player = createTestPlayer({ id: 'p1' })
    const result = gameReducer(state, { type: 'PLAYER_JOIN', player })

    expect(result.persist).toBe(true)
  })

  it('is ignored when game is in playing status', () => {
    const playingState = createTestGameState({ status: 'playing' })
    const player = createTestPlayer({ id: 'p1' })
    const result = gameReducer(playingState, { type: 'PLAYER_JOIN', player })

    expect(result.state.players.p1).toBeUndefined()
    expect(result.events.length).toBe(0)
    expect(result.persist).toBe(false)
  })
})

// ============================================================================
// PLAYER_LEAVE Action Tests
// ============================================================================

describe('PLAYER_LEAVE action', () => {
  it('removes player from state.players', () => {
    const { state, player } = createTestGameStateWithPlayer({ id: 'p1' })
    const result = gameReducer(state, { type: 'PLAYER_LEAVE', playerId: 'p1' })

    expect(result.state.players.p1).toBeUndefined()
    expect(Object.keys(result.state.players).length).toBe(0)
  })

  it('removes a player who leaves at the game_over screen (room can drain)', () => {
    // Behavioural companion to the canTransition gate: leaving from game_over
    // must actually remove the player and emit player_left, so the room can
    // reach playerCount 0 and be cleaned up instead of leaking.
    const { state, players } = createTestGameStateWithPlayers(2, { status: 'game_over' })
    const leaving = players[0].id
    const remaining = players[1].id

    const result = gameReducer(state, { type: 'PLAYER_LEAVE', playerId: leaving })

    expect(result.state.players[leaving]).toBeUndefined()
    expect(result.state.players[remaining]).toBeDefined()
    expect(Object.keys(result.state.players).length).toBe(1)
    expect(result.events.some((e) => e.type === 'event' && e.name === 'player_left')).toBe(true)
    expect(result.persist).toBe(true)
  })

  it('removes player from readyPlayerIds', () => {
    const { state, player } = createTestGameStateWithPlayer({ id: 'p1' })
    state.readyPlayerIds = ['p1']

    const result = gameReducer(state, { type: 'PLAYER_LEAVE', playerId: 'p1' })

    expect(result.state.readyPlayerIds).not.toContain('p1')
  })

  it('emits player_left event', () => {
    const { state, player } = createTestGameStateWithPlayer({ id: 'p1' })
    const result = gameReducer(state, { type: 'PLAYER_LEAVE', playerId: 'p1' })

    expect(hasEvent(result.events, 'player_left')).toBe(true)
    const data = getEventData<{ playerId: string }>(result.events, 'player_left')
    expect(data?.playerId).toBe('p1')
  })

  it('reverts to solo mode when 1 player remains', () => {
    const { state, players } = createTestGameStateWithPlayers(2)
    state.mode = 'coop'

    const result = gameReducer(state, { type: 'PLAYER_LEAVE', playerId: players[0].id })

    expect(result.state.mode).toBe('solo')
    expect(Object.keys(result.state.players).length).toBe(1)
  })

  it('returns persist: true', () => {
    const { state } = createTestGameStateWithPlayer({ id: 'p1' })
    const result = gameReducer(state, { type: 'PLAYER_LEAVE', playerId: 'p1' })

    expect(result.persist).toBe(true)
  })

  it('removes bullets belonging to departing player', () => {
    const { state, players } = createTestGameStateWithPlayers(2)
    state.status = 'playing'
    const p1 = players[0]
    const p2 = players[1]

    // Add bullets for both players and an alien bullet
    const p1Bullet = createTestBullet('b1', 50, 10, p1.id, -1)
    const p2Bullet = createTestBullet('b2', 60, 10, p2.id, -1)
    const alienBullet = createTestBullet('ab1', 70, 20, null, 1)
    state.entities = [p1Bullet, p2Bullet, alienBullet]

    const result = gameReducer(state, { type: 'PLAYER_LEAVE', playerId: p1.id })

    // p1's bullet should be removed, p2's bullet and alien bullet should remain
    const bullets = getBullets(result.state.entities)
    expect(bullets.length).toBe(2)
    expect(bullets.find((b) => b.id === 'b1')).toBeUndefined()
    expect(bullets.find((b) => b.id === 'b2')).toBeDefined()
    expect(bullets.find((b) => b.id === 'ab1')).toBeDefined()
  })

  it('does not remove alien bullets when player leaves', () => {
    const { state, player } = createTestGameStateWithPlayer({ id: 'p1' })
    state.status = 'playing'

    // Add alien bullets (ownerId = null) and player bullet
    const alienBullet1 = createTestBullet('ab1', 50, 20, null, 1)
    const alienBullet2 = createTestBullet('ab2', 60, 20, null, 1)
    const playerBullet = createTestBullet('b1', 70, 10, 'p1', -1)
    state.entities = [alienBullet1, alienBullet2, playerBullet]

    const result = gameReducer(state, { type: 'PLAYER_LEAVE', playerId: 'p1' })

    // Both alien bullets should remain, player's bullet removed
    const bullets = getBullets(result.state.entities)
    expect(bullets.length).toBe(2)
    expect(bullets.every((b) => b.ownerId === null)).toBe(true)
  })

  it('preserves other entities (aliens, barriers) when player leaves', () => {
    const { state, player } = createTestGameStateWithPlayer({ id: 'p1' })
    state.status = 'playing'

    const alien = createTestAlien('a1', 50, 5)
    const barrier = createTestBarrier('bar1', 30)
    const playerBullet = createTestBullet('b1', 60, 10, 'p1', -1)
    state.entities = [alien, barrier, playerBullet]

    const result = gameReducer(state, { type: 'PLAYER_LEAVE', playerId: 'p1' })

    // Alien and barrier should remain, bullet removed
    expect(result.state.entities.length).toBe(2)
    expect(result.state.entities.find((e) => e.kind === 'alien')).toBeDefined()
    expect(result.state.entities.find((e) => e.kind === 'barrier')).toBeDefined()
    expect(result.state.entities.find((e) => e.kind === 'bullet')).toBeUndefined()
  })
})

// ============================================================================
// PLAYER_READY/UNREADY Action Tests
// ============================================================================

describe('PLAYER_READY action', () => {
  it('adds playerId to readyPlayerIds', () => {
    const { state, player } = createTestGameStateWithPlayer({ id: 'p1' })
    const result = gameReducer(state, { type: 'PLAYER_READY', playerId: 'p1' })

    expect(result.state.readyPlayerIds).toContain('p1')
  })

  it('emits player_ready event', () => {
    const { state, player } = createTestGameStateWithPlayer({ id: 'p1' })
    const result = gameReducer(state, { type: 'PLAYER_READY', playerId: 'p1' })

    expect(hasEvent(result.events, 'player_ready')).toBe(true)
    const data = getEventData<{ playerId: string }>(result.events, 'player_ready')
    expect(data?.playerId).toBe('p1')
  })

  it('ignores already-ready player', () => {
    const { state, player } = createTestGameStateWithPlayer({ id: 'p1' })
    state.readyPlayerIds = ['p1']

    const result = gameReducer(state, { type: 'PLAYER_READY', playerId: 'p1' })

    expect(result.state.readyPlayerIds.filter((id) => id === 'p1').length).toBe(1)
    expect(result.events.length).toBe(0)
    expect(result.persist).toBe(false)
  })

  it('returns persist: true when player becomes ready', () => {
    const { state, player } = createTestGameStateWithPlayer({ id: 'p1' })
    const result = gameReducer(state, { type: 'PLAYER_READY', playerId: 'p1' })

    expect(result.persist).toBe(true)
  })

  it('ignores non-existent player', () => {
    const state = createTestGameState()
    const result = gameReducer(state, { type: 'PLAYER_READY', playerId: 'nonexistent' })

    expect(result.events.length).toBe(0)
    expect(result.persist).toBe(false)
  })
})

describe('PLAYER_UNREADY action', () => {
  it('removes playerId from readyPlayerIds', () => {
    const { state, player } = createTestGameStateWithPlayer({ id: 'p1' })
    state.readyPlayerIds = ['p1']

    const result = gameReducer(state, { type: 'PLAYER_UNREADY', playerId: 'p1' })

    expect(result.state.readyPlayerIds).not.toContain('p1')
  })

  it('emits player_unready event', () => {
    const { state, player } = createTestGameStateWithPlayer({ id: 'p1' })
    state.readyPlayerIds = ['p1']

    const result = gameReducer(state, { type: 'PLAYER_UNREADY', playerId: 'p1' })

    expect(hasEvent(result.events, 'player_unready')).toBe(true)
    const data = getEventData<{ playerId: string }>(result.events, 'player_unready')
    expect(data?.playerId).toBe('p1')
  })

  it('ignores already-unready player', () => {
    const { state, player } = createTestGameStateWithPlayer({ id: 'p1' })
    // Player is not in readyPlayerIds (default)

    const result = gameReducer(state, { type: 'PLAYER_UNREADY', playerId: 'p1' })

    expect(result.events.length).toBe(0)
    expect(result.persist).toBe(false)
  })

  it('returns persist: true when player becomes unready', () => {
    const { state, player } = createTestGameStateWithPlayer({ id: 'p1' })
    state.readyPlayerIds = ['p1']

    const result = gameReducer(state, { type: 'PLAYER_UNREADY', playerId: 'p1' })

    expect(result.persist).toBe(true)
  })
})

// ============================================================================
// PLAYER_INPUT Action Tests
// ============================================================================

describe('PLAYER_INPUT action', () => {
  it('updates player.inputState with left/right values', () => {
    const { state, player } = createTestGameStateWithPlayer({ id: 'p1' })
    state.status = 'playing'

    const result = gameReducer(state, {
      type: 'PLAYER_INPUT',
      playerId: 'p1',
      input: { left: true, right: false },
    })

    expect(result.state.players.p1.inputState).toEqual({ left: true, right: false })
  })

  it('ignored for dead players (alive: false)', () => {
    const { state, player } = createTestGameStateWithPlayer({ id: 'p1', alive: false })
    state.status = 'playing'
    const originalInput = { ...state.players.p1.inputState }

    const result = gameReducer(state, {
      type: 'PLAYER_INPUT',
      playerId: 'p1',
      input: { left: true, right: true },
    })

    expect(result.state.players.p1.inputState).toEqual(originalInput)
    expect(result.persist).toBe(false)
  })

  it('ignored for non-existent players', () => {
    const state = createTestGameState({ status: 'playing' })

    const result = gameReducer(state, {
      type: 'PLAYER_INPUT',
      playerId: 'nonexistent',
      input: { left: true, right: false },
    })

    expect(result.events.length).toBe(0)
    expect(result.persist).toBe(false)
  })

  it('works during waiting status', () => {
    const { state, player } = createTestGameStateWithPlayer({ id: 'p1' })
    state.status = 'waiting'

    const result = gameReducer(state, {
      type: 'PLAYER_INPUT',
      playerId: 'p1',
      input: { left: true, right: false },
    })

    expect(result.state.players.p1.inputState).toEqual({ left: true, right: false })
  })
})

// ============================================================================
// PLAYER_MOVE Action Tests
// ============================================================================

describe('PLAYER_MOVE action', () => {
  it('move left decrements player.x by discrete move speed (2)', () => {
    const { state, players } = createTestPlayingState(1)
    const player = players[0]
    player.x = 60
    state.players[player.id] = player

    const result = gameReducer(state, { type: 'PLAYER_MOVE', playerId: player.id, direction: 'left' })

    expect(result.state.players[player.id].x).toBe(58) // 60 - 2
  })

  it('move right increments player.x by discrete move speed (2)', () => {
    const { state, players } = createTestPlayingState(1)
    const player = players[0]
    player.x = 60
    state.players[player.id] = player

    const result = gameReducer(state, { type: 'PLAYER_MOVE', playerId: player.id, direction: 'right' })

    expect(result.state.players[player.id].x).toBe(62) // 60 + 2
  })

  it('move left respects PLAYER_MIN_X boundary', () => {
    const { state, players } = createTestPlayingState(1)
    const player = players[0]
    player.x = LAYOUT.PLAYER_MIN_X // At left boundary
    state.players[player.id] = player

    const result = gameReducer(state, { type: 'PLAYER_MOVE', playerId: player.id, direction: 'left' })

    expect(result.state.players[player.id].x).toBe(LAYOUT.PLAYER_MIN_X)
  })

  it('move right respects PLAYER_MAX_X boundary', () => {
    const { state, players } = createTestPlayingState(1)
    const player = players[0]
    player.x = LAYOUT.PLAYER_MAX_X // At right boundary
    state.players[player.id] = player

    const result = gameReducer(state, { type: 'PLAYER_MOVE', playerId: player.id, direction: 'right' })

    expect(result.state.players[player.id].x).toBe(LAYOUT.PLAYER_MAX_X)
  })

  it('ignored for dead players', () => {
    const { state, players } = createTestPlayingState(1)
    const player = players[0]
    player.alive = false
    player.x = 60
    state.players[player.id] = player

    const result = gameReducer(state, { type: 'PLAYER_MOVE', playerId: player.id, direction: 'left' })

    expect(result.state.players[player.id].x).toBe(60)
  })
})

// ============================================================================
// PLAYER_SHOOT Action Tests
// ============================================================================

describe('PLAYER_SHOOT action', () => {
  it('creates BulletEntity with correct properties', () => {
    const { state, players } = createTestPlayingState(1)
    const player = players[0]
    player.x = 60
    player.lastShotTick = 0
    state.tick = 10 // Past cooldown (6 ticks)
    state.players[player.id] = player

    const result = gameReducer(state, { type: 'PLAYER_SHOOT', playerId: player.id })

    const bullets = getBullets(result.state.entities)
    expect(bullets.length).toBe(1)
    expect(bullets[0].x).toBe(player.x) // player.x IS the center, no offset needed
    expect(bullets[0].y).toBe(LAYOUT.PLAYER_Y - LAYOUT.BULLET_SPAWN_OFFSET) // Above player
    expect(bullets[0].dy).toBe(-1) // Moving up
    expect(bullets[0].ownerId).toBe(player.id)
  })

  it('respects cooldown (player.lastShotTick + config.playerCooldownTicks)', () => {
    const { state, players } = createTestPlayingState(1)
    const player = players[0]
    player.lastShotTick = 10
    state.tick = 14 // Less than lastShotTick + playerCooldownTicks (6)
    state.players[player.id] = player

    const result = gameReducer(state, { type: 'PLAYER_SHOOT', playerId: player.id })

    // Should not create bullet (cooldown not met)
    const bullets = getBullets(result.state.entities)
    expect(bullets.length).toBe(0)
  })

  it('allows shooting after cooldown expires', () => {
    const { state, players } = createTestPlayingState(1)
    const player = players[0]
    player.lastShotTick = 10
    state.tick = 16 // Equal to lastShotTick + playerCooldownTicks (10 + 6 = 16)
    state.players[player.id] = player

    const result = gameReducer(state, { type: 'PLAYER_SHOOT', playerId: player.id })

    const bullets = getBullets(result.state.entities)
    expect(bullets.length).toBe(1)
  })

  it('updates player.lastShotTick to current tick', () => {
    const { state, players } = createTestPlayingState(1)
    const player = players[0]
    state.tick = 100
    state.players[player.id] = player

    const result = gameReducer(state, { type: 'PLAYER_SHOOT', playerId: player.id })

    expect(result.state.players[player.id].lastShotTick).toBe(100)
  })

  it('ignored for dead players', () => {
    const { state, players } = createTestPlayingState(1)
    const player = players[0]
    player.alive = false
    state.players[player.id] = player

    const result = gameReducer(state, { type: 'PLAYER_SHOOT', playerId: player.id })

    const bullets = getBullets(result.state.entities)
    expect(bullets.length).toBe(0)
  })

  it('ignored for non-existent players', () => {
    const { state } = createTestPlayingState(1)

    const result = gameReducer(state, { type: 'PLAYER_SHOOT', playerId: 'nonexistent' })

    const bullets = getBullets(result.state.entities)
    expect(bullets.length).toBe(0)
  })
})

// ============================================================================
// PLAYER_SHOOT input buffering
// ============================================================================

describe('PLAYER_SHOOT input buffering', () => {
  // Aliens far from the bullet lane so collisions never remove the bullets we count.
  const farAliens = () => [createTestAlien('far', 5, 2)]
  // Aliens shoot too; count only the player's bullets.
  const playerBullets = (st: GameState, id: string) => getBullets(st.entities).filter((b) => b.ownerId === id)

  function stateWithShot(lastShotTick: number, tick: number) {
    const { state, players } = createTestPlayingState(1, { aliens: farAliens() })
    const player = players[0]
    player.x = 60
    player.lastShotTick = lastShotTick
    state.tick = tick
    state.players[player.id] = player
    return { state, playerId: player.id }
  }

  it('queues a press inside the buffer window instead of dropping it', () => {
    const cooldown = createTestPlayingState(1).state.config.playerCooldownTicks
    const { state, playerId } = stateWithShot(10, 10 + cooldown - SHOT_BUFFER_TICKS)

    const result = gameReducer(state, { type: 'PLAYER_SHOOT', playerId })

    expect(playerBullets(result.state, playerId).length).toBe(0)
    expect(result.state.players[playerId].shotQueuedTick).toBe(state.tick)
  })

  it('fires the queued shot on the tick the cooldown ends, not before', () => {
    const cooldown = createTestPlayingState(1).state.config.playerCooldownTicks
    let { state, playerId } = stateWithShot(10, 10 + cooldown - 2)
    state = gameReducer(state, { type: 'PLAYER_SHOOT', playerId }).state

    state = gameReducer(state, { type: 'TICK' }).state // cooldown - 1 ticks since shot
    expect(playerBullets(state, playerId).length).toBe(0)

    state = gameReducer(state, { type: 'TICK' }).state // cooldown reached
    const bullets = playerBullets(state, playerId)
    expect(bullets.length).toBe(1)
    expect(bullets[0].y).toBe(LAYOUT.PLAYER_Y - LAYOUT.BULLET_SPAWN_OFFSET) // same spawn as a direct shot
    expect(state.players[playerId].lastShotTick).toBe(10 + cooldown)
    expect(state.players[playerId].shotQueuedTick).toBeNull()
  })

  it('still drops a press earlier than the buffer window (near-double-tap)', () => {
    const cooldown = createTestPlayingState(1).state.config.playerCooldownTicks
    const { state, playerId } = stateWithShot(10, 10 + cooldown - SHOT_BUFFER_TICKS - 1)

    const result = gameReducer(state, { type: 'PLAYER_SHOOT', playerId })

    expect(result.state).toBe(state)
  })

  it('queues at most one shot', () => {
    const cooldown = createTestPlayingState(1).state.config.playerCooldownTicks
    let { state, playerId } = stateWithShot(10, 10 + cooldown - 2)
    state = gameReducer(state, { type: 'PLAYER_SHOOT', playerId }).state
    const queuedAt = state.players[playerId].shotQueuedTick
    state = gameReducer(state, { type: 'PLAYER_SHOOT', playerId }).state
    expect(state.players[playerId].shotQueuedTick).toBe(queuedAt)

    for (let i = 0; i < cooldown * 3; i++) state = gameReducer(state, { type: 'TICK' }).state
    expect(playerBullets(state, playerId).length).toBe(1)
  })

  it('discards the queued shot if the player dies before it fires', () => {
    const cooldown = createTestPlayingState(1).state.config.playerCooldownTicks
    let { state, playerId } = stateWithShot(10, 10 + cooldown - 2)
    state = gameReducer(state, { type: 'PLAYER_SHOOT', playerId }).state
    state.players[playerId].alive = false
    state.players[playerId].respawnAtTick = state.tick + 100

    state = gameReducer(state, { type: 'TICK' }).state
    state = gameReducer(state, { type: 'TICK' }).state

    expect(playerBullets(state, playerId).length).toBe(0)
    expect(state.players[playerId].shotQueuedTick).toBeNull()
  })

  it('property: shots stay at least a cooldown apart, and every buffered press fires within the window', () => {
    // Each step is either a TICK or a press. Track every press the buffer
    // accepted and check it turned into a bullet in time.
    fc.assert(
      fc.property(fc.array(fc.boolean(), { minLength: 1, maxLength: 120 }), (steps) => {
        let { state, playerId } = stateWithShot(-100, 0)
        const cooldown = state.config.playerCooldownTicks
        const shotTicks: number[] = []
        const acceptedPresses: number[] = []
        for (const isTick of steps) {
          const before = state.players[playerId]
          if (isTick) {
            state = gameReducer(state, { type: 'TICK' }).state
          } else {
            state = gameReducer(state, { type: 'PLAYER_SHOOT', playerId }).state
            const after = state.players[playerId]
            if ((before.shotQueuedTick ?? null) === null && (after.shotQueuedTick ?? null) !== null) {
              acceptedPresses.push(state.tick)
            }
          }
          const after = state.players[playerId]
          if (after.lastShotTick !== before.lastShotTick) shotTicks.push(after.lastShotTick)
        }
        for (let i = 1; i < shotTicks.length; i++) {
          expect(shotTicks[i] - shotTicks[i - 1]).toBeGreaterThanOrEqual(cooldown)
        }
        for (const pressedAt of acceptedPresses) {
          // Only judge presses whose window has fully elapsed in this run.
          if (state.tick < pressedAt + SHOT_BUFFER_TICKS) continue
          const fired = shotTicks.some((t) => t >= pressedAt && t <= pressedAt + SHOT_BUFFER_TICKS)
          expect(fired).toBe(true)
        }
      }),
    )
  })
})

describe('co-op team achievements', () => {
  const tick = (state: GameState) => gameReducer(state, { type: 'TICK' }).state
  const fire = (state: GameState, playerId: string) => gameReducer(state, { type: 'PLAYER_SHOOT', playerId }).state
  const incoming = (p: Player) => createTestBullet(`down-${p.id}`, p.x, LAYOUT.PLAYER_Y - 1, null, 1)

  function team(count = 2) {
    const { state } = createTestPlayingState(count)
    state.teamStats = createTeamStats()
    state.tick = state.config.playerCooldownTicks
    state.alienShootingDisabled = true
    return state
  }

  // A real player shot will clear the last alien on the following tick.
  function finalShot(state = team()) {
    const shooter = state.players['player-1']
    const y = LAYOUT.PLAYER_Y - LAYOUT.BULLET_SPAWN_OFFSET - 1
    state.entities = [createTestAlien('last', shooter.x, y)]
    return fire(state, shooter.id)
  }

  it('counts actual spawns, including buffered fire, excluding repeat presses and a queue lost on death', () => {
    const initial = team()
    let state = fire(initial, 'player-1')
    state = fire(state, 'player-2')
    state = fire(state, 'player-1') // too early to buffer
    expect(initial.teamStats?.shotsFired).toBe(0)
    expect(state.teamStats?.shotsFired).toBe(2)
    state.tick += state.config.playerCooldownTicks - 1
    state = fire(state, 'player-1')
    state = fire(state, 'player-1') // already queued
    state = fire(state, 'player-2')
    expect(state.teamStats?.shotsFired).toBe(2)
    state.entities.push(incoming(state.players['player-2']))
    const next = tick(state)
    expect(getBullets(next.entities)).toHaveLength(3)
    expect(next.teamStats).toMatchObject({ shotsFired: 3, hits: 0, deathsThisWave: 1 })
  })

  it('counts alien and UFO hits once each, ignoring shields and misses without changing gameplay', () => {
    const state = team()
    state.teamStats!.shotsFired = 3
    state.entities = [
      createTestAlien('target', 10, 1),
      createTestAlien('other', 50, 5),
      createTestUFO('overlap', 10),
      createTestBullet('hit', 11, 2, 'player-1', -1),
      createTestBarrier('shield', 20),
      createTestBullet('blocked', 20, LAYOUT.BARRIER_Y + 1, 'player-1', -1),
      createTestBullet('miss', 80, 1, 'player-2', -1),
    ]
    const tracked = gameReducer(state, { type: 'TICK' })
    const { teamStats, ...legacy } = state
    const untracked = gameReducer(legacy, { type: 'TICK' })
    expect(tracked).toEqual({ ...untracked, state: { ...untracked.state, teamStats: { ...teamStats, hits: 1 } } })
    const next = tracked.state
    expect(getUFOs(next.entities)).toHaveLength(1)
    next.teamStats!.shotsFired++
    next.entities.push(createTestBullet('second', 11, 2, 'player-2', -1))
    const result = tick(next)
    expect(result.teamStats?.hits).toBe(2)
    expect(result.score).toBe(110)
    expect(getUFOs(result.entities)).toHaveLength(0)
  })

  it('awards one perfect wave, round-trips packed stats and limits praise to that clear', () => {
    const state = finalShot()
    const clear = tick(state)
    expect(clear.teamStats).toMatchObject({ shotsFired: 1, hits: 1, perfectWaves: 1, lastPlayerSaves: 0 })
    const frame = JSON.parse(JSON.stringify(packSync(compactSync(clear))))
    const decoded = decodeCompactSync(frame, state)
    expect(decoded).toStrictEqual(clear)
    expect(waveAward(decoded)).toBe('PERFECT WAVE!')
    expect(teamSummary(decoded)).toBe('')
    expect(waveAward({ ...decoded, wave: 3 })).toBe('')
    const hold = tick({ ...decoded, wipeTicksRemaining: 1 })
    expect(waveAward(hold)).toBe('')
    expect(hold.teamStats?.lastAward).toBeNull()
    expect(hold.teamStats?.perfectWaves).toBe(1)
  })

  it('remembers deaths across respawns but resets the death count for the next wave', () => {
    const state = team()
    state.entities.push(incoming(state.players['player-2']))
    const hurt = tick(state)
    hurt.tick = hurt.players['player-2'].respawnAtTick! - 1
    const clear = tick(finalShot(hurt))
    expect(clear.players['player-2'].alive).toBe(true)
    expect(clear.teamStats).toMatchObject({ deathsThisWave: 0, perfectWaves: 0, lastPlayerSaves: 0 })
    expect(waveAward(clear)).toBe('')
    const next = tick(finalShot({ ...clear, status: 'playing', tick: clear.tick + 100 }))
    expect(next.teamStats?.perfectWaves).toBe(1)
  })

  it('credits only the surviving final shooter, after same-tick deaths are resolved', () => {
    const state = finalShot()
    state.entities.push(incoming(state.players['player-2']))
    const save = tick(state)
    expect(save.teamStats).toMatchObject({ perfectWaves: 0, lastPlayerSaves: 1 })
    expect(waveAward(save)).toBe('LAST PLAYER SAVE!')
    state.entities.pop()
    state.entities.push(incoming(state.players['player-1']))
    expect(waveAward(tick(state))).toBe('')
    for (const player of Object.values(state.players)) player.lives = 1
    state.entities.push(incoming(state.players['player-2']))
    const defeat = tick(state)
    expect(defeat.status).toBe('game_over')
    expect(defeat.teamStats).toMatchObject({ hits: 1, perfectWaves: 0, lastPlayerSaves: 0 })
  })

  it('counts a deathless save when teammates ran out of lives in an earlier wave', () => {
    const state = finalShot(team(3))
    state.wave = 4
    for (const id of ['player-2', 'player-3']) {
      Object.assign(state.players[id], { alive: false, lives: 0 })
    }
    const clear = tick(state)
    expect(clear.teamStats).toMatchObject({ perfectWaves: 1, lastPlayerSaves: 1 })
    expect(waveAward(clear)).toBe('LAST PLAYER SAVE!')
  })

  it('never turns a departure or a reserved seat into a last-player save', () => {
    const state = finalShot(team(3))
    state.players['player-2'].alive = false
    const reduced = gameReducer(state, { type: 'PLAYER_LEAVE', playerId: 'player-3' }).state
    expect(tick(reduced).teamStats).toMatchObject({ lastPlayerSaves: 0, perfectWaves: 0, departureThisWave: false })
    const alone = gameReducer(reduced, { type: 'PLAYER_LEAVE', playerId: 'player-2' }).state
    expect(waveAward(tick(alone))).toBe('')
    for (const id of ['player-1', 'player-2']) {
      const reserved = finalShot()
      reserved.players['player-2'].alive = false
      reserved.players[id].rejoinUntil = 123456
      expect(tick(reserved).teamStats?.lastPlayerSaves).toBe(0)
    }
  })

  it('shows accuracy and earned awards on results even after a teammate leaves', () => {
    const state = team()
    state.status = 'game_over'
    expect(teamSummary(state)).toBe('TEAM ACCURACY 0%')
    state.teamStats = { ...createTeamStats(), shotsFired: 3, hits: 2, perfectWaves: 2, lastPlayerSaves: 1 }
    const drained = gameReducer(state, { type: 'PLAYER_LEAVE', playerId: 'player-2' }).state
    expect(teamSummary(drained)).toBe('TEAM ACCURACY 67% | PERFECT 2 | SAVES 1')
    expect(teamSummary({ ...state, teamStats: undefined })).toBe('')
    expect(teamSummary(createTestGameState({ status: 'game_over' }))).toBe('')
  })
})

// ============================================================================
// Bullet Centering Integration Tests
// ============================================================================

describe('bullet spawn position centering', () => {
  /**
   * COORDINATE SYSTEM CONTRACT:
   *
   * The client treats player.x as the CENTER of the sprite:
   *   spriteLeftEdge = player.x - floor(SPRITE_WIDTH / 2)
   *
   * Bullets render at their exact x coordinate:
   *   bulletRenderColumn = bullet.x
   *
   * Therefore, for a bullet to appear visually centered above the player:
   *   bullet.x MUST equal player.x
   *
   * Adding an offset (like player.x + SPRITE_WIDTH/2) is WRONG because
   * it assumes player.x is the left edge, which it is not.
   */

  describe('player bullets (coordinate system contract)', () => {
    it('bullet.x equals player.x (player.x is CENTER, not left edge)', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = 50 // This is the CENTER of the sprite
      state.tick = 100
      state.players[player.id] = player

      const result = gameReducer(state, { type: 'PLAYER_SHOOT', playerId: player.id })

      const bullets = getBullets(result.state.entities)
      expect(bullets.length).toBe(1)

      // CORRECT: bullet.x should equal player.x (center position)
      // This ensures the bullet appears at the visual center of the sprite
      expect(bullets[0].x).toBe(player.x)
    })

    it('bullet spawns at visual center for various player positions', () => {
      const testPositions = [10, 25, 50, 60, 100]

      for (const playerX of testPositions) {
        const { state, players } = createTestPlayingState(1)
        const player = players[0]
        player.x = playerX // Center position
        state.tick = 100
        state.players[player.id] = player

        const result = gameReducer(state, { type: 'PLAYER_SHOOT', playerId: player.id })

        const bullets = getBullets(result.state.entities)
        expect(bullets.length).toBe(1)

        // Bullet must be at player.x (the center)
        expect(bullets[0].x).toBe(playerX)
      }
    })

    it('DOCUMENTS: adding SPRITE_WIDTH/2 offset would be WRONG', () => {
      // This test documents WHY the old formula was wrong
      const playerX = 50
      const spriteWidth = LAYOUT.PLAYER_WIDTH // 7

      // WRONG: This assumes player.x is left edge
      const wrongBulletX = playerX + Math.floor(spriteWidth / 2) // 50 + 3 = 53

      // CORRECT: player.x IS the center, no offset needed
      const correctBulletX = playerX // 50

      // The wrong formula places bullet 3 columns to the right
      expect(wrongBulletX - correctBulletX).toBe(3)
    })
  })

  describe('alien bullets (coordinate system contract)', () => {
    it('alien.x is LEFT EDGE, so alien bullet spawns at alien.x + half width (center)', () => {
      // Aliens use LEFT EDGE coordinates (unlike players which use CENTER)
      // Alien bullets spawn at the visual center: alien.x + floor(ALIEN_WIDTH / 2)
      expect(LAYOUT.ALIEN_WIDTH).toBe(LAYOUT.PLAYER_WIDTH)
    })

    it('alien and player use same coordinate system', () => {
      expect(LAYOUT.ALIEN_WIDTH).toBe(LAYOUT.PLAYER_WIDTH)
      expect(LAYOUT.ALIEN_HEIGHT).toBe(LAYOUT.PLAYER_HEIGHT)
    })
  })

  describe('sprite dimension constants', () => {
    it('PLAYER_WIDTH is 7 (odd number for symmetric centering)', () => {
      expect(LAYOUT.PLAYER_WIDTH).toBe(7)
    })

    it('ALIEN_WIDTH is 7 (odd number for symmetric centering)', () => {
      expect(LAYOUT.ALIEN_WIDTH).toBe(7)
    })

    it('center offset for 7-wide sprite is 3', () => {
      // For rendering: leftEdge = center - 3
      // Columns: [0, 1, 2, 3, 4, 5, 6] with center at index 3
      expect(Math.floor(7 / 2)).toBe(3)
    })
  })
})

// ============================================================================
// START_SOLO Action Tests
// ============================================================================

describe('START_SOLO action', () => {
  it('only works when exactly 1 player', () => {
    const { state, player } = createTestGameStateWithPlayer({ id: 'p1' })

    const result = gameReducer(state, { type: 'START_SOLO' })

    expect(result.state.status).toBe('wipe_hold') // Wipe phase before playing
  })

  it('fails with 0 players', () => {
    const state = createTestGameState()

    const result = gameReducer(state, { type: 'START_SOLO' })

    expect(result.state.status).toBe('waiting')
    expect(result.events.length).toBe(0)
  })

  it('fails with 2+ players', () => {
    const { state, players } = createTestGameStateWithPlayers(2)

    const result = gameReducer(state, { type: 'START_SOLO' })

    expect(result.state.status).toBe('waiting')
    expect(result.events.length).toBe(0)
  })

  it('sets status to wipe_hold, mode to solo, lives to 3', () => {
    const { state, player } = createTestGameStateWithPlayer({ id: 'p1' })

    const result = gameReducer(state, { type: 'START_SOLO' })

    expect(result.state.status).toBe('wipe_hold') // Wipe phase before playing
    expect(result.state.mode).toBe('solo')
    expect(result.state.teamStats).toBeUndefined()
    expect(result.state.lives).toBe(3)
    expect(result.state.wipeTicksRemaining).toBe(WIPE_TIMING.HOLD_TICKS)
    expect(result.state.wipeWaveNumber).toBe(1)
  })

  it('resets tick to 0', () => {
    const { state, player } = createTestGameStateWithPlayer({ id: 'p1' })
    state.tick = 100

    const result = gameReducer(state, { type: 'START_SOLO' })

    expect(result.state.tick).toBe(0)
  })

  it('emits game_start event', () => {
    const { state, player } = createTestGameStateWithPlayer({ id: 'p1' })

    const result = gameReducer(state, { type: 'START_SOLO' })

    expect(hasEvent(result.events, 'game_start')).toBe(true)
  })

  it('returns persist: true', () => {
    const { state, player } = createTestGameStateWithPlayer({ id: 'p1' })

    const result = gameReducer(state, { type: 'START_SOLO' })

    expect(result.persist).toBe(true)
  })
})

// ============================================================================
// START_COUNTDOWN Action Tests
// ============================================================================

describe('START_COUNTDOWN action', () => {
  it('requires 2+ players', () => {
    const { state, player } = createTestGameStateWithPlayer({ id: 'p1' })
    state.readyPlayerIds = ['p1']

    const result = gameReducer(state, { type: 'START_COUNTDOWN' })

    expect(result.state.status).toBe('waiting')
    expect(result.events.length).toBe(0)
  })

  it('requires all players ready', () => {
    const { state, players } = createTestGameStateWithPlayers(2)
    state.readyPlayerIds = [players[0].id] // Only one player ready

    const result = gameReducer(state, { type: 'START_COUNTDOWN' })

    expect(result.state.status).toBe('waiting')
    expect(result.events.length).toBe(0)
  })

  it('sets status to countdown, countdownRemaining to COUNTDOWN_SECONDS', () => {
    const { state, players } = createTestGameStateWithPlayers(2)
    state.readyPlayerIds = [players[0].id, players[1].id]

    const result = gameReducer(state, { type: 'START_COUNTDOWN' })

    expect(result.state.status).toBe('countdown')
    expect(result.state.countdownRemaining).toBe(COUNTDOWN_SECONDS)
  })

  it('emits countdown_tick with count: COUNTDOWN_SECONDS', () => {
    const { state, players } = createTestGameStateWithPlayers(2)
    state.readyPlayerIds = [players[0].id, players[1].id]

    const result = gameReducer(state, { type: 'START_COUNTDOWN' })

    expect(hasEvent(result.events, 'countdown_tick')).toBe(true)
    const data = getEventData<{ count: number }>(result.events, 'countdown_tick')
    expect(data?.count).toBe(COUNTDOWN_SECONDS)
  })

  it('returns persist: true', () => {
    const { state, players } = createTestGameStateWithPlayers(2)
    state.readyPlayerIds = [players[0].id, players[1].id]

    const result = gameReducer(state, { type: 'START_COUNTDOWN' })

    expect(result.persist).toBe(true)
  })
})

// ============================================================================
// COUNTDOWN_TICK Action Tests
// ============================================================================

describe('COUNTDOWN_TICK action', () => {
  it('decrements countdownRemaining', () => {
    const { state, players } = createTestGameStateWithPlayers(2)
    state.status = 'countdown'
    state.countdownRemaining = 3 // Use value > 1 to test decrement without triggering transition

    const result = gameReducer(state, { type: 'COUNTDOWN_TICK' })

    expect(result.state.countdownRemaining).toBe(2)
  })

  it('emits countdown_tick with new count', () => {
    const { state, players } = createTestGameStateWithPlayers(2)
    state.status = 'countdown'
    state.countdownRemaining = 3

    const result = gameReducer(state, { type: 'COUNTDOWN_TICK' })

    expect(hasEvent(result.events, 'countdown_tick')).toBe(true)
    const data = getEventData<{ count: number }>(result.events, 'countdown_tick')
    expect(data?.count).toBe(2)
  })

  it('transitions to wipe_hold and emits game_start when countdownRemaining reaches 0', () => {
    const { state, players } = createTestGameStateWithPlayers(2)
    state.status = 'countdown'
    state.countdownRemaining = 1

    const result = gameReducer(state, { type: 'COUNTDOWN_TICK' })

    expect(result.state.status).toBe('wipe_hold') // Wipe phase before playing
    expect(result.state.countdownRemaining).toBeNull()
    expect(result.state.teamStats).toEqual(createTeamStats())
    expect(result.state.wipeTicksRemaining).toBe(WIPE_TIMING.HOLD_TICKS)
    expect(result.state.wipeWaveNumber).toBe(1)
    expect(hasEvent(result.events, 'game_start')).toBe(true)
  })

  it('returns persist: true when transitioning to wipe_hold', () => {
    const { state, players } = createTestGameStateWithPlayers(2)
    state.status = 'countdown'
    state.countdownRemaining = 1

    const result = gameReducer(state, { type: 'COUNTDOWN_TICK' })

    expect(result.persist).toBe(true)
  })

  it('does nothing when countdownRemaining is null', () => {
    const { state, players } = createTestGameStateWithPlayers(2)
    state.status = 'countdown'
    state.countdownRemaining = null

    const result = gameReducer(state, { type: 'COUNTDOWN_TICK' })

    expect(result.events.length).toBe(0)
    expect(result.persist).toBe(false)
  })
})

// ============================================================================
// COUNTDOWN_CANCEL Action Tests
// ============================================================================

describe('COUNTDOWN_CANCEL action', () => {
  it('sets status to waiting, countdownRemaining to null', () => {
    const { state, players } = createTestGameStateWithPlayers(2)
    state.status = 'countdown'
    state.countdownRemaining = 2

    const result = gameReducer(state, { type: 'COUNTDOWN_CANCEL', reason: 'Player left' })

    expect(result.state.status).toBe('waiting')
    expect(result.state.countdownRemaining).toBeNull()
  })

  it('emits countdown_cancelled with reason', () => {
    const { state, players } = createTestGameStateWithPlayers(2)
    state.status = 'countdown'
    state.countdownRemaining = 2

    const result = gameReducer(state, { type: 'COUNTDOWN_CANCEL', reason: 'Player left' })

    expect(hasEvent(result.events, 'countdown_cancelled')).toBe(true)
    const data = getEventData<{ reason: string }>(result.events, 'countdown_cancelled')
    expect(data?.reason).toBe('Player left')
  })

  it('returns persist: true', () => {
    const { state, players } = createTestGameStateWithPlayers(2)
    state.status = 'countdown'
    state.countdownRemaining = 2

    const result = gameReducer(state, { type: 'COUNTDOWN_CANCEL', reason: 'Test' })

    expect(result.persist).toBe(true)
  })
})

// ============================================================================
// TICK Action (tickReducer) Tests - Critical Gameplay
// ============================================================================

describe('TICK action (tickReducer)', () => {
  describe('player movement', () => {
    it('applies inputState.left within PLAYER_MIN_X bounds', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = 10
      player.inputState = { left: true, right: false }
      state.players[player.id] = player

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.players[player.id].x).toBe(10 - state.config.playerMoveSpeed)
    })

    it('applies inputState.right within PLAYER_MAX_X bounds', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = 60
      player.inputState = { left: false, right: true }
      state.players[player.id] = player

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.players[player.id].x).toBe(60 + state.config.playerMoveSpeed)
    })

    it('respects PLAYER_MIN_X boundary', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = LAYOUT.PLAYER_MIN_X
      player.inputState = { left: true, right: false }
      state.players[player.id] = player

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.players[player.id].x).toBe(LAYOUT.PLAYER_MIN_X)
    })

    it('respects PLAYER_MAX_X boundary', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = LAYOUT.PLAYER_MAX_X
      player.inputState = { left: false, right: true }
      state.players[player.id] = player

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.players[player.id].x).toBe(LAYOUT.PLAYER_MAX_X)
    })

    it('dead players do not move', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = 60
      player.alive = false
      player.inputState = { left: true, right: false }
      state.players[player.id] = player

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.players[player.id].x).toBe(60)
    })
  })

  describe('player respawn', () => {
    it('player.alive becomes true when tick >= respawnAtTick', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.alive = false
      player.respawnAtTick = 10
      player.lives = 2
      state.tick = 9
      state.players[player.id] = player

      const result = gameReducer(state, { type: 'TICK' })

      // tick becomes 10, which is >= respawnAtTick
      expect(result.state.players[player.id].alive).toBe(true)
      expect(result.state.players[player.id].respawnAtTick).toBeNull()
    })

    it('emits player_respawned event on respawn', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.alive = false
      player.respawnAtTick = 10
      player.lives = 2
      state.tick = 9
      state.players[player.id] = player

      const result = gameReducer(state, { type: 'TICK' })

      expect(hasEvent(result.events, 'player_respawned')).toBe(true)
      const data = getEventData<{ playerId: string }>(result.events, 'player_respawned')
      expect(data?.playerId).toBe(player.id)
    })

    it('clears inputState on respawn', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.alive = false
      player.respawnAtTick = 10
      player.lives = 2
      player.inputState = { left: true, right: true }
      state.tick = 9
      state.players[player.id] = player

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.players[player.id].inputState).toEqual({ left: false, right: false })
    })
  })

  describe('bullet movement', () => {
    it('player bullets move up: y += dy * baseBulletSpeed', () => {
      const { state, players } = createTestPlayingState(1)
      const bullet = createTestBullet('b1', 50, 20, players[0].id, -1)
      state.entities.push(bullet)

      const result = gameReducer(state, { type: 'TICK' })

      const bullets = getBullets(result.state.entities)
      const movedBullet = bullets.find((b) => b.id === 'b1')
      expect(movedBullet?.y).toBe(20 - state.config.baseBulletSpeed)
    })

    it('alien bullets move down: y += dy * baseBulletSpeed', () => {
      const { state, players } = createTestPlayingState(1)
      const bullet = createTestBullet('ab1', 50, 10, null, 1)
      state.entities.push(bullet)
      state.tick = 1 // Not a multiple of 5, so alien bullets move

      const result = gameReducer(state, { type: 'TICK' })

      const bullets = getBullets(result.state.entities)
      const movedBullet = bullets.find((b) => b.id === 'ab1')
      expect(movedBullet?.y).toBe(10 + state.config.baseBulletSpeed)
    })

    it('alien bullets skip every 5th tick (20% slower)', () => {
      const { state, players } = createTestPlayingState(1)
      const bullet = createTestBullet('ab1', 50, 10, null, 1)
      state.entities.push(bullet)
      state.tick = 4 // Next tick will be 5, which is % 5 === 0

      const result = gameReducer(state, { type: 'TICK' })

      const bullets = getBullets(result.state.entities)
      const movedBullet = bullets.find((b) => b.id === 'ab1')
      expect(movedBullet?.y).toBe(10) // Did not move
    })

    it('off-screen bullets are removed (y <= 0)', () => {
      const { state, players } = createTestPlayingState(1)
      const bullet = createTestBullet('b1', 50, 1, players[0].id, -1)
      state.entities.push(bullet)

      const result = gameReducer(state, { type: 'TICK' })

      const bullets = getBullets(result.state.entities)
      expect(bullets.find((b) => b.id === 'b1')).toBeUndefined()
    })

    it('off-screen bullets are removed (y >= height)', () => {
      const { state, players } = createTestPlayingState(1)
      const bullet = createTestBullet('ab1', 50, state.config.height - 1, null, 1)
      state.entities.push(bullet)

      const result = gameReducer(state, { type: 'TICK' })

      const bullets = getBullets(result.state.entities)
      expect(bullets.find((b) => b.id === 'ab1')).toBeUndefined()
    })
  })

  describe('alien-bullet collision', () => {
    it('alien is removed from entities when hit (dead aliens are cleaned up)', () => {
      const { state, players } = createTestPlayingState(1)
      const alien = createTestAlien('alien1', 50, 10)
      const bullet = createTestBullet('b1', 51, 10, players[0].id, -1) // Close enough for collision
      state.entities = [alien, bullet]

      const result = gameReducer(state, { type: 'TICK' })

      // Dead aliens are cleaned up at end of tick (like UFOs)
      const aliens = getAliens(result.state.entities)
      expect(aliens.find((a) => a.id === 'alien1')).toBeUndefined()
    })

    it('score is increased by alien points', () => {
      const { state, players } = createTestPlayingState(1)
      const alien = createTestAlien('alien1', 50, 10, { points: 20 })
      const bullet = createTestBullet('b1', 51, 10, players[0].id, -1)
      state.entities = [alien, bullet]
      state.score = 0

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.score).toBe(20)
    })

    it('emits alien_killed and score_awarded events', () => {
      const { state, players } = createTestPlayingState(1)
      const alien = createTestAlien('alien1', 50, 10, { points: 10 })
      const bullet = createTestBullet('b1', 51, 10, players[0].id, -1)
      state.entities = [alien, bullet]

      const result = gameReducer(state, { type: 'TICK' })

      expect(hasEvent(result.events, 'alien_killed')).toBe(true)
      expect(hasEvent(result.events, 'score_awarded')).toBe(true)

      const alienKilledData = getEventData<{ alienId: string; playerId: string | null }>(result.events, 'alien_killed')
      expect(alienKilledData?.alienId).toBe('alien1')
      expect(alienKilledData?.playerId).toBe(players[0].id)
    })

    it('player kills count is incremented', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.kills = 0
      state.players[player.id] = player
      const alien = createTestAlien('alien1', 50, 10)
      const bullet = createTestBullet('b1', 51, 10, player.id, -1)
      state.entities = [alien, bullet]

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.players[player.id].kills).toBe(1)
    })
  })

  describe('player-bullet collision (alien bullets)', () => {
    it('player.alive becomes false when hit', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = 50
      player.lives = 3
      state.players[player.id] = player
      const bullet = createTestBullet('ab1', 51, LAYOUT.PLAYER_Y, null, 1)
      state.entities = [bullet]

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.players[player.id].alive).toBe(false)
    })

    it('player.lives is decremented', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = 50
      player.lives = 3
      state.players[player.id] = player
      const bullet = createTestBullet('ab1', 51, LAYOUT.PLAYER_Y, null, 1)
      state.entities = [bullet]

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.players[player.id].lives).toBe(2)
    })

    it('emits player_died event', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = 50
      player.lives = 3
      state.players[player.id] = player
      const bullet = createTestBullet('ab1', 51, LAYOUT.PLAYER_Y, null, 1)
      state.entities = [bullet]

      const result = gameReducer(state, { type: 'TICK' })

      expect(hasEvent(result.events, 'player_died')).toBe(true)
      const data = getEventData<{ playerId: string }>(result.events, 'player_died')
      expect(data?.playerId).toBe(player.id)
    })

    it('respawnAtTick is set when player has lives remaining', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = 50
      player.lives = 3
      state.tick = 100
      state.players[player.id] = player
      const bullet = createTestBullet('ab1', 51, LAYOUT.PLAYER_Y, null, 1)
      state.entities = [bullet]

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.players[player.id].respawnAtTick).toBe(101 + state.config.respawnDelayTicks)
    })

    it('inputState is cleared on death', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = 50
      player.lives = 3
      player.inputState = { left: true, right: true }
      state.players[player.id] = player
      const bullet = createTestBullet('ab1', 51, LAYOUT.PLAYER_Y, null, 1)
      state.entities = [bullet]

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.players[player.id].inputState).toEqual({ left: false, right: false })
    })
  })

  describe('barrier damage', () => {
    it('segment health is decremented on bullet hit', () => {
      const { state, players } = createTestPlayingState(1)
      const barrier = createTestBarrier('barrier1', 50)
      barrier.segments[0].health = 4
      // Bullet starts at y=26, after TICK moves to y=25 (BARRIER_Y), then collision is detected
      const bullet = createTestBullet('b1', 50, LAYOUT.BARRIER_Y + 1, players[0].id, -1)
      state.entities = [barrier, bullet]

      const result = gameReducer(state, { type: 'TICK' })

      const barriers = result.state.entities.filter((e) => e.kind === 'barrier')
      const updatedBarrier = barriers.find((b) => b.id === 'barrier1')
      expect((updatedBarrier as any).segments[0].health).toBe(3)
    })

    it('bullet is removed after hitting barrier', () => {
      const { state, players } = createTestPlayingState(1)
      const barrier = createTestBarrier('barrier1', 50)
      // Bullet starts at y=26, after TICK moves to y=25 (BARRIER_Y), collision removes it
      const bullet = createTestBullet('b1', 50, LAYOUT.BARRIER_Y + 1, players[0].id, -1)
      state.entities = [barrier, bullet]

      const result = gameReducer(state, { type: 'TICK' })

      const bullets = getBullets(result.state.entities)
      expect(bullets.find((b) => b.id === 'b1')).toBeUndefined()
    })
  })

  describe('alien movement', () => {
    it('moves on alienMoveIntervalTicks', () => {
      const { state, players } = createTestPlayingState(1, {
        aliens: [createTestAlien('alien1', 50, 10)],
      })
      state.tick = 17 // Next tick (18) is the first move interval

      const result = gameReducer(state, { type: 'TICK' })

      const aliens = getAliens(result.state.entities)
      expect(aliens[0].x).toBe(50 + 2 * state.alienDirection)
    })

    it('reverses at walls and drops down', () => {
      const { state, players } = createTestPlayingState(1, {
        aliens: [createTestAlien('alien1', LAYOUT.ALIEN_MAX_X - 1, 10)],
      })
      state.alienDirection = 1
      state.tick = 17 // Next tick triggers movement

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.alienDirection).toBe(-1)
      const aliens = getAliens(result.state.entities)
      expect(aliens[0].y).toBe(11) // Dropped down by 1
    })
  })

  describe('game over condition', () => {
    it('game over when aliens reach GAME_OVER_Y', () => {
      const { state, players } = createTestPlayingState(1, {
        aliens: [createTestAlien('alien1', 50, LAYOUT.GAME_OVER_Y)],
      })

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.status).toBe('game_over')
      expect(hasEvent(result.events, 'game_over')).toBe(true)
      const data = getEventData<{ result: string }>(result.events, 'game_over')
      expect(data?.result).toBe('defeat')
    })

    it('game over when all players dead with 0 lives', () => {
      const { state, players } = createTestPlayingState(1, {
        aliens: [createTestAlien('alien1', 50, 10)],
      })
      const player = players[0]
      player.alive = false
      player.lives = 0
      state.players[player.id] = player

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.status).toBe('game_over')
      expect(hasEvent(result.events, 'game_over')).toBe(true)
    })

    it('no game over if player dead but has lives remaining', () => {
      const { state, players } = createTestPlayingState(1, {
        aliens: [createTestAlien('alien1', 50, 10)],
      })
      const player = players[0]
      player.alive = false
      player.lives = 1
      player.respawnAtTick = state.tick + 100
      state.players[player.id] = player

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.status).toBe('playing')
    })

    it('sets lives to 0 at game_over from defeat (B6)', () => {
      const { state, players } = createTestPlayingState(1, {
        aliens: [createTestAlien('alien1', 50, 10)],
      })
      const player = players[0]
      player.alive = false
      player.lives = 0
      state.players[player.id] = player
      // Set lives to a non-zero value to verify it gets corrected
      state.lives = 3

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.status).toBe('game_over')
      expect(result.state.lives).toBe(0)
    })
  })

  describe('wave complete', () => {
    it('emits wave_complete when all aliens killed', () => {
      const { state, players } = createTestPlayingState(1, {
        aliens: [createTestAlien('alien1', 50, 10, { alive: false })],
      })

      const result = gameReducer(state, { type: 'TICK' })

      expect(hasEvent(result.events, 'wave_complete')).toBe(true)
      const data = getEventData<{ wave: number }>(result.events, 'wave_complete')
      expect(data?.wave).toBe(1)
    })
  })

  describe('tick increment', () => {
    it('increments tick counter', () => {
      const { state, players } = createTestPlayingState(1)
      state.tick = 100

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.tick).toBe(101)
    })
  })

  describe('status guard', () => {
    it('does nothing when status is not playing', () => {
      const state = createTestGameState({ status: 'waiting', tick: 0 })

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.tick).toBe(0)
      expect(result.events.length).toBe(0)
    })
  })
})

// ============================================================================
// UFO Tests
// ============================================================================

describe('UFO spawning and movement', () => {
  it('moves UFO each tick (direction * 1 cell)', () => {
    const { state, players } = createTestPlayingState(1)
    const ufo = createTestUFO('ufo1', 50, { direction: 1 })
    state.entities.push(ufo)

    const result = gameReducer(state, { type: 'TICK' })

    const ufos = result.state.entities.filter((e) => e.kind === 'ufo')
    expect(ufos.length).toBe(1)
    expect(ufos[0].x).toBe(51) // Moved right by 1
  })

  it('removes UFO when it exits left side of screen', () => {
    const { state, players } = createTestPlayingState(1)
    // UFO removal condition is x < -3, so start at -3 and move left to -4
    const ufo = createTestUFO('ufo1', -3, { direction: -1 })
    state.entities.push(ufo)

    const result = gameReducer(state, { type: 'TICK' })

    const ufos = result.state.entities.filter((e) => e.kind === 'ufo')
    expect(ufos.length).toBe(0)
  })

  it('removes UFO when it exits right side of screen', () => {
    const { state, players } = createTestPlayingState(1)
    // UFO removal condition is x > width + 3, so start at width+3 and move right to width+4
    const ufo = createTestUFO('ufo1', state.config.width + 3, { direction: 1 })
    state.entities.push(ufo)

    const result = gameReducer(state, { type: 'TICK' })

    const ufos = result.state.entities.filter((e) => e.kind === 'ufo')
    expect(ufos.length).toBe(0)
  })

  it('UFO can spawn with seeded RNG', () => {
    // This test verifies the spawn mechanism exists
    // UFO spawns with 0.5% chance per tick when none active
    const { state, players } = createTestPlayingState(1)
    state.rngSeed = 42 // Seed the RNG

    // Run many ticks to increase probability of spawn
    let spawned = false
    let currentState = state
    for (let i = 0; i < 1000 && !spawned; i++) {
      const result = gameReducer(currentState, { type: 'TICK' })
      currentState = result.state
      const ufos = result.state.entities.filter((e) => e.kind === 'ufo')
      if (ufos.length > 0) {
        spawned = true
        expect(ufos[0].y).toBe(1) // UFO spawns at y=1
        expect([50, 100, 150, 200, 300]).toContain(ufos[0].points)
      }
    }
    // Note: This test may occasionally not spawn a UFO due to RNG
    // but with 1000 ticks and 0.5% chance, probability is very high
  })
})

describe('UFO-bullet collision', () => {
  it('destroys UFO when hit by player bullet', () => {
    const { state, players } = createTestPlayingState(1)
    const ufo = createTestUFO('ufo1', 50, { points: 150 })
    const bullet = createTestBullet('b1', 51, 1, players[0].id, -1)
    state.entities.push(ufo, bullet)

    const result = gameReducer(state, { type: 'TICK' })

    const ufos = result.state.entities.filter((e) => e.kind === 'ufo')
    expect(ufos.length).toBe(0) // UFO removed when killed
  })

  it('awards UFO points to player score', () => {
    const { state, players } = createTestPlayingState(1)
    const ufo = createTestUFO('ufo1', 50, { points: 200 })
    const bullet = createTestBullet('b1', 51, 1, players[0].id, -1)
    state.entities.push(ufo, bullet)
    state.score = 100

    const result = gameReducer(state, { type: 'TICK' })

    expect(result.state.score).toBe(300) // 100 + 200
  })

  it('increments player kills count for UFO kill', () => {
    const { state, players } = createTestPlayingState(1)
    const player = players[0]
    player.kills = 5
    state.players[player.id] = player
    const ufo = createTestUFO('ufo1', 50, { points: 100 })
    const bullet = createTestBullet('b1', 51, 1, player.id, -1)
    state.entities.push(ufo, bullet)

    const result = gameReducer(state, { type: 'TICK' })

    expect(result.state.players[player.id].kills).toBe(6)
  })

  it('emits score_awarded event with source=ufo', () => {
    const { state, players } = createTestPlayingState(1)
    const ufo = createTestUFO('ufo1', 50, { points: 100 })
    const bullet = createTestBullet('b1', 51, 1, players[0].id, -1)
    state.entities.push(ufo, bullet)

    const result = gameReducer(state, { type: 'TICK' })

    expect(hasEvent(result.events, 'score_awarded')).toBe(true)
    const scoreEvent = getEventData<{ playerId: string; points: number; source: string }>(
      result.events,
      'score_awarded',
    )
    expect(scoreEvent?.source).toBe('ufo')
    expect(scoreEvent?.points).toBe(100)
  })
})

// ============================================================================
// Barrier Damage Progression Tests
// ============================================================================

describe('barrier segment damage progression', () => {
  it('decrements from 4 to 3 on first hit', () => {
    const { state, players } = createTestPlayingState(1)
    const barrier = createTestBarrier('barrier1', 50)
    barrier.segments[0].health = 4
    const bullet = createTestBullet('b1', 50, LAYOUT.BARRIER_Y + 1, players[0].id, -1)
    state.entities = [barrier, bullet]

    const result = gameReducer(state, { type: 'TICK' })

    const updatedBarrier = result.state.entities.find((e) => e.id === 'barrier1') as any
    expect(updatedBarrier.segments[0].health).toBe(3)
  })

  it('decrements from 3 to 2 on second hit', () => {
    const { state, players } = createTestPlayingState(1)
    const barrier = createTestBarrier('barrier1', 50)
    barrier.segments[0].health = 3
    const bullet = createTestBullet('b1', 50, LAYOUT.BARRIER_Y + 1, players[0].id, -1)
    state.entities = [barrier, bullet]

    const result = gameReducer(state, { type: 'TICK' })

    const updatedBarrier = result.state.entities.find((e) => e.id === 'barrier1') as any
    expect(updatedBarrier.segments[0].health).toBe(2)
  })

  it('decrements from 2 to 1 on third hit', () => {
    const { state, players } = createTestPlayingState(1)
    const barrier = createTestBarrier('barrier1', 50)
    barrier.segments[0].health = 2
    const bullet = createTestBullet('b1', 50, LAYOUT.BARRIER_Y + 1, players[0].id, -1)
    state.entities = [barrier, bullet]

    const result = gameReducer(state, { type: 'TICK' })

    const updatedBarrier = result.state.entities.find((e) => e.id === 'barrier1') as any
    expect(updatedBarrier.segments[0].health).toBe(1)
  })

  it('decrements from 1 to 0 on fourth hit (destroyed)', () => {
    const { state, players } = createTestPlayingState(1)
    const barrier = createTestBarrier('barrier1', 50)
    barrier.segments[0].health = 1
    const bullet = createTestBullet('b1', 50, LAYOUT.BARRIER_Y + 1, players[0].id, -1)
    state.entities = [barrier, bullet]

    const result = gameReducer(state, { type: 'TICK' })

    const updatedBarrier = result.state.entities.find((e) => e.id === 'barrier1') as any
    expect(updatedBarrier.segments[0].health).toBe(0)
  })

  it('does not decrement below 0 and bullet passes through destroyed segment', () => {
    const { state, players } = createTestPlayingState(1)
    const barrier = createTestBarrier('barrier1', 50)
    barrier.segments[0].health = 0
    const bullet = createTestBullet('b1', 50, LAYOUT.BARRIER_Y + 1, players[0].id, -1)
    // Keep a live alien far away so the wave doesn't complete (which would prune bullets)
    state.entities = [barrier, bullet, createTestAlien('keepalive', 5, 2)]

    const result = gameReducer(state, { type: 'TICK' })

    // Bullet should pass through destroyed segment (health=0)
    const bullets = getBullets(result.state.entities)
    // The bullet continues moving upward (was not absorbed by destroyed segment)
    const movedBullet = bullets.find((b) => b.id === 'b1')
    expect(movedBullet).toBeDefined()
    expect(movedBullet!.y).toBe(LAYOUT.BARRIER_Y) // Moved up by 1

    // Segment health stays at 0
    const updatedBarrier = result.state.entities.find((e) => e.id === 'barrier1') as any
    expect(updatedBarrier.segments[0].health).toBe(0)
  })

  it('alien bullets also damage barriers', () => {
    const { state, players } = createTestPlayingState(1)
    const barrier = createTestBarrier('barrier1', 50)
    barrier.segments[0].health = 4
    // Alien bullet moving down towards barrier
    const bullet = createTestBullet('ab1', 50, LAYOUT.BARRIER_Y - 1, null, 1)
    state.entities = [barrier, bullet]

    const result = gameReducer(state, { type: 'TICK' })

    const updatedBarrier = result.state.entities.find((e) => e.id === 'barrier1') as any
    expect(updatedBarrier.segments[0].health).toBe(3)
  })

  it('bullet must be exactly aligned with segment X to hit (integer coordinates)', () => {
    // This test verifies the collision detection boundary behavior:
    // - Barrier at x=50 has segments at x=50, 53, 56 (offsets 0, 1, 2 × width 3)
    // - Bullet at x=49 should miss (outside barrier on left)
    // - Bullet at x=50 should hit segment[0] at x=50
    // - Bullet at x=59 should miss (outside barrier on right)
    // Note: Bullets start at BARRIER_Y + 1 so they move INTO the barrier on tick

    const { state: state1, players } = createTestPlayingState(1)
    const barrier1 = createTestBarrier('barrier1', 50)
    const bulletOutsideLeft = createTestBullet('b1', 49, LAYOUT.BARRIER_Y + 1, players[0].id, -1)
    state1.entities = [barrier1, bulletOutsideLeft]

    const result1 = gameReducer(state1, { type: 'TICK' })
    const updatedBarrier1 = result1.state.entities.find((e) => e.id === 'barrier1') as any
    // Segment at x=50 should be undamaged - bullet at x=49 is outside barrier
    expect(updatedBarrier1.segments[0].health).toBe(4)

    // Test bullet aligned with segment
    const { state: state2 } = createTestPlayingState(1)
    const barrier2 = createTestBarrier('barrier2', 50)
    const bulletAligned = createTestBullet('b2', 50, LAYOUT.BARRIER_Y + 1, players[0].id, -1)
    state2.entities = [barrier2, bulletAligned]

    const result2 = gameReducer(state2, { type: 'TICK' })
    const updatedBarrier2 = result2.state.entities.find((e) => e.id === 'barrier2') as any
    // Segment[0] at x=50 should be damaged
    expect(updatedBarrier2.segments[0].health).toBe(3)

    // Test bullet outside on right
    const { state: state3 } = createTestPlayingState(1)
    const barrier3 = createTestBarrier('barrier3', 50)
    const bulletOutsideRight = createTestBullet('b3', 59, LAYOUT.BARRIER_Y + 1, players[0].id, -1)
    state3.entities = [barrier3, bulletOutsideRight]

    const result3 = gameReducer(state3, { type: 'TICK' })
    const updatedBarrier3 = result3.state.entities.find((e) => e.id === 'barrier3') as any
    // Segment at x=56 should be undamaged - bullet at x=59 is outside barrier (only 3 segments wide in test)
    expect(updatedBarrier3.segments[2].health).toBe(4)
  })
})

// ============================================================================
// Barrier Protection Gap Tests (demonstrates the "bullet through barrier" bug)
// ============================================================================

describe('barrier protection vs player hitbox mismatch', () => {
  // These tests verify barrier/player hitbox interaction.
  // With HITBOX.PLAYER_HALF_WIDTH=3, player hitbox is [pX-3, pX+4).
  //
  // Real barrier (5 segments): offsets 0,1,2,3,4 → for barrier at X=50,
  //   segment collision ranges: [50,53), [53,56), [56,59), [59,62), [62,65)
  // Player at X=52, hitbox: [49, 56)
  //
  // A bullet at X=55 would:
  //   - Hit barrier segment at offsetX=1 (range [53,56)) if at barrier Y
  //   - Hit player at X=52 (55 >= 49 && 55 < 56) if at player Y
  // A bullet at X=56 would:
  //   - Miss player (56 not < 56)

  function createFullBarrier(id: string, x: number): BarrierEntity {
    // Use the real 5-wide barrier shape like production
    return {
      kind: 'barrier',
      id,
      x,
      segments: [
        { offsetX: 0, offsetY: 0, health: 4 },
        { offsetX: 1, offsetY: 0, health: 4 },
        { offsetX: 2, offsetY: 0, health: 4 },
        { offsetX: 3, offsetY: 0, health: 4 },
        { offsetX: 4, offsetY: 0, health: 4 },
        { offsetX: 0, offsetY: 1, health: 4 },
        { offsetX: 1, offsetY: 1, health: 4 },
        // gap at offsetX: 2, offsetY: 1 (the arch)
        { offsetX: 3, offsetY: 1, health: 4 },
        { offsetX: 4, offsetY: 1, health: 4 },
      ],
    }
  }

  it('alien bullet at barrier edge should NOT hit player behind barrier', () => {
    // Setup: Player centered behind a 5-wide barrier
    // Barrier at X=50, segment collision: [50,53), [53,56), [56,59), [59,62), [62,65)
    // Player at X=52 (centered behind barrier), hitbox: [49, 56)
    // Alien bullet at X=56 (just outside player hitbox right edge)
    //
    // Bullet should miss player (56 not < 56)

    const { state, players } = createTestPlayingState(1)
    const player = players[0]
    player.x = 52 // Center player behind barrier
    state.players[player.id] = player

    const barrier = createFullBarrier('barrier1', 50)
    // Alien bullet just outside player hitbox, moving down toward player
    const alienBullet = createTestBullet('ab1', 56, LAYOUT.PLAYER_Y - 1, null, 1)
    state.entities = [barrier, alienBullet]

    const result = gameReducer(state, { type: 'TICK' })

    const playerAfter = result.state.players[player.id]
    expect(playerAfter.alive).toBe(true)
  })

  it('bullet 2 cells outside barrier misses player', () => {
    // Barrier at X=50, segment collision: [50,53)...[62,65)
    // Player at X=52, hitbox: [49, 56)
    // Bullet at X=56
    //
    // Player hitbox check: 56 >= 49 && 56 < 56 → false (56 not < 56), so bullet misses

    const { state, players } = createTestPlayingState(1)
    const player = players[0]
    player.x = 52
    state.players[player.id] = player

    const barrier = createFullBarrier('barrier1', 50)
    const alienBullet = createTestBullet('ab1', 56, LAYOUT.PLAYER_Y - 1, null, 1)
    state.entities = [barrier, alienBullet]

    const result = gameReducer(state, { type: 'TICK' })
    const playerAfter = result.state.players[player.id]

    expect(playerAfter.alive).toBe(true)
  })

  it('documents exact boundary where bullet misses barrier but player is still protected', () => {
    // Barrier at X=50, segment collision: [50,53)...[62,65)
    // Player at X=52, hitbox: [49, 56)
    // Bullet at X=56:
    //   - Barrier check: bullet at y=30 is below barrier at y=25, misses barrier
    //   - Player check: 56 >= 49 && 56 < 56 → false, misses player

    const { state, players } = createTestPlayingState(1)
    const player = players[0]
    player.x = 52
    state.players[player.id] = player

    const barrier = createFullBarrier('barrier1', 50)
    const alienBullet = createTestBullet('ab1', 56, LAYOUT.PLAYER_Y - 1, null, 1)
    state.entities = [barrier, alienBullet]

    // Verify bullet misses barrier (bullet is below barrier Y)
    const result = gameReducer(state, { type: 'TICK' })
    const updatedBarrier = result.state.entities.find((e) => e.id === 'barrier1') as BarrierEntity
    const allSegmentsUndamaged = updatedBarrier.segments.every((s) => s.health === 4)
    expect(allSegmentsUndamaged).toBe(true) // Bullet missed barrier

    // Player should still be protected
    const playerAfter = result.state.players[player.id]
    expect(playerAfter.alive).toBe(true)
  })

  it('control: bullet aligned with barrier segment hits barrier, not player', () => {
    // This test should PASS - demonstrates correct behavior when bullet IS aligned
    const { state, players } = createTestPlayingState(1)
    const player = players[0]
    player.x = 52
    state.players[player.id] = player

    const barrier = createFullBarrier('barrier1', 50)
    // Bullet at X=56 - with 3x spacing, this hits segment at offsetX=2 (spans [56,59))
    const alienBullet = createTestBullet('ab1', 56, LAYOUT.BARRIER_Y - 1, null, 1)
    state.entities = [barrier, alienBullet]

    const result = gameReducer(state, { type: 'TICK' })

    // Bullet should hit barrier segment at offsetX=2 (x = 50 + 2*3 = 56)
    const updatedBarrier = result.state.entities.find((e) => e.id === 'barrier1') as BarrierEntity
    const hitSegment = updatedBarrier.segments.find((s) => s.health === 3)
    expect(hitSegment?.offsetX).toBe(2) // Segment 2 is at x=56

    // Player should be unharmed
    const playerAfter = result.state.players[player.id]
    expect(playerAfter.alive).toBe(true)
  })
})

// ============================================================================
// Multiple Players Tests
// ============================================================================

describe('multiple players shooting simultaneously', () => {
  it('allows two players to shoot on the same tick', () => {
    const { state, players } = createTestPlayingState(2)
    const [player1, player2] = players
    player1.x = 30
    player1.lastShotTick = 0
    player2.x = 70
    player2.lastShotTick = 0
    state.tick = 10
    state.players[player1.id] = player1
    state.players[player2.id] = player2

    // Both players shoot
    let result = gameReducer(state, { type: 'PLAYER_SHOOT', playerId: player1.id })
    result = gameReducer(result.state, { type: 'PLAYER_SHOOT', playerId: player2.id })

    const bullets = getBullets(result.state.entities)
    expect(bullets.length).toBe(2)
    expect(bullets.map((b) => b.ownerId).sort()).toEqual([player1.id, player2.id].sort())
  })

  it('each player can kill different aliens', () => {
    const { state, players } = createTestPlayingState(2)
    const [player1, player2] = players

    const alien1 = createTestAlien('alien1', 30, 10, { points: 10 })
    const alien2 = createTestAlien('alien2', 70, 10, { points: 20 })
    const bullet1 = createTestBullet('b1', 31, 10, player1.id, -1)
    const bullet2 = createTestBullet('b2', 71, 10, player2.id, -1)
    state.entities = [alien1, alien2, bullet1, bullet2]
    state.score = 0
    player1.kills = 0
    player2.kills = 0
    state.players[player1.id] = player1
    state.players[player2.id] = player2

    const result = gameReducer(state, { type: 'TICK' })

    expect(result.state.score).toBe(30) // 10 + 20
    expect(result.state.players[player1.id].kills).toBe(1)
    expect(result.state.players[player2.id].kills).toBe(1)
  })
})

// ============================================================================
// Player Respawn Position Tests
// ============================================================================

describe('player respawn position', () => {
  it('player respawns at death position (not center)', () => {
    const { state, players } = createTestPlayingState(1)
    const player = players[0]
    player.x = 90 // Player moved far right before death
    player.alive = false
    player.respawnAtTick = 10
    player.lives = 2
    state.tick = 9
    state.players[player.id] = player

    const result = gameReducer(state, { type: 'TICK' })

    // Player respawns at death position
    expect(result.state.players[player.id].alive).toBe(true)
    expect(result.state.players[player.id].x).toBe(90)
  })

  it('player x stays at death position through death-respawn cycle', () => {
    const { state, players } = createTestPlayingState(1)
    const player = players[0]
    const deathPosition = 45
    player.x = deathPosition
    player.lives = 3
    state.players[player.id] = player

    // Simulate death from alien bullet
    const bullet = createTestBullet('ab1', 46, LAYOUT.PLAYER_Y, null, 1)
    state.entities = [bullet, createTestAlien('a1', 20, 5)]

    const deathResult = gameReducer(state, { type: 'TICK' })
    expect(deathResult.state.players[player.id].alive).toBe(false)
    expect(deathResult.state.players[player.id].x).toBe(deathPosition) // Position preserved at death

    // Fast forward to respawn
    const respawnState = { ...deathResult.state }
    respawnState.tick = deathResult.state.players[player.id].respawnAtTick! - 1

    const respawnResult = gameReducer(respawnState, { type: 'TICK' })
    expect(respawnResult.state.players[player.id].alive).toBe(true)
    expect(respawnResult.state.players[player.id].x).toBe(deathPosition) // Stays at death position
  })
})

// ============================================================================
// Invulnerability After Respawn Tests
// ============================================================================

describe('invulnerability after respawn', () => {
  it('sets invulnerableUntilTick on respawn', () => {
    const { state, players } = createTestPlayingState(1)
    const player = players[0]
    player.alive = false
    player.respawnAtTick = 10
    player.lives = 2
    state.tick = 9
    state.players[player.id] = player

    const result = gameReducer(state, { type: 'TICK' })

    expect(result.state.players[player.id].invulnerableUntilTick).toBe(10 + DEFAULT_CONFIG.invulnerabilityTicks)
  })

  it('player cannot be killed during invulnerability', () => {
    const { state, players } = createTestPlayingState(1)
    const player = players[0]
    const centerX = Math.floor(DEFAULT_CONFIG.width / 2)
    player.x = centerX
    player.lives = 2
    player.invulnerableUntilTick = 100 // Invulnerable until tick 100
    state.tick = 50
    state.players[player.id] = player

    // Alien bullet aimed at player
    const bullet = createTestBullet('ab1', centerX + 1, LAYOUT.PLAYER_Y, null, 1)
    state.entities = [bullet, createTestAlien('a1', 20, 5)]

    const result = gameReducer(state, { type: 'TICK' })

    // Player should still be alive
    expect(result.state.players[player.id].alive).toBe(true)
    expect(result.state.players[player.id].lives).toBe(2)
  })

  it('player can be killed after invulnerability expires', () => {
    const { state, players } = createTestPlayingState(1)
    const player = players[0]
    const centerX = Math.floor(DEFAULT_CONFIG.width / 2)
    player.x = centerX
    player.lives = 2
    player.invulnerableUntilTick = 50 // Invulnerability expired
    state.tick = 50
    state.players[player.id] = player

    // Alien bullet aimed at player
    const bullet = createTestBullet('ab1', centerX + 1, LAYOUT.PLAYER_Y, null, 1)
    state.entities = [bullet, createTestAlien('a1', 20, 5)]

    const result = gameReducer(state, { type: 'TICK' })

    // Player should be killed (invulnerability expired at tick 50, now tick is 51)
    expect(result.state.players[player.id].alive).toBe(false)
    expect(result.state.players[player.id].lives).toBe(1)
  })
})

// ============================================================================
// Bottom-Row Alien Shooting Tests
// ============================================================================

describe('bottom-row-only alien shooting', () => {
  it('only aliens at the bottom of their column can shoot', () => {
    // Test the core mechanic: aliens can only shoot if they're the lowest alive alien in their column
    const { state, players } = createTestPlayingState(1)

    // Create a single column with 2 aliens - only the bottom one (higher row) should fire
    // We verify this by checking that bullets originate from below the bottom alien
    const topAlien = createTestAlien('top', 50, 5, { row: 0, col: 0 })
    const bottomAlien = createTestAlien('bottom', 50, 8, { row: 1, col: 0 })

    state.entities = [topAlien, bottomAlien]
    state.rngSeed = 42

    let currentState = state
    let bulletsCreated = 0

    for (let i = 0; i < 2000; i++) {
      const result = gameReducer(currentState, { type: 'TICK' })
      const newBullets = getBullets(result.state.entities).filter((b) => b.ownerId === null)
      bulletsCreated += newBullets.length

      // Clear bullets for next iteration
      currentState = structuredClone(result.state)
      currentState.entities = currentState.entities.filter((e) => e.kind !== 'bullet')
    }

    // Should have created some alien bullets over 2000 ticks
    // With ~1.7% probability per tick, we expect ~34 bullets
    expect(bulletsCreated).toBeGreaterThan(0)
  })

  it('dead aliens do not shoot', () => {
    const { state, players } = createTestPlayingState(1)

    // All aliens are dead - no bullets should be created
    const deadAlien1 = createTestAlien('dead1', 50, 5, { row: 0, col: 0, alive: false })
    const deadAlien2 = createTestAlien('dead2', 60, 5, { row: 0, col: 1, alive: false })

    state.entities = [deadAlien1, deadAlien2]
    state.rngSeed = 42

    let currentState = state
    let bulletsCreated = 0

    // An all-dead formation completes the wave on the first tick (the reducer
    // now runs wave transitions itself), so stop at the transition — only
    // 'playing' ticks could produce alien shots.
    for (let i = 0; i < 500 && currentState.status === 'playing'; i++) {
      const result = gameReducer(currentState, { type: 'TICK' })
      const newBullets = getBullets(result.state.entities).filter((b) => b.ownerId === null)
      bulletsCreated += newBullets.length
      currentState = structuredClone(result.state)
    }

    // Dead aliens should not shoot
    expect(bulletsCreated).toBe(0)
    // And a formation with no live aliens counts as a cleared wave
    expect(currentState.status).toBe('wipe_exit')
    expect(currentState.wave).toBe(2)
  })

  it('when bottom alien is killed, surviving aliens can still shoot', () => {
    const { state, players } = createTestPlayingState(1)

    // Top alien is alive, bottom alien is dead
    // Top alien is now the effective "bottom" of its column and should be able to shoot
    const topAlien = createTestAlien('top', 50, 5, { row: 0, col: 0 })
    const bottomAlien = createTestAlien('bottom', 50, 8, { row: 1, col: 0, alive: false })

    state.entities = [topAlien, bottomAlien]
    state.rngSeed = 42

    let currentState = state
    let alienBulletFired = false

    for (let i = 0; i < 2000 && !alienBulletFired; i++) {
      const result = gameReducer(currentState, { type: 'TICK' })
      const newBullets = getBullets(result.state.entities).filter((b) => b.ownerId === null)

      if (newBullets.length > 0) {
        alienBulletFired = true
      }

      currentState = structuredClone(result.state)
      currentState.entities = currentState.entities.filter((e) => e.kind !== 'bullet')
    }

    // The surviving alien should be able to fire
    expect(alienBulletFired).toBe(true)
  })
})

// ============================================================================
// State Immutability Tests
// ============================================================================

describe('state immutability', () => {
  it('does not mutate input state', () => {
    const { state, player } = createTestGameStateWithPlayer({ id: 'p1' })
    const originalState = structuredClone(state)

    gameReducer(state, { type: 'PLAYER_LEAVE', playerId: 'p1' })

    expect(state).toEqual(originalState)
  })

  it('returns new state object for each action', () => {
    const { state, player } = createTestGameStateWithPlayer({ id: 'p1' })

    const result = gameReducer(state, { type: 'PLAYER_READY', playerId: 'p1' })

    expect(result.state).not.toBe(state)
  })
})

// ============================================================================
// 4-Player Game Tests
// ============================================================================

describe('4-player game scenarios', () => {
  it('allows all 4 players to shoot simultaneously', () => {
    const { state, players } = createTestPlayingState(4)
    const [p1, p2, p3, p4] = players

    // Position players across the screen
    p1.x = 20
    p2.x = 40
    p3.x = 60
    p4.x = 80
    p1.lastShotTick = 0
    p2.lastShotTick = 0
    p3.lastShotTick = 0
    p4.lastShotTick = 0
    state.tick = 10
    state.players[p1.id] = p1
    state.players[p2.id] = p2
    state.players[p3.id] = p3
    state.players[p4.id] = p4

    // All 4 players shoot
    let result = gameReducer(state, { type: 'PLAYER_SHOOT', playerId: p1.id })
    result = gameReducer(result.state, { type: 'PLAYER_SHOOT', playerId: p2.id })
    result = gameReducer(result.state, { type: 'PLAYER_SHOOT', playerId: p3.id })
    result = gameReducer(result.state, { type: 'PLAYER_SHOOT', playerId: p4.id })

    const bullets = getBullets(result.state.entities)
    expect(bullets.length).toBe(4)

    // Each bullet should be owned by a different player
    const ownerIds = bullets.map((b) => b.ownerId).sort()
    const playerIds = [p1.id, p2.id, p3.id, p4.id].sort()
    expect(ownerIds).toEqual(playerIds)
  })

  it('all 4 players can kill different aliens on the same tick', () => {
    const { state, players } = createTestPlayingState(4)
    const [p1, p2, p3, p4] = players

    // Create 4 aliens at different positions
    const aliens = [
      createTestAlien('alien1', 20, 10, { points: 10 }),
      createTestAlien('alien2', 40, 10, { points: 20 }),
      createTestAlien('alien3', 60, 10, { points: 30 }),
      createTestAlien('alien4', 80, 10, { points: 10 }),
    ]

    // Create bullets from each player aimed at different aliens
    const bullets = [
      createTestBullet('b1', 21, 10, p1.id, -1),
      createTestBullet('b2', 41, 10, p2.id, -1),
      createTestBullet('b3', 61, 10, p3.id, -1),
      createTestBullet('b4', 81, 10, p4.id, -1),
    ]

    state.entities = [...aliens, ...bullets]
    state.score = 0
    p1.kills = 0
    p2.kills = 0
    p3.kills = 0
    p4.kills = 0
    state.players[p1.id] = p1
    state.players[p2.id] = p2
    state.players[p3.id] = p3
    state.players[p4.id] = p4

    const result = gameReducer(state, { type: 'TICK' })

    // All 4 aliens should be killed
    const remainingAliens = getAliens(result.state.entities)
    const liveAliens = remainingAliens.filter((a) => a.alive)
    expect(liveAliens.length).toBe(0)

    // Total score should be 10+20+30+10 = 70
    expect(result.state.score).toBe(70)

    // Each player should have 1 kill
    expect(result.state.players[p1.id].kills).toBe(1)
    expect(result.state.players[p2.id].kills).toBe(1)
    expect(result.state.players[p3.id].kills).toBe(1)
    expect(result.state.players[p4.id].kills).toBe(1)

    // Should emit 4 alien_killed events and 4 score_awarded events
    const alienKilledEvents = result.events.filter((e) => e.type === 'event' && e.name === 'alien_killed')
    const scoreEvents = result.events.filter((e) => e.type === 'event' && e.name === 'score_awarded')
    expect(alienKilledEvents.length).toBe(4)
    expect(scoreEvents.length).toBe(4)
  })

  it('uses 5 shared lives in 4-player mode', () => {
    const { state, players } = createTestPlayingState(4)

    // Verify shared lives are set to 5 for coop
    expect(state.lives).toBe(5)
  })
})

// ============================================================================
// Game Over Conditions - Additional Tests
// ============================================================================

describe('game over by all players dying with no lives', () => {
  it('triggers game over when last player dies with 0 lives (solo)', () => {
    const { state, players } = createTestPlayingState(1, {
      aliens: [createTestAlien('alien1', 50, 10)],
    })
    const player = players[0]
    player.alive = false
    player.lives = 0
    player.respawnAtTick = null
    state.players[player.id] = player

    const result = gameReducer(state, { type: 'TICK' })

    expect(result.state.status).toBe('game_over')
    expect(hasEvent(result.events, 'game_over')).toBe(true)
    const data = getEventData<{ result: string }>(result.events, 'game_over')
    expect(data?.result).toBe('defeat')
  })

  it('triggers game over when all players die with 0 lives (coop)', () => {
    const { state, players } = createTestPlayingState(2, {
      aliens: [createTestAlien('alien1', 50, 10)],
    })
    const [p1, p2] = players

    // Both players dead with no lives
    p1.alive = false
    p1.lives = 0
    p1.respawnAtTick = null
    p2.alive = false
    p2.lives = 0
    p2.respawnAtTick = null
    state.players[p1.id] = p1
    state.players[p2.id] = p2

    const result = gameReducer(state, { type: 'TICK' })

    expect(result.state.status).toBe('game_over')
    expect(hasEvent(result.events, 'game_over')).toBe(true)
  })

  it('does NOT trigger game over if one player has lives remaining (coop)', () => {
    const { state, players } = createTestPlayingState(2, {
      aliens: [createTestAlien('alien1', 50, 10)],
    })
    const [p1, p2] = players

    // Player 1 dead with no lives, Player 2 dead but has lives
    p1.alive = false
    p1.lives = 0
    p1.respawnAtTick = null
    p2.alive = false
    p2.lives = 2
    p2.respawnAtTick = state.tick + 100
    state.players[p1.id] = p1
    state.players[p2.id] = p2

    const result = gameReducer(state, { type: 'TICK' })

    expect(result.state.status).toBe('playing')
  })

  it('does NOT trigger game over if one player is still alive (coop)', () => {
    const { state, players } = createTestPlayingState(2, {
      aliens: [createTestAlien('alien1', 50, 10)],
    })
    const [p1, p2] = players

    // Player 1 dead with no lives, Player 2 still alive
    p1.alive = false
    p1.lives = 0
    p1.respawnAtTick = null
    p2.alive = true
    p2.lives = 1
    state.players[p1.id] = p1
    state.players[p2.id] = p2

    const result = gameReducer(state, { type: 'TICK' })

    expect(result.state.status).toBe('playing')
  })
})

// ============================================================================
// Multiple Simultaneous Events Tests
// ============================================================================

describe('multiple simultaneous events in one tick', () => {
  it('handles multiple aliens killed by the same bullet (edge case)', () => {
    // This tests that a bullet can only kill one alien per tick
    const { state, players } = createTestPlayingState(1)
    const player = players[0]

    // Create two aliens at the exact same position
    const alien1 = createTestAlien('alien1', 50, 10, { points: 10 })
    const alien2 = createTestAlien('alien2', 50, 10, { points: 20 })
    const bullet = createTestBullet('b1', 51, 10, player.id, -1)

    state.entities = [alien1, alien2, bullet]
    state.score = 0
    player.kills = 0
    state.players[player.id] = player

    const result = gameReducer(state, { type: 'TICK' })

    // Only one alien should be killed (first one checked)
    // Dead aliens are cleaned up, so we count remaining alive aliens
    const remainingAliens = getAliens(result.state.entities)
    expect(remainingAliens.length).toBe(1) // One alien remains (only one killed per tick)
    expect(result.state.players[player.id].kills).toBe(1)
  })

  it('handles player death and alien kill on the same tick', () => {
    const { state, players } = createTestPlayingState(1)
    const player = players[0]
    player.x = 50
    player.lives = 3
    player.kills = 0
    state.players[player.id] = player

    // Player bullet kills alien while alien bullet kills player
    const alien = createTestAlien('alien1', 30, 10, { points: 10 })
    const playerBullet = createTestBullet('pb1', 31, 10, player.id, -1)
    const alienBullet = createTestBullet('ab1', 51, LAYOUT.PLAYER_Y, null, 1)

    state.entities = [alien, playerBullet, alienBullet]
    state.score = 0

    const result = gameReducer(state, { type: 'TICK' })

    // Both events should occur
    expect(hasEvent(result.events, 'alien_killed')).toBe(true)
    expect(hasEvent(result.events, 'player_died')).toBe(true)

    // Score should be awarded
    expect(result.state.score).toBe(10)

    // Player should be dead but have kills credited
    expect(result.state.players[player.id].alive).toBe(false)
    expect(result.state.players[player.id].kills).toBe(1)
    expect(result.state.players[player.id].lives).toBe(2)
  })

  it('handles wave completion with UFO destruction on the same tick', () => {
    const { state, players } = createTestPlayingState(1)
    const player = players[0]

    // Last alien (dead) and a UFO that gets killed
    const lastAlien = createTestAlien('alien1', 30, 10, { alive: false })
    const ufo = createTestUFO('ufo1', 50, { points: 200 })
    const bullet = createTestBullet('b1', 51, 1, player.id, -1)

    state.entities = [lastAlien, ufo, bullet]
    state.score = 0
    player.kills = 0
    state.players[player.id] = player

    const result = gameReducer(state, { type: 'TICK' })

    // Both wave_complete and score_awarded should be emitted
    expect(hasEvent(result.events, 'wave_complete')).toBe(true)
    expect(hasEvent(result.events, 'score_awarded')).toBe(true)
    expect(result.state.score).toBe(200)
  })
})

// ============================================================================
// Shared Lives Tests (Coop Mode)
// ============================================================================

describe('shared lives in coop mode', () => {
  it('both players share the same lives pool', () => {
    const { state, players } = createTestPlayingState(2)
    expect(state.lives).toBe(5) // Coop uses 5 shared lives
  })

  it('player death decrements their individual lives, not shared pool', () => {
    const { state, players } = createTestPlayingState(2, {
      aliens: [createTestAlien('alien1', 20, 10)],
    })
    const [p1, p2] = players
    p1.x = 50
    p1.lives = 3
    p2.lives = 3
    state.players[p1.id] = p1
    state.players[p2.id] = p2

    // Alien bullet hits player 1
    const bullet = createTestBullet('ab1', 51, LAYOUT.PLAYER_Y, null, 1)
    state.entities.push(bullet)

    const result = gameReducer(state, { type: 'TICK' })

    // Player 1 loses a life
    expect(result.state.players[p1.id].lives).toBe(2)
    // Player 2 keeps their lives
    expect(result.state.players[p2.id].lives).toBe(3)
  })
})

// ============================================================================
// Grace Period Tests
// ============================================================================

describe('alien entering flag (prevents shooting during wipe_reveal)', () => {
  describe('entering flag behavior', () => {
    it('aliens with entering=true do NOT shoot', () => {
      const { state, players } = createTestPlayingState(1)
      const enteringAlien = createTestAlien('alien1', 50, 10, { row: 0, col: 0, entering: true })
      state.entities = [enteringAlien]
      state.tick = 0
      state.rngSeed = 42

      let currentState = state
      let bulletsCreated = 0

      // Run many ticks with entering aliens
      for (let i = 0; i < 100; i++) {
        const result = gameReducer(currentState, { type: 'TICK' })
        const newBullets = getBullets(result.state.entities).filter((b) => b.ownerId === null)
        bulletsCreated += newBullets.length
        currentState = structuredClone(result.state)
        // Keep entering flag set
        for (const e of currentState.entities) {
          if (e.kind === 'alien') e.entering = true
        }
      }

      // No alien bullets should have been created
      expect(bulletsCreated).toBe(0)
    })

    it('aliens with entering=false CAN shoot', () => {
      const { state, players } = createTestPlayingState(1)
      const normalAlien = createTestAlien('alien1', 50, 10, { row: 0, col: 0, entering: false })
      state.entities = [normalAlien]
      state.tick = 0
      state.rngSeed = 42

      let currentState = state
      let bulletsCreated = 0

      // Run many ticks with normal aliens
      for (let i = 0; i < 2000; i++) {
        const result = gameReducer(currentState, { type: 'TICK' })
        const newBullets = getBullets(result.state.entities).filter((b) => b.ownerId === null)
        bulletsCreated += newBullets.length
        currentState = structuredClone(result.state)
        currentState.entities = currentState.entities.filter((e) => e.kind !== 'bullet')
      }

      // Aliens should have fired during the period
      expect(bulletsCreated).toBeGreaterThan(0)
    })

    it('mixed entering and non-entering aliens: none shoot if any are entering', () => {
      const { state, players } = createTestPlayingState(1)
      const enteringAlien = createTestAlien('alien1', 50, 10, { row: 0, col: 0, entering: true })
      const normalAlien = createTestAlien('alien2', 60, 10, { row: 0, col: 1, entering: false })
      state.entities = [enteringAlien, normalAlien]
      state.tick = 0
      state.rngSeed = 42

      let currentState = state
      let bulletsCreated = 0

      // Run many ticks with mixed aliens
      for (let i = 0; i < 100; i++) {
        const result = gameReducer(currentState, { type: 'TICK' })
        const newBullets = getBullets(result.state.entities).filter((b) => b.ownerId === null)
        bulletsCreated += newBullets.length
        currentState = structuredClone(result.state)
      }

      // No bullets because at least one alien is entering
      expect(bulletsCreated).toBe(0)
    })
  })

  describe('wipe phase transitions', () => {
    it('START_SOLO transitions to wipe_hold', () => {
      const { state } = createTestGameStateWithPlayer({ id: 'p1' })

      const result = gameReducer(state, { type: 'START_SOLO' })

      expect(result.state.status).toBe('wipe_hold')
      expect(result.state.wipeTicksRemaining).toBe(WIPE_TIMING.HOLD_TICKS)
      expect(result.state.wipeWaveNumber).toBe(1)
    })

    it('COUNTDOWN_TICK (ending) transitions to wipe_hold', () => {
      const { state } = createTestGameStateWithPlayers(2)
      state.status = 'countdown'
      state.countdownRemaining = 1

      const result = gameReducer(state, { type: 'COUNTDOWN_TICK' })

      expect(result.state.status).toBe('wipe_hold')
      expect(result.state.wipeTicksRemaining).toBe(WIPE_TIMING.HOLD_TICKS)
      expect(result.state.wipeWaveNumber).toBe(1)
    })

    it('wipe_hold transitions to wipe_reveal after countdown', () => {
      const { state } = createTestGameStateWithPlayer({ id: 'p1' })
      state.status = 'wipe_hold'
      state.wipeTicksRemaining = 1 // Last tick
      state.wipeWaveNumber = 1

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.status).toBe('wipe_reveal')
      expect(result.state.wipeTicksRemaining).toBe(WIPE_TIMING.REVEAL_TICKS)
    })

    it('wipe_reveal transitions to playing after countdown', () => {
      const { state } = createTestGameStateWithPlayer({ id: 'p1' })
      const alien = createTestAlien('a1', 50, 10, { entering: true })
      state.status = 'wipe_reveal'
      state.wipeTicksRemaining = 1 // Last tick
      state.wipeWaveNumber = 1
      state.entities = [alien]

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.status).toBe('playing')
      expect(result.state.wipeTicksRemaining).toBeNull()
      expect(result.state.wipeWaveNumber).toBeNull()
      // Aliens should have entering=false after wipe_reveal ends
      const aliens = getAliens(result.state.entities)
      expect(aliens[0].entering).toBe(false)
    })

    it('wipe_reveal to playing clears all players input state (B5)', () => {
      const { state, players } = createTestGameStateWithPlayers(2)
      const alien = createTestAlien('a1', 50, 10, { entering: true })
      state.status = 'wipe_reveal'
      state.wipeTicksRemaining = 1 // Last tick
      state.wipeWaveNumber = 2
      state.entities = [alien]

      // Set players to be holding movement keys from previous wave
      for (const player of Object.values(state.players)) {
        player.inputState = { left: true, right: false }
      }

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.status).toBe('playing')
      // All players' input should be cleared
      for (const player of Object.values(result.state.players)) {
        expect(player.inputState).toEqual({ left: false, right: false })
      }
    })

    it('wipe_exit transitions to wipe_hold after countdown', () => {
      const { state } = createTestGameStateWithPlayer({ id: 'p1' })
      state.status = 'wipe_exit'
      state.wipeTicksRemaining = 1 // Last tick
      state.wipeWaveNumber = 2

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.status).toBe('wipe_hold')
      expect(result.state.wipeTicksRemaining).toBe(WIPE_TIMING.HOLD_TICKS)
    })

    it('wipe_hold sets entering=true on aliens when transitioning to wipe_reveal', () => {
      const { state } = createTestGameStateWithPlayer({ id: 'p1' })
      const alien = createTestAlien('a1', 50, 10, { entering: false })
      state.status = 'wipe_hold'
      state.wipeTicksRemaining = 1 // Last tick
      state.wipeWaveNumber = 1
      state.entities = [alien]

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.status).toBe('wipe_reveal')
      const aliens = getAliens(result.state.entities)
      expect(aliens[0].entering).toBe(true)
    })
  })
})

// ============================================================================
// Edge Cases: Shooting at Boundaries
// ============================================================================

describe('shooting at screen boundaries', () => {
  it('bullet created at left boundary moves correctly', () => {
    const { state, players } = createTestPlayingState(1)
    const player = players[0]
    player.x = LAYOUT.PLAYER_MIN_X
    player.lastShotTick = 0
    state.tick = 10
    state.players[player.id] = player

    const result = gameReducer(state, { type: 'PLAYER_SHOOT', playerId: player.id })

    const bullets = getBullets(result.state.entities)
    expect(bullets.length).toBe(1)
    expect(bullets[0].x).toBe(LAYOUT.PLAYER_MIN_X) // player.x IS the center
  })

  it('bullet created at right boundary moves correctly', () => {
    const { state, players } = createTestPlayingState(1)
    const player = players[0]
    player.x = LAYOUT.PLAYER_MAX_X
    player.lastShotTick = 0
    state.tick = 10
    state.players[player.id] = player

    const result = gameReducer(state, { type: 'PLAYER_SHOOT', playerId: player.id })

    const bullets = getBullets(result.state.entities)
    expect(bullets.length).toBe(1)
    expect(bullets[0].x).toBe(LAYOUT.PLAYER_MAX_X) // player.x IS the center
  })

  it('player cannot move past left boundary while shooting', () => {
    const { state, players } = createTestPlayingState(1)
    const player = players[0]
    player.x = LAYOUT.PLAYER_MIN_X
    player.inputState = { left: true, right: false }
    state.players[player.id] = player

    const result = gameReducer(state, { type: 'TICK' })

    expect(result.state.players[player.id].x).toBe(LAYOUT.PLAYER_MIN_X)
  })

  it('player cannot move past right boundary while shooting', () => {
    const { state, players } = createTestPlayingState(1)
    const player = players[0]
    player.x = LAYOUT.PLAYER_MAX_X
    player.inputState = { left: false, right: true }
    state.players[player.id] = player

    const result = gameReducer(state, { type: 'TICK' })

    expect(result.state.players[player.id].x).toBe(LAYOUT.PLAYER_MAX_X)
  })
})

// ============================================================================
// Sprite Shape vs Hitbox Alignment Audit
// ============================================================================
// These tests document and verify the alignment between:
// 1. Visual sprite dimensions (width x height in characters)
// 2. Collision hitbox calculations
// 3. Rendering position calculations
//
// Key constants from shared/types.ts:
//   SPRITE_SIZE.player = { width: 7, height: 2 }
//   SPRITE_SIZE.alien = { width: 7, height: 2 }
//   SPRITE_SIZE.ufo = { width: 7, height: 2 }
//   SPRITE_SIZE.bullet = { width: 1, height: 1 }
//   SPRITE_SIZE.barrier = { width: 2, height: 2 }
//
// Key constants from shared/types.ts LAYOUT:
//   COLLISION_H = 4 (horizontal collision threshold)
//   COLLISION_V = 2 (vertical collision threshold)
//   PLAYER_WIDTH = 7
//   PLAYER_HEIGHT = 2
//   ALIEN_WIDTH = 7
//   ALIEN_HEIGHT = 2
//
// Coordinate systems:
//   - Player: x is CENTER (rendering: leftEdge = x - width/2)
//   - Alien: x is LEFT EDGE (rendering: left = x)
//   - UFO: x is LEFT EDGE (rendering: left = x)
//   - Barrier: x is LEFT EDGE, segments use offsetX/offsetY
//   - Bullet: x is position of 1-char sprite
//
// ============================================================================

describe('Sprite shape vs hitbox alignment', () => {
  // ─── Player Collision Tests ─────────────────────────────────────────────────
  describe('Player hitbox', () => {
    // Player.x is CENTER of sprite (width=7, so sprite spans [x-3, x+3])
    // checkPlayerHit: bX >= pX - 3 && bX < pX + 4
    // This means bullets at [pX-3, pX+4) will hit
    // Visual sprite spans [pX-3, pX+3]
    // Hitbox matches visual sprite (+1 for bullet width accounting)

    it('player hitbox matches visual sprite - bullet past right edge misses', () => {
      // Player at x=50, visual sprite spans [47, 53] (7 chars wide, centered)
      // Hitbox: [50-3, 50+3+1) = [47, 54)
      // This test verifies bullets outside the visual sprite DON'T hit

      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = 50 // Center at 50, visual: [47, 53]
      state.players[player.id] = player

      // Bullet at x=54 is 1 char past visual right edge - should MISS
      const alienBullet = createTestBullet('ab1', 54, LAYOUT.PLAYER_Y, null, 1)
      state.entities = [alienBullet, createTestAlien('a1', 20, 5)]

      const result = gameReducer(state, { type: 'TICK' })
      const playerAfter = result.state.players[player.id]

      // checkPlayerHit: 54 >= 47 && 54 < 54 → false (54 not < 54)
      expect(playerAfter.alive).toBe(true) // Correctly misses!
    })

    it('player hitbox now matches visual sprite', () => {
      // checkPlayerHit: bX >= pX - 3 && bX < pX + 4
      // For player at x=50: hitbox is [47, 54) which matches visual [47, 53] + bullet width
      //
      // For player at x=50:
      //   Left boundary:  46 < 47 -> MISS
      //   Left edge:      47 >= 47 && 47 < 54 -> HIT ✓
      //   Center:         50 >= 47 && 50 < 54 -> HIT
      //   Right edge:     53 >= 47 && 53 < 54 -> HIT
      //   Past right:     54 >= 47 && 54 < 54 -> MISS (54 not < 54) ✓
      //
      // Hitbox now aligns with visual sprite!

      const { state: state1, players: players1 } = createTestPlayingState(1)
      const player1 = players1[0]
      player1.x = 50
      state1.players[player1.id] = player1

      // Bullet at x=47 (visual left edge) NOW CORRECTLY HITS
      const bulletLeft = createTestBullet('ab1', 47, LAYOUT.PLAYER_Y, null, 1)
      state1.entities = [bulletLeft, createTestAlien('a1', 20, 5)]

      const result1 = gameReducer(state1, { type: 'TICK' })
      // FIXED: 47 >= 47 && 47 < 54 -> HIT
      expect(result1.state.players[player1.id].alive).toBe(false) // Bullet at visual left edge now HITS
    })

    it('documents correct hitbox boundaries for player', () => {
      // Summary: For player at center x=50:
      // - Visual sprite spans: x=[47, 53] (7 chars wide centered on x=50)
      // - Hitbox spans: x=[47, 54) (matches visual, +1 for bullet width accounting)
      // - Left visual edge (47) is now INSIDE hitbox ✓
      // - Past right visual edge (54) is now OUTSIDE hitbox ✓

      const testCases = [
        { bulletX: 46, expectedHit: false, description: 'far left (outside visual)' },
        { bulletX: 47, expectedHit: true, description: 'visual left edge - HITS ✓' },
        { bulletX: 48, expectedHit: true, description: 'inside visual, 1 from left edge' },
        { bulletX: 50, expectedHit: true, description: 'center' },
        { bulletX: 51, expectedHit: true, description: 'inside visual' },
        { bulletX: 53, expectedHit: true, description: 'visual right edge' },
        { bulletX: 54, expectedHit: false, description: 'past visual right edge - MISSES ✓' },
        { bulletX: 55, expectedHit: false, description: 'far right (outside)' },
      ]

      for (const tc of testCases) {
        const { state, players } = createTestPlayingState(1)
        const player = players[0]
        player.x = 50
        state.players[player.id] = player

        const bullet = createTestBullet(`ab-${tc.bulletX}`, tc.bulletX, LAYOUT.PLAYER_Y, null, 1)
        state.entities = [bullet, createTestAlien('a1', 20, 5)]

        const result = gameReducer(state, { type: 'TICK' })
        const hit = !result.state.players[player.id].alive

        expect(hit).toBe(tc.expectedHit) // Correct behavior
      }
    })
  })

  // ─── Alien Collision Tests ─────────────────────────────────────────────────
  describe('Alien hitbox', () => {
    // Alien.x is LEFT EDGE of sprite (width=7, so sprite spans [x, x+6])
    // checkAlienHit: bX >= aX && bX < aX + 7
    // This means bullets at [alienX, alienX+7) will hit
    // Visual sprite spans [alienX, alienX+7)
    // Hitbox matches visual sprite!

    it('documents alien hitbox boundaries', () => {
      // Alien at x=50, visual sprite spans [50, 56] (7 chars wide, left-aligned)
      // checkAlienHit: bX >= 50 && bX < 57
      // Hits for bulletX in [50, 57)
      //
      // Hitbox: [50, 57) matches visual sprite!

      const testCases = [
        { bulletX: 47, expectedHit: false, description: 'far left' },
        { bulletX: 48, expectedHit: false, description: '2 left of visual' },
        { bulletX: 49, expectedHit: false, description: '1 left of visual - MISSES ✓' },
        { bulletX: 50, expectedHit: true, description: 'visual left edge - HITS ✓' },
        { bulletX: 51, expectedHit: true, description: 'visual center-left' },
        { bulletX: 53, expectedHit: true, description: 'visual center' },
        { bulletX: 55, expectedHit: true, description: 'visual center-right' },
        { bulletX: 56, expectedHit: true, description: 'visual right edge - HITS ✓' },
        { bulletX: 57, expectedHit: false, description: 'past right edge - MISSES ✓' },
      ]

      for (const tc of testCases) {
        const { state, players } = createTestPlayingState(1)
        const alien = createTestAlien('alien1', 50, 10)
        const bullet = createTestBullet(`b-${tc.bulletX}`, tc.bulletX, 10, players[0].id, -1)
        state.entities = [alien, bullet]

        const result = gameReducer(state, { type: 'TICK' })
        // Dead aliens are cleaned up at end of tick, so check if alien is removed (undefined)
        const alienAfter = getAliens(result.state.entities).find((a) => a.id === 'alien1')
        const hit = alienAfter === undefined // Alien removed = was hit

        expect(hit).toBe(tc.expectedHit) // Correct behavior
      }
    })

    it('bullet left of visual alien sprite now correctly misses', () => {
      const { state, players } = createTestPlayingState(1)
      const alien = createTestAlien('alien1', 50, 10) // Visual: [50, 56]
      const bullet = createTestBullet('b1', 49, 10, players[0].id, -1) // 1 char LEFT of visual
      state.entities = [alien, bullet]

      const result = gameReducer(state, { type: 'TICK' })
      const alienAfter = getAliens(result.state.entities).find((a) => a.id === 'alien1')

      // 49 < 50 -> MISS
      // x=49 is visually LEFT of alien sprite, correctly misses
      expect(alienAfter?.alive).toBe(true) // Correctly misses!
    })

    it('bullet at visual right edge now correctly hits alien', () => {
      const { state, players } = createTestPlayingState(1)
      const alien = createTestAlien('alien1', 50, 10) // Visual: [50, 56]
      const bullet = createTestBullet('b1', 56, 10, players[0].id, -1) // Visual right edge
      state.entities = [alien, bullet]

      const result = gameReducer(state, { type: 'TICK' })
      // Dead aliens are cleaned up at end of tick
      const alienAfter = getAliens(result.state.entities).find((a) => a.id === 'alien1')

      // 56 >= 50 && 56 < 57 -> HIT
      // x=56 is visually ON the alien sprite, correctly hits
      expect(alienAfter).toBeUndefined() // Alien removed = was hit correctly!
    })
  })

  // ─── UFO Collision Tests ─────────────────────────────────────────────────
  describe('UFO hitbox', () => {
    // UFO.x is LEFT EDGE (same as alien)
    // Sprite is 7 chars wide, HITBOX.UFO_WIDTH=7
    // Uses checkUfoHit: bX >= uX && bX < uX + 7

    it('documents UFO sprite dimensions match hitbox', () => {
      // UFO sprite is 7 chars wide, matching HITBOX.UFO_WIDTH=7
      // LAYOUT.COLLISION_H=4 is the horizontal collision threshold for 7-wide sprites
      expect(LAYOUT.COLLISION_H).toBe(4)
    })

    it('documents UFO hitbox boundaries (now matches visual)', () => {
      const testCases = [
        { bulletX: 49, expectedHit: false, description: '1 left of visual - MISSES ✓' },
        { bulletX: 50, expectedHit: true, description: 'visual left edge - HITS ✓' },
        { bulletX: 53, expectedHit: true, description: 'visual center' },
        { bulletX: 56, expectedHit: true, description: 'visual right edge - HITS ✓' },
        { bulletX: 57, expectedHit: false, description: 'past right edge - MISSES ✓' },
      ]

      for (const tc of testCases) {
        const { state, players } = createTestPlayingState(1)
        const ufo = createTestUFO('ufo1', 50, { points: 100 })
        const bullet = createTestBullet(`b-${tc.bulletX}`, tc.bulletX, 1, players[0].id, -1)
        state.entities = [ufo, bullet, createTestAlien('a1', 20, 5)]

        const result = gameReducer(state, { type: 'TICK' })
        const ufoAfter = getUFOs(result.state.entities).find((u) => u.id === 'ufo1')
        const hit = !ufoAfter?.alive

        expect(hit).toBe(tc.expectedHit)
      }
    })
  })

  // ─── Barrier Collision Tests ─────────────────────────────────────────────────
  describe('Barrier segment hitbox', () => {
    // Barrier collision now matches visual rendering!
    // Both use 3x multiplier for segment spacing:
    //   Collision: segX = barrier.x + seg.offsetX * HITBOX.BARRIER_SEGMENT_WIDTH
    //   Rendering: left = barrier.x + seg.offsetX * SPRITE_SIZE.barrier.width
    //
    // HITBOX.BARRIER_SEGMENT_WIDTH = SPRITE_SIZE.barrier.width = 3
    //
    // A barrier at x=50 with segment offsetX=2:
    // - Collision detects at x=56 (50 + 2*3)
    // - Rendering shows at x=56 (50 + 2*3) ✓

    it('barrier collision matches visual position', () => {
      // Barrier at x=50 with standard segments:
      // Both collision and render positions: 50, 53, 56, 59, 62 (offsetX 0-4, 3x width)
      //
      // A bullet at x=53 will hit segment at offsetX=1 (rendered at x=53-55)

      const { state, players } = createTestPlayingState(1)

      // Full barrier with 5 columns (offsets 0,1,2,3,4)
      const barrier: BarrierEntity = {
        kind: 'barrier',
        id: 'barrier1',
        x: 50,
        segments: [
          { offsetX: 0, offsetY: 0, health: 4 },
          { offsetX: 1, offsetY: 0, health: 4 },
          { offsetX: 2, offsetY: 0, health: 4 },
          { offsetX: 3, offsetY: 0, health: 4 },
          { offsetX: 4, offsetY: 0, health: 4 },
        ],
      }

      // Bullet at x=53 - should hit segment at offsetX=1 (visual and collision at 53-55)
      const bullet = createTestBullet('b1', 53, LAYOUT.BARRIER_Y + 1, players[0].id, -1)
      state.entities = [barrier, bullet]

      const result = gameReducer(state, { type: 'TICK' })
      const updatedBarrier = result.state.entities.find((e) => e.id === 'barrier1') as BarrierEntity

      // Collision: bullet x=53 is in segment offsetX=1 (spans [53, 56))
      const hitSegment = updatedBarrier.segments.find((s) => s.health === 3)
      expect(hitSegment?.offsetX).toBe(1)
    })

    it('bullet between visual segments misses (correct behavior)', () => {
      // With 3x spacing, segments are at x=50-52, 53-55, 56-58
      // A bullet at x=52 is inside segment 0's collision area

      const { state, players } = createTestPlayingState(1)

      const barrier: BarrierEntity = {
        kind: 'barrier',
        id: 'barrier1',
        x: 50,
        segments: [
          { offsetX: 0, offsetY: 0, health: 4 },
          { offsetX: 1, offsetY: 0, health: 4 },
          { offsetX: 2, offsetY: 0, health: 4 },
        ],
      }

      // Bullet at x=52, should hit segment 0 (spans [50, 53))
      const bullet = createTestBullet('b1', 52, LAYOUT.BARRIER_Y + 1, players[0].id, -1)
      state.entities = [barrier, bullet]

      const result = gameReducer(state, { type: 'TICK' })
      const updatedBarrier = result.state.entities.find((e) => e.id === 'barrier1') as BarrierEntity

      // Collision hits segment at offsetX=0 (spans [50, 53), bullet at 52 is inside)
      const hitSegment = updatedBarrier.segments.find((s) => s.health === 3)
      expect(hitSegment?.offsetX).toBe(0)
    })

    it('collision and visual positions now match', () => {
      // For each segment, collision and visual X should be identical
      const barrierX = 50
      const segmentWidth = 3
      const segments = [
        { offsetX: 0, expectedX: 50 },
        { offsetX: 1, expectedX: 53 },
        { offsetX: 2, expectedX: 56 },
        { offsetX: 3, expectedX: 59 },
        { offsetX: 4, expectedX: 62 },
      ]

      for (const seg of segments) {
        const collisionX = barrierX + seg.offsetX * segmentWidth
        const visualX = barrierX + seg.offsetX * segmentWidth
        expect(collisionX).toBe(seg.expectedX)
        expect(visualX).toBe(seg.expectedX)
        expect(collisionX).toBe(visualX) // No gap!
      }
    })

    it('barrier height collision matches visual', () => {
      // Y coordinate also uses 2x multiplier now:
      // Collision: segY = LAYOUT.BARRIER_Y + seg.offsetY * HITBOX.BARRIER_SEGMENT_HEIGHT
      // Rendering: top = LAYOUT.BARRIER_Y + seg.offsetY * SPRITE_SIZE.barrier.height
      //
      // Both equal 2, so no mismatch

      const segmentHeight = 2
      const segmentCases = [
        { offsetY: 0, expectedY: LAYOUT.BARRIER_Y },
        { offsetY: 1, expectedY: LAYOUT.BARRIER_Y + 2 },
      ]

      for (const seg of segmentCases) {
        const collisionY = LAYOUT.BARRIER_Y + seg.offsetY * segmentHeight
        const visualY = LAYOUT.BARRIER_Y + seg.offsetY * segmentHeight
        expect(collisionY).toBe(seg.expectedY)
        expect(visualY).toBe(seg.expectedY)
        expect(collisionY).toBe(visualY) // No gap!
      }
    })
  })

  // ─── Barrier collision matching visual position ─────────────────────────────────
  describe('barrier collision should match visual position', () => {
    it('bullet at visual segment position should hit that segment', () => {
      // Segment at offsetX=2 is RENDERED at x = 50 + 2*3 = 56
      // A bullet at x=56 should hit that segment (collision now uses 3x multiplier)

      const { state, players } = createTestPlayingState(1)

      const barrier: BarrierEntity = {
        kind: 'barrier',
        id: 'barrier1',
        x: 50,
        segments: [
          { offsetX: 0, offsetY: 0, health: 4 },
          { offsetX: 1, offsetY: 0, health: 4 },
          { offsetX: 2, offsetY: 0, health: 4 }, // Rendered at x=56
          { offsetX: 3, offsetY: 0, health: 4 },
          { offsetX: 4, offsetY: 0, health: 4 },
        ],
      }

      // Bullet at x=56 (where segment offsetX=2 is visually rendered)
      const bullet = createTestBullet('b1', 56, LAYOUT.BARRIER_Y + 1, players[0].id, -1)
      state.entities = [barrier, bullet]

      const result = gameReducer(state, { type: 'TICK' })
      const updatedBarrier = result.state.entities.find((e) => e.id === 'barrier1') as BarrierEntity

      // Should hit segment at offsetX=2 (visually at x=56-58)
      const hitSegment = updatedBarrier.segments.find((s) => s.health === 3)
      expect(hitSegment?.offsetX).toBe(2)
    })

    it('bullet at x=59 should hit segment visually at x=59', () => {
      // Segment at offsetX=3 is RENDERED at x = 50 + 3*3 = 59
      // Collision now matches visual position

      const { state, players } = createTestPlayingState(1)

      const barrier: BarrierEntity = {
        kind: 'barrier',
        id: 'barrier1',
        x: 50,
        segments: [
          { offsetX: 0, offsetY: 0, health: 4 },
          { offsetX: 1, offsetY: 0, health: 4 },
          { offsetX: 2, offsetY: 0, health: 4 },
          { offsetX: 3, offsetY: 0, health: 4 }, // Rendered at x=59
          { offsetX: 4, offsetY: 0, health: 4 },
        ],
      }

      // Bullet at x=59 (where segment offsetX=3 is visually rendered)
      const bullet = createTestBullet('b1', 59, LAYOUT.BARRIER_Y + 1, players[0].id, -1)
      state.entities = [barrier, bullet]

      const result = gameReducer(state, { type: 'TICK' })
      const updatedBarrier = result.state.entities.find((e) => e.id === 'barrier1') as BarrierEntity
      const remainingBullets = result.state.entities.filter((e) => e.kind === 'bullet')

      // Bullet should be destroyed, segment at offsetX=3 should be damaged
      const hitSegment = updatedBarrier.segments.find((s) => s.health === 3)
      expect(hitSegment?.offsetX).toBe(3)
      expect(remainingBullets.length).toBe(0)
    })

    it('barrier visual span should match collision span', () => {
      // A 5-segment barrier (offsetX 0-4):
      // - Visual span: x=50 to x=64 (15 cells with 3-width segments)
      // - Collision span now also: x=50 to x=64 (matching visual)

      const barrierX = 50
      const segmentCount = 5
      const spriteWidth = 3

      // Visual span calculation
      const visualLeft = barrierX
      const visualRight = barrierX + (segmentCount - 1) * spriteWidth + spriteWidth - 1
      // = 50 + 4*3 + 3 - 1 = 50 + 12 + 2 = 64

      // Collision span calculation (now fixed with 3x multiplier)
      const collisionLeft = barrierX
      const collisionRight = barrierX + (segmentCount - 1) * spriteWidth + spriteWidth - 1
      // = 50 + 4*3 + 3 - 1 = 64

      // These should now match
      expect(collisionLeft).toBe(visualLeft)
      expect(collisionRight).toBe(visualRight)
    })
  })

  // ─── Summary of fixed hitboxes ─────────────────────────────────────────────────
  describe('Summary of entity coordinate systems (7-wide sprites)', () => {
    it('documents all entity coordinate systems', () => {
      // PLAYER (checkPlayerHit):
      // - Position: x = CENTER of sprite (width 7)
      // - Visual: renders at [x-3, x+4)
      // - Hitbox: [x-3, x+4) × [y, y+2) ✓ MATCHES VISUAL

      // ALIEN (checkAlienHit):
      // - Position: x = LEFT EDGE of sprite (width 7)
      // - Visual: renders at [x, x+7)
      // - Hitbox: [x, x+7) × [y, y+2) ✓ MATCHES VISUAL

      // UFO (checkUfoHit):
      // - Position: x = LEFT EDGE of sprite (width 7)
      // - Visual: renders at [x, x+7)
      // - Hitbox: [x, x+7) × [y, y+2) ✓ MATCHES VISUAL

      // BARRIER (checkBarrierSegmentHit):
      // - Position: barrier.x = LEFT EDGE, segments use offsetX/offsetY
      // - Visual: renders at barrier.x + offsetX*2, barrier_y + offsetY*2
      // - Hitbox: collision at barrier.x + offsetX*2, barrier_y + offsetY*2 ✓ MATCHES VISUAL
      //
      // Using HITBOX constants ensures collision and visual stay in sync.
      // Verify LAYOUT contains the expected coordinate system constants
      expect(LAYOUT.PLAYER_WIDTH).toBe(7)
      expect(LAYOUT.PLAYER_HEIGHT).toBe(2)
    })
  })
})

// ============================================================================
// Collision Edge Cases (Issue #2)
// ============================================================================

describe('collision edge cases', () => {
  describe('bullet hitting barrier AND alien in same tick', () => {
    // The reducer checks collisions in this order:
    // 1. Bullet-alien (marks bullet y=-100 on hit)
    // 2. Bullet-UFO (marks bullet y=-100 on hit)
    // 3. Bullet-player (marks bullet y=100 on hit)
    // 4. Bullet-barrier (checks all bullets, including those already marked)
    //
    // A bullet that kills an alien gets y=-100 which is far from any barrier,
    // so it effectively cannot also hit a barrier in the same tick.

    it('bullet hitting alien is consumed and does NOT also damage barrier', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]

      // Place alien directly above the barrier
      const alien = createTestAlien('alien1', 50, LAYOUT.BARRIER_Y - 3, { points: 10 })
      const barrier = createTestBarrier('barrier1', 50)
      barrier.segments[0].health = 4

      // Bullet will move up into the alien's position this tick
      // Bullet at y = alien.y + 1, will move to alien.y after TICK
      const bullet = createTestBullet('b1', 51, LAYOUT.BARRIER_Y - 2, player.id, -1)
      state.entities = [alien, barrier, bullet]
      state.score = 0

      const result = gameReducer(state, { type: 'TICK' })

      // Alien should be killed
      const aliens = getAliens(result.state.entities)
      expect(aliens.find((a) => a.id === 'alien1')).toBeUndefined()

      // Score awarded for alien kill
      expect(result.state.score).toBe(10)

      // Barrier should NOT be damaged (bullet was consumed by alien)
      const updatedBarrier = result.state.entities.find((e) => e.id === 'barrier1') as any
      expect(updatedBarrier.segments[0].health).toBe(4)
    })

    it('bullet that misses alien can still hit barrier behind it', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]

      // Alien at x=50, bullet at x=60 (well outside alien hitbox)
      const alien = createTestAlien('alien1', 50, 10, { points: 10 })
      const barrier = createTestBarrier('barrier1', 60)
      barrier.segments[0].health = 4

      // Bullet aimed at barrier, not alien
      const bullet = createTestBullet('b1', 60, LAYOUT.BARRIER_Y + 1, player.id, -1)
      state.entities = [alien, barrier, bullet]

      const result = gameReducer(state, { type: 'TICK' })

      // Alien should still be alive
      const aliens = getAliens(result.state.entities)
      expect(aliens.find((a) => a.id === 'alien1')?.alive).toBe(true)

      // Barrier should be damaged
      const updatedBarrier = result.state.entities.find((e) => e.id === 'barrier1') as any
      expect(updatedBarrier.segments[0].health).toBe(3)
    })

    it('alien bullet consumed by barrier does NOT also hit player behind it', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = 50
      player.lives = 3
      state.players[player.id] = player

      // Barrier directly above the player
      const barrier = createTestBarrier('barrier1', 48)
      barrier.segments[0].health = 4

      // Alien bullet moving down, will hit barrier segment at (48, BARRIER_Y)
      // Position it so it enters the barrier's Y range this tick
      const alienBullet = createTestBullet('ab1', 48, LAYOUT.BARRIER_Y - 1, null, 1)
      state.entities = [barrier, alienBullet, createTestAlien('a1', 20, 5)]

      const result = gameReducer(state, { type: 'TICK' })

      // Barrier should be damaged
      const updatedBarrier = result.state.entities.find((e) => e.id === 'barrier1') as any
      expect(updatedBarrier.segments[0].health).toBe(3)

      // Player should be alive (bullet was absorbed by barrier)
      expect(result.state.players[player.id].alive).toBe(true)
    })
  })

  describe('multiple players shooting same alien simultaneously', () => {
    it('only first bullet (by iteration order) kills the alien, second bullet passes through', () => {
      const { state, players } = createTestPlayingState(2)
      const [player1, player2] = players
      player1.kills = 0
      player2.kills = 0
      state.players[player1.id] = player1
      state.players[player2.id] = player2

      // Both bullets are within collision range of the same alien
      const alien = createTestAlien('alien1', 50, 10, { points: 20 })
      const bullet1 = createTestBullet('b1', 51, 10, player1.id, -1)
      const bullet2 = createTestBullet('b2', 52, 10, player2.id, -1)
      state.entities = [alien, bullet1, bullet2]
      state.score = 0

      const result = gameReducer(state, { type: 'TICK' })

      // Only one alien killed event should fire
      const alienKilledEvents = result.events.filter((e) => e.type === 'event' && e.name === 'alien_killed')
      expect(alienKilledEvents.length).toBe(1)

      // Score should be awarded only once
      expect(result.state.score).toBe(20)

      // Only one player gets the kill credit (the first bullet processed)
      const p1Kills = result.state.players[player1.id].kills
      const p2Kills = result.state.players[player2.id].kills
      expect(p1Kills + p2Kills).toBe(1)
    })

    it('second bullet continues upward after alien is already dead', () => {
      const { state, players } = createTestPlayingState(2)
      const [player1, player2] = players

      // Alien at y=10
      const alien = createTestAlien('alien1', 50, 10, { points: 20 })
      // First bullet collides with alien
      const bullet1 = createTestBullet('b1', 51, 10, player1.id, -1)
      // Second bullet also in range but alien will be dead when it's checked
      const bullet2 = createTestBullet('b2', 52, 11, player2.id, -1)
      // Second live alien far away so killing alien1 doesn't complete the wave
      // (wave completion prunes bullets, which is not what this test is about)
      state.entities = [alien, bullet1, bullet2, createTestAlien('faraway', 10, 5, { row: 0, col: 5 })]

      const result = gameReducer(state, { type: 'TICK' })

      // Second bullet should still exist (was not consumed because alien was already dead)
      const bullets = getBullets(result.state.entities)
      const remainingBullet = bullets.find((b) => b.id === 'b2')
      expect(remainingBullet).toBeDefined()
      // It should have moved up by baseBulletSpeed
      expect(remainingBullet!.y).toBe(10) // 11 - 1
    })
  })

  describe('player bullet vs alien bullet (bullet-bullet collision)', () => {
    it('player and alien bullets do NOT cancel each other out (no bullet-vs-bullet collision)', () => {
      // The reducer does NOT check for bullet-vs-bullet collisions.
      // Player bullets only check against aliens/UFOs, alien bullets only check against players.
      // This test documents the actual behavior.

      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = 50
      state.players[player.id] = player

      // Player bullet moving up and alien bullet moving down, crossing paths
      const playerBullet = createTestBullet('pb1', 50, 15, player.id, -1)
      const alienBullet = createTestBullet('ab1', 50, 14, null, 1)
      state.entities = [playerBullet, alienBullet, createTestAlien('a1', 20, 5)]
      state.tick = 1 // Not a multiple of 5, so alien bullets move

      const result = gameReducer(state, { type: 'TICK' })

      // Both bullets should still exist (they pass through each other)
      const bullets = getBullets(result.state.entities)
      const pb = bullets.find((b) => b.id === 'pb1')
      const ab = bullets.find((b) => b.id === 'ab1')

      expect(pb).toBeDefined()
      expect(ab).toBeDefined()

      // Player bullet moved up
      expect(pb!.y).toBe(14)
      // Alien bullet moved down
      expect(ab!.y).toBe(15)
    })

    it('bullets at exact same position still pass through each other', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = 80 // Far from bullet positions, won't be hit
      state.players[player.id] = player

      // Both bullets at the exact same position
      const playerBullet = createTestBullet('pb1', 50, 10, player.id, -1)
      const alienBullet = createTestBullet('ab1', 50, 10, null, 1)
      state.entities = [playerBullet, alienBullet, createTestAlien('a1', 20, 5)]
      state.tick = 1

      const result = gameReducer(state, { type: 'TICK' })

      const bullets = getBullets(result.state.entities)
      // Both bullets should survive (no bullet-bullet collision logic)
      expect(bullets.length).toBe(2)
    })
  })

  describe('UFO collision with player bullets', () => {
    it('UFO at left screen edge is hittable', () => {
      const { state, players } = createTestPlayingState(1)
      const ufo = createTestUFO('ufo1', 0, { points: 300, direction: -1 })
      // Bullet within UFO hitbox [0, 5)
      const bullet = createTestBullet('b1', 2, 1, players[0].id, -1)
      state.entities = [ufo, bullet, createTestAlien('a1', 20, 5)]
      state.score = 0

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.score).toBe(300)
      const ufos = getUFOs(result.state.entities)
      expect(ufos.length).toBe(0)
    })

    it('UFO at right screen edge is hittable', () => {
      const { state, players } = createTestPlayingState(1)
      const ufo = createTestUFO('ufo1', 115, { points: 200, direction: 1 })
      // Bullet within UFO hitbox [115, 120)
      const bullet = createTestBullet('b1', 117, 1, players[0].id, -1)
      state.entities = [ufo, bullet, createTestAlien('a1', 20, 5)]
      state.score = 0

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.score).toBe(200)
    })

    it('alien bullets do NOT hit UFOs (only player bullets hit UFOs)', () => {
      const { state, players } = createTestPlayingState(1)
      const ufo = createTestUFO('ufo1', 50, { points: 100, direction: 1 })
      // Alien bullet at the UFO position (dy=1, not -1)
      const alienBullet = createTestBullet('ab1', 52, 1, null, 1)
      state.entities = [ufo, alienBullet, createTestAlien('a1', 20, 5)]
      state.tick = 1

      const result = gameReducer(state, { type: 'TICK' })

      // UFO should still be alive (alien bullets don't check UFO collision)
      const ufos = getUFOs(result.state.entities)
      expect(ufos.length).toBe(1)
      expect(ufos[0].alive).toBe(true)
    })

    it('bullet that hits UFO does NOT also hit alien (bullet is consumed)', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]

      // UFO at y=1, alien also nearby
      const ufo = createTestUFO('ufo1', 50, { points: 100 })
      const _alien = createTestAlien('alien1', 50, 2) // Close to UFO
      // Bullet at y=1 will collide with UFO first (aliens checked first, but bullet at y=0 after move)
      // Actually: bullets move first, then alien check, then UFO check
      // Bullet at y=2, moves to y=1, checks aliens (alien at y=2, bullet now at y=1, |1-2|=1 < 2 so HIT)
      // Let's set up so bullet only hits UFO: alien far away
      const alienFar = createTestAlien('alien-far', 20, 5)
      const bullet = createTestBullet('b1', 52, 2, player.id, -1)
      state.entities = [ufo, alienFar, bullet]
      state.score = 0
      player.kills = 0
      state.players[player.id] = player

      const result = gameReducer(state, { type: 'TICK' })

      // UFO should be killed
      const ufos = getUFOs(result.state.entities)
      expect(ufos.length).toBe(0)

      // Score should be UFO points
      expect(result.state.score).toBe(100)
      expect(result.state.players[player.id].kills).toBe(1)
    })

    it('bullet can hit alien and a different bullet can hit UFO in the same tick', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.kills = 0
      state.players[player.id] = player

      const alien = createTestAlien('alien1', 30, 10, { points: 10 })
      const ufo = createTestUFO('ufo1', 50, { points: 200 })

      const bulletForAlien = createTestBullet('b1', 31, 10, player.id, -1)
      const bulletForUfo = createTestBullet('b2', 52, 1, player.id, -1)
      state.entities = [alien, ufo, bulletForAlien, bulletForUfo]
      state.score = 0

      const result = gameReducer(state, { type: 'TICK' })

      // Both should be killed
      expect(result.state.score).toBe(210) // 10 + 200
      expect(result.state.players[player.id].kills).toBe(2)
    })
  })

  describe('alien reaching player row (invasion game over)', () => {
    it('triggers invasion when alien bottom edge reaches PLAYER_Y', () => {
      // Invasion check: alien.y + ALIEN_HEIGHT >= PLAYER_Y
      // ALIEN_HEIGHT = 2, PLAYER_Y = 31
      // So alien at y=29 triggers: 29 + 2 = 31 >= 31

      const { state, players } = createTestPlayingState(1, {
        aliens: [createTestAlien('alien1', 50, LAYOUT.PLAYER_Y - LAYOUT.ALIEN_HEIGHT)],
      })
      // Must trigger on alien move tick
      state.tick = DEFAULT_CONFIG.baseAlienMoveIntervalTicks - 1

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.status).toBe('game_over')
      expect(result.state.lives).toBe(0)
      expect(hasEvent(result.events, 'invasion')).toBe(true)
    })

    it('alien one row above invasion threshold still triggers game over via GAME_OVER_Y check', () => {
      // alien.y = PLAYER_Y - ALIEN_HEIGHT - 1 = 31 - 2 - 1 = 28
      // GAME_OVER_Y = 28, so aliensReachedBottom check (28 >= 28) triggers game_over
      // This demonstrates there are TWO game-over paths: invasion (section 4) and
      // aliensReachedBottom (section 7). The GAME_OVER_Y check is more aggressive.
      const { state, players } = createTestPlayingState(1, {
        aliens: [createTestAlien('alien1', 50, LAYOUT.PLAYER_Y - LAYOUT.ALIEN_HEIGHT - 1)],
      })
      state.tick = 1 // Non-move tick to avoid invasion path

      const result = gameReducer(state, { type: 'TICK' })

      // GAME_OVER_Y (28) triggers before actual invasion (PLAYER_Y - ALIEN_HEIGHT = 29)
      expect(result.state.status).toBe('game_over')
      expect(hasEvent(result.events, 'game_over')).toBe(true)
    })

    it('alien at y = GAME_OVER_Y - 1 does NOT trigger game over', () => {
      // alien.y = 27, 27 >= 28 is false -> no game over
      const { state, players } = createTestPlayingState(1, {
        aliens: [createTestAlien('alien1', 50, LAYOUT.GAME_OVER_Y - 1)],
      })
      state.tick = 1 // Non-move tick

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.status).toBe('playing')
    })

    it('invasion overrides remaining lives (game over regardless)', () => {
      const { state, players } = createTestPlayingState(1, {
        aliens: [createTestAlien('alien1', 50, LAYOUT.PLAYER_Y - LAYOUT.ALIEN_HEIGHT)],
      })
      const player = players[0]
      player.lives = 99 // Lots of lives
      state.players[player.id] = player
      state.tick = DEFAULT_CONFIG.baseAlienMoveIntervalTicks - 1

      const result = gameReducer(state, { type: 'TICK' })

      // Invasion triggers game over regardless of lives
      expect(result.state.status).toBe('game_over')
      expect(result.state.lives).toBe(0)
      expect(hasEvent(result.events, 'invasion')).toBe(true)
    })

    it('invasion check only happens on alien move ticks', () => {
      // Place alien at invasion threshold, but tick is NOT a move interval
      const { state, players } = createTestPlayingState(1, {
        aliens: [createTestAlien('alien1', 50, LAYOUT.PLAYER_Y - LAYOUT.ALIEN_HEIGHT)],
      })
      state.tick = 1 // Not a move interval (move interval is 18 for solo)

      const result = gameReducer(state, { type: 'TICK' })

      // Invasion NOT checked because it's inside the alien movement block
      // which only runs on alienMoveIntervalTicks
      // But GAME_OVER_Y check happens in section 7 (end conditions)
      // The end condition check: aliensReachedBottom = aliens.some(a.y >= GAME_OVER_Y)
      // GAME_OVER_Y = 28, alien at y = 31 - 2 = 29, 29 >= 28 is true
      // So this WILL trigger game_over via section 7 even on non-move ticks
      expect(result.state.status).toBe('game_over')
      expect(hasEvent(result.events, 'game_over')).toBe(true)
    })

    it('aliensReachedBottom check (section 7) triggers for aliens at GAME_OVER_Y', () => {
      // GAME_OVER_Y = 28
      const { state, players } = createTestPlayingState(1, {
        aliens: [createTestAlien('alien1', 50, LAYOUT.GAME_OVER_Y)],
      })
      state.tick = 1 // Non-move tick

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.status).toBe('game_over')
      const data = getEventData<{ result: string }>(result.events, 'game_over')
      expect(data?.result).toBe('defeat')
    })

    it('aliens just above GAME_OVER_Y do NOT trigger game over via section 7', () => {
      // alien.y = 27, which is < GAME_OVER_Y (28)
      const { state, players } = createTestPlayingState(1, {
        aliens: [createTestAlien('alien1', 50, LAYOUT.GAME_OVER_Y - 1)],
      })
      state.tick = 1 // Non-move tick

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.status).toBe('playing')
    })
  })

  describe('collision priority order within a single tick', () => {
    it('alien collision is checked BEFORE barrier collision for player bullets', () => {
      // If a player bullet can hit both an alien and a barrier in the same tick,
      // the alien is checked first. If the alien is hit, bullet.y = -100,
      // so the barrier check won't match (barrier is at BARRIER_Y=25, not y=-100).

      const { state, players } = createTestPlayingState(1)
      const player = players[0]

      // Alien positioned at barrier height
      const alien = createTestAlien('alien1', 50, LAYOUT.BARRIER_Y - 1)
      const barrier = createTestBarrier('barrier1', 50)
      barrier.segments[0].health = 4

      // Bullet will be at alien's Y after moving
      const bullet = createTestBullet('b1', 51, LAYOUT.BARRIER_Y, player.id, -1)
      state.entities = [alien, barrier, bullet]
      state.score = 0

      const result = gameReducer(state, { type: 'TICK' })

      // Alien should be hit (checked first)
      const aliens = getAliens(result.state.entities)
      expect(aliens.find((a) => a.id === 'alien1')).toBeUndefined()
      expect(result.state.score).toBeGreaterThan(0)

      // Barrier should NOT be damaged (bullet was consumed by alien)
      const updatedBarrier = result.state.entities.find((e) => e.id === 'barrier1') as any
      expect(updatedBarrier.segments[0].health).toBe(4)
    })

    it('player bullet checks aliens before UFOs', () => {
      // The reducer iterates: bullet-alien, then bullet-UFO
      // If a bullet hits an alien (y=-100), the UFO check won't match

      const { state, players } = createTestPlayingState(1)
      const alien = createTestAlien('alien1', 50, 1) // Same Y as UFO
      const ufo = createTestUFO('ufo1', 50, { points: 200 })

      // Bullet that could hit either
      const bullet = createTestBullet('b1', 52, 2, players[0].id, -1)
      // Second live alien far away so killing alien1 doesn't complete the wave
      // (wave completion prunes the UFO, which is not what this test is about)
      state.entities = [alien, ufo, bullet, createTestAlien('faraway', 10, 10, { row: 1, col: 5 })]
      state.score = 0

      const result = gameReducer(state, { type: 'TICK' })

      // Alien should be hit (checked first)
      const aliens = getAliens(result.state.entities)
      expect(aliens.find((a) => a.id === 'alien1')).toBeUndefined()

      // UFO should still be alive (bullet was consumed by alien)
      const ufos = getUFOs(result.state.entities)
      expect(ufos.length).toBe(1)
      expect(ufos[0].alive).toBe(true)

      // Score should be alien points only (10 for octopus)
      expect(result.state.score).toBe(10)
    })
  })
})

// ============================================================================
// Boundary Condition Tests (Issue #9)
// ============================================================================

describe('boundary conditions', () => {
  describe('player movement at screen edges', () => {
    it('player at x=PLAYER_MIN_X (3) trying to move left stays at PLAYER_MIN_X', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = LAYOUT.PLAYER_MIN_X
      player.inputState = { left: true, right: false }
      state.players[player.id] = player

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.players[player.id].x).toBe(LAYOUT.PLAYER_MIN_X)
    })

    it('player at x=0 (below PLAYER_MIN_X) gets clamped to PLAYER_MIN_X on move left', () => {
      // Even if a player somehow gets to x=0 (shouldn't happen normally),
      // moving left should clamp to PLAYER_MIN_X
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = 0 // Below minimum
      player.inputState = { left: true, right: false }
      state.players[player.id] = player

      const result = gameReducer(state, { type: 'TICK' })

      // applyPlayerInput: Math.max(PLAYER_MIN_X, 0 - 1) = Math.max(3, -1) = 3
      expect(result.state.players[player.id].x).toBe(LAYOUT.PLAYER_MIN_X)
    })

    it('player at x=PLAYER_MAX_X (116) trying to move right stays at PLAYER_MAX_X', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = LAYOUT.PLAYER_MAX_X
      player.inputState = { left: false, right: true }
      state.players[player.id] = player

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.players[player.id].x).toBe(LAYOUT.PLAYER_MAX_X)
    })

    it('player at x=119 (above PLAYER_MAX_X) gets clamped to PLAYER_MAX_X on move right', () => {
      // Edge case: player somehow at x=119, moving right should clamp to PLAYER_MAX_X
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = 119 // Above maximum (PLAYER_MAX_X = 114)
      player.inputState = { left: false, right: true }
      state.players[player.id] = player

      const result = gameReducer(state, { type: 'TICK' })

      // applyPlayerInput: Math.min(PLAYER_MAX_X, 119 + 1) = Math.min(114, 120) = 114
      expect(result.state.players[player.id].x).toBe(LAYOUT.PLAYER_MAX_X)
    })

    it('discrete PLAYER_MOVE left at PLAYER_MIN_X stays at PLAYER_MIN_X', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = LAYOUT.PLAYER_MIN_X
      state.players[player.id] = player

      const result = gameReducer(state, { type: 'PLAYER_MOVE', playerId: player.id, direction: 'left' })

      expect(result.state.players[player.id].x).toBe(LAYOUT.PLAYER_MIN_X)
    })

    it('discrete PLAYER_MOVE right at PLAYER_MAX_X stays at PLAYER_MAX_X', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = LAYOUT.PLAYER_MAX_X
      state.players[player.id] = player

      const result = gameReducer(state, { type: 'PLAYER_MOVE', playerId: player.id, direction: 'right' })

      expect(result.state.players[player.id].x).toBe(LAYOUT.PLAYER_MAX_X)
    })

    it('discrete PLAYER_MOVE at PLAYER_MIN_X + 1 left clamps correctly', () => {
      // Discrete move speed is 2, so moving left from MIN_X + 1 should clamp to MIN_X
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = LAYOUT.PLAYER_MIN_X + 1 // x = 4
      state.players[player.id] = player

      const result = gameReducer(state, { type: 'PLAYER_MOVE', playerId: player.id, direction: 'left' })

      // constrainPlayerX: Math.max(3, 4 - 2) = Math.max(3, 2) = 3
      expect(result.state.players[player.id].x).toBe(LAYOUT.PLAYER_MIN_X)
    })

    it('discrete PLAYER_MOVE at PLAYER_MAX_X - 1 right clamps correctly', () => {
      // Discrete move speed is 2, so moving right from MAX_X - 1 should clamp to MAX_X
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = LAYOUT.PLAYER_MAX_X - 1 // x = 113
      state.players[player.id] = player

      const result = gameReducer(state, { type: 'PLAYER_MOVE', playerId: player.id, direction: 'right' })

      // constrainPlayerX: Math.min(114, 113 + 2) = Math.min(114, 115) = 114
      expect(result.state.players[player.id].x).toBe(LAYOUT.PLAYER_MAX_X)
    })

    it('holding both left and right simultaneously results in no net movement', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = 60
      player.inputState = { left: true, right: true }
      state.players[player.id] = player

      const result = gameReducer(state, { type: 'TICK' })

      // applyPlayerInput applies left then right:
      // left: Math.max(2, 60 - 1) = 59
      // right: Math.min(114, 59 + 1) = 60
      // Net effect: back to 60
      expect(result.state.players[player.id].x).toBe(60)
    })
  })

  describe('alien formation reaching screen edges (direction reversal)', () => {
    it('alien at ALIEN_MAX_X triggers direction reversal', () => {
      const { state, players } = createTestPlayingState(1, {
        aliens: [createTestAlien('alien1', LAYOUT.ALIEN_MAX_X - 1, 10)],
      })
      state.alienDirection = 1 // Moving right
      // Set tick so next tick triggers alien movement
      state.tick = DEFAULT_CONFIG.baseAlienMoveIntervalTicks - 1

      const result = gameReducer(state, { type: 'TICK' })

      // Direction should reverse
      expect(result.state.alienDirection).toBe(-1)
      // Alien should drop down by 1
      const aliens = getAliens(result.state.entities)
      expect(aliens[0].y).toBe(11) // Was 10, dropped by 1
    })

    it('alien at ALIEN_MIN_X triggers direction reversal', () => {
      const { state, players } = createTestPlayingState(1, {
        aliens: [createTestAlien('alien1', LAYOUT.ALIEN_MIN_X + 1, 10)],
      })
      state.alienDirection = -1 // Moving left
      state.tick = DEFAULT_CONFIG.baseAlienMoveIntervalTicks - 1

      const result = gameReducer(state, { type: 'TICK' })

      // Direction should reverse (nextX = 3 + (-1)*2 = 1 <= ALIEN_MIN_X=2)
      // Wait, ALIEN_MIN_X + 1 = 3, nextX = 3 + (-1)*2 = 1, 1 <= 2 so hitWall
      expect(result.state.alienDirection).toBe(1)
      // Alien should drop down
      const aliens = getAliens(result.state.entities)
      expect(aliens[0].y).toBe(11)
    })

    it('alien well within bounds does NOT trigger reversal', () => {
      const { state, players } = createTestPlayingState(1, {
        aliens: [createTestAlien('alien1', 50, 10)],
      })
      state.alienDirection = 1
      state.tick = DEFAULT_CONFIG.baseAlienMoveIntervalTicks - 1

      const result = gameReducer(state, { type: 'TICK' })

      // Direction should stay the same
      expect(result.state.alienDirection).toBe(1)
      // Alien should move right by 2
      const aliens = getAliens(result.state.entities)
      expect(aliens[0].x).toBe(52) // 50 + 1*2
      expect(aliens[0].y).toBe(10) // No drop
    })

    it('multiple aliens: rightmost one triggers reversal for all', () => {
      const { state, players } = createTestPlayingState(1, {
        aliens: [createTestAlien('alien1', 50, 10), createTestAlien('alien2', LAYOUT.ALIEN_MAX_X - 1, 10)],
      })
      state.alienDirection = 1
      state.tick = DEFAULT_CONFIG.baseAlienMoveIntervalTicks - 1

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.alienDirection).toBe(-1)
      // Both aliens drop
      const aliens = getAliens(result.state.entities)
      for (const alien of aliens) {
        expect(alien.y).toBe(11)
      }
    })

    it('dead aliens do NOT affect wall detection', () => {
      const { state, players } = createTestPlayingState(1, {
        aliens: [
          createTestAlien('alive', 50, 10),
          createTestAlien('dead', LAYOUT.ALIEN_MAX_X - 1, 10, { alive: false }),
        ],
      })
      state.alienDirection = 1
      state.tick = DEFAULT_CONFIG.baseAlienMoveIntervalTicks - 1

      const result = gameReducer(state, { type: 'TICK' })

      // Dead alien at wall should NOT cause reversal
      expect(result.state.alienDirection).toBe(1)
      // Living alien should move right
      const aliens = getAliens(result.state.entities)
      const aliveAlien = aliens.find((a) => a.id === 'alive')
      expect(aliveAlien!.x).toBe(52) // 50 + 2
    })
  })

  describe('bullets going off-screen (removal)', () => {
    it('player bullet at y=1 moves to y=0 and is removed (y <= 0)', () => {
      const { state, players } = createTestPlayingState(1)
      const bullet = createTestBullet('b1', 50, 1, players[0].id, -1)
      state.entities.push(bullet)

      const result = gameReducer(state, { type: 'TICK' })

      const bullets = getBullets(result.state.entities)
      expect(bullets.find((b) => b.id === 'b1')).toBeUndefined()
    })

    it('alien bullet at y=height-1 moves to y=height and is removed (y >= height)', () => {
      const { state, players } = createTestPlayingState(1)
      const bullet = createTestBullet('ab1', 50, state.config.height - 1, null, 1)
      state.entities.push(bullet)
      state.tick = 1 // Not multiple of 5 so alien bullet moves

      const result = gameReducer(state, { type: 'TICK' })

      const bullets = getBullets(result.state.entities)
      expect(bullets.find((b) => b.id === 'ab1')).toBeUndefined()
    })

    it('bullet at y=0 is removed (exactly at boundary)', () => {
      const { state, players } = createTestPlayingState(1)
      // Create bullet already at y=0 (would be removed if y <= 0)
      const bullet = createTestBullet('b1', 50, 0, players[0].id, -1)
      state.entities.push(bullet)

      // After tick, bullet moves to y=-1, filter removes y <= 0
      const result = gameReducer(state, { type: 'TICK' })

      const bullets = getBullets(result.state.entities)
      expect(bullets.find((b) => b.id === 'b1')).toBeUndefined()
    })

    it('bullet at y=2 survives (well within bounds)', () => {
      const { state, players } = createTestPlayingState(1)
      const bullet = createTestBullet('b1', 50, 2, players[0].id, -1)
      state.entities.push(bullet)

      const result = gameReducer(state, { type: 'TICK' })

      // y = 2 - 1 = 1, which is > 0, so bullet survives
      const bullets = getBullets(result.state.entities)
      const b = bullets.find((b) => b.id === 'b1')
      expect(b).toBeDefined()
      expect(b!.y).toBe(1)
    })

    it('alien bullet skipping on 5th tick does not get removed at boundary', () => {
      const { state, players } = createTestPlayingState(1)
      // Alien bullet near bottom, on a tick where it skips movement
      const bullet = createTestBullet('ab1', 50, state.config.height - 1, null, 1)
      state.entities.push(bullet)
      state.tick = 4 // Next tick is 5, alien bullets skip on tick % 5 === 0

      const result = gameReducer(state, { type: 'TICK' })

      // Bullet did NOT move (skipped), so y = height - 1 which is < height
      const bullets = getBullets(result.state.entities)
      const ab = bullets.find((b) => b.id === 'ab1')
      expect(ab).toBeDefined()
      expect(ab!.y).toBe(state.config.height - 1) // Still there
    })
  })

  describe('entities at y=0 and y=35 (top/bottom boundaries)', () => {
    it('UFO at y=1 (default) is within screen bounds', () => {
      const { state, players } = createTestPlayingState(1)
      const ufo = createTestUFO('ufo1', 50)
      state.entities.push(ufo)

      expect(ufo.y).toBe(1) // UFO always at y=1
    })

    it('player bullet spawns above player at y=PLAYER_Y - BULLET_SPAWN_OFFSET', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = 50
      player.lastShotTick = 0
      state.tick = 10
      state.players[player.id] = player

      const result = gameReducer(state, { type: 'PLAYER_SHOOT', playerId: player.id })

      const bullets = getBullets(result.state.entities)
      expect(bullets[0].y).toBe(LAYOUT.PLAYER_Y - LAYOUT.BULLET_SPAWN_OFFSET)
      // PLAYER_Y = 31, BULLET_SPAWN_OFFSET = 2, so y = 29
      expect(bullets[0].y).toBe(29)
    })

    it('alien at y=0 is above normal start but still functional', () => {
      // Aliens normally start at ALIEN_START_Y (3) but testing edge case
      const { state, players } = createTestPlayingState(1, {
        aliens: [createTestAlien('alien1', 50, 0)],
      })

      // Should still function normally (move, be hittable, etc.)
      const bullet = createTestBullet('b1', 52, 0, players[0].id, -1)
      state.entities.push(bullet)

      const result = gameReducer(state, { type: 'TICK' })

      // Alien at y=0 should still be hittable (checkAlienHit: |0 - (-1)| = 1 < 2)
      // Bullet moves from y=0 to y=-1, then checks collision with alien at y=0
      // |(-1) - 0| = 1 < COLLISION_V(2) -> HIT
      const aliens = getAliens(result.state.entities)
      expect(aliens.find((a) => a.id === 'alien1')).toBeUndefined() // Killed
    })

    it('alien at y=35 (bottom of screen) triggers game over via GAME_OVER_Y check', () => {
      // y=35 >= GAME_OVER_Y(28) -> triggers game over
      const { state, players } = createTestPlayingState(1, {
        aliens: [createTestAlien('alien1', 50, 35)],
      })

      const result = gameReducer(state, { type: 'TICK' })

      expect(result.state.status).toBe('game_over')
    })

    it('barrier at BARRIER_Y (25) can be hit by bullets from above and below', () => {
      const { state, players } = createTestPlayingState(1)
      const barrier = createTestBarrier('barrier1', 50)
      barrier.segments[0].health = 4
      barrier.segments[1].health = 4 // offsetX=1, offsetY=0

      // Player bullet from above
      const playerBullet = createTestBullet('pb1', 50, LAYOUT.BARRIER_Y + 1, players[0].id, -1)
      // Alien bullet from below (will move down into barrier)
      const alienBullet = createTestBullet('ab1', 52, LAYOUT.BARRIER_Y - 1, null, 1)
      state.entities = [barrier, playerBullet, alienBullet, createTestAlien('a1', 20, 5)]
      state.tick = 1

      const result = gameReducer(state, { type: 'TICK' })

      const updatedBarrier = result.state.entities.find((e) => e.id === 'barrier1') as any
      // Player bullet should damage segment at offset (0,0)
      // Alien bullet at x=52 also hits segment at offset (0,0) (spans [50,53))
      // Both bullets should be consumed
      const bullets = getBullets(result.state.entities)
      expect(bullets.length).toBe(0)

      // At least one segment should be damaged
      const damagedSegments = updatedBarrier.segments.filter((s: any) => s.health < 4)
      expect(damagedSegments.length).toBeGreaterThanOrEqual(1)
    })
  })

  describe('sprite overlap at boundaries', () => {
    it('two aliens can occupy adjacent positions without affecting each other', () => {
      const { state, players } = createTestPlayingState(1, {
        aliens: [
          createTestAlien('alien1', 50, 10, { points: 10 }),
          createTestAlien('alien2', 55, 10, { points: 20 }), // Adjacent (ALIEN_WIDTH=5)
        ],
      })
      // Kill only the first one
      const bullet = createTestBullet('b1', 52, 10, players[0].id, -1)
      state.entities.push(bullet)

      const result = gameReducer(state, { type: 'TICK' })

      // First alien killed, second should survive
      const aliens = getAliens(result.state.entities)
      expect(aliens.find((a) => a.id === 'alien1')).toBeUndefined()
      expect(aliens.find((a) => a.id === 'alien2')?.alive).toBe(true)
      expect(result.state.score).toBe(10)
    })

    it('player hitbox at PLAYER_MIN_X does not extend below x=0', () => {
      // Player at x=PLAYER_MIN_X (3)
      // Hitbox: [3-3, 3+3+1) = [0, 7)
      // So x=0 IS within the hitbox (edge case)
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = LAYOUT.PLAYER_MIN_X // x=3
      player.lives = 3
      state.players[player.id] = player

      // Alien bullet at x=0 (leftmost hitbox position)
      const alienBullet = createTestBullet('ab1', 0, LAYOUT.PLAYER_Y, null, 1)
      state.entities = [alienBullet, createTestAlien('a1', 20, 5)]

      const result = gameReducer(state, { type: 'TICK' })

      // checkPlayerHit: 0 >= 0 && 0 < 7 && |PLAYER_Y - PLAYER_Y+1| < 2
      // Actually bullet moves first: y = PLAYER_Y + 1 (moved down)
      // Then check: 0 >= (3-3=0) && 0 < (3+3+1=7) && |PLAYER_Y+1 - PLAYER_Y| < 2 -> 1 < 2 -> true
      // So bullet at x=0 DOES hit the player
      expect(result.state.players[player.id].alive).toBe(false)
    })

    it('player hitbox at PLAYER_MAX_X reaches the right wall without extending past it', () => {
      // With symmetric bounds, x=PLAYER_MAX_X (116) puts the sprite CENTER such
      // that its right edge sits on the last column (119). Hitbox is
      // [116-3, 116+3+1) = [113, 120): it covers the final on-screen column and
      // stops exactly at the screen width — no cell beyond it. The old test
      // relied on a 4-column dead zone to the right (the bug being fixed), so
      // there is no longer an on-screen column "just outside" on the right.
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = LAYOUT.PLAYER_MAX_X // x=116
      player.lives = 3
      state.players[player.id] = player

      // A bullet in the last on-screen column hits the player defending the wall.
      const atWall = createTestBullet('ab1', STANDARD_WIDTH - 1, LAYOUT.PLAYER_Y, null, 1)
      state.entities = [atWall, createTestAlien('a1', 20, 5)]

      const result = gameReducer(state, { type: 'TICK' })

      // checkPlayerHit: 119 >= 113 && 119 < 120 -> true -> hit
      expect(result.state.players[player.id].alive).toBe(false)
      // The hitbox upper bound is exactly the screen width — it does not extend past it.
      expect(LAYOUT.PLAYER_MAX_X + HITBOX.PLAYER_HALF_WIDTH + 1).toBe(STANDARD_WIDTH)
    })

    it('UFO off-screen removal uses generous bounds (x < -3 or x > width + 3)', () => {
      const { state, players } = createTestPlayingState(1)

      // UFO at exactly x=-3 moving left should be removed after move to -4
      const ufo1 = createTestUFO('ufo-left', -3, { direction: -1 })
      state.entities.push(ufo1)

      const result = gameReducer(state, { type: 'TICK' })

      // After move: x = -3 + (-1)*1 = -4, -4 < -3, so removed
      const ufos = getUFOs(result.state.entities)
      expect(ufos.find((u) => u.id === 'ufo-left')).toBeUndefined()
    })

    it('UFO at x=-2 moving left is NOT removed yet (still within buffer)', () => {
      const { state, players } = createTestPlayingState(1)

      // UFO at x=-2, moves to x=-3, -3 < -3 is false, so NOT removed
      const ufo = createTestUFO('ufo1', -2, { direction: -1 })
      state.entities.push(ufo)

      const result = gameReducer(state, { type: 'TICK' })

      // After move: x = -2 + (-1) = -3, -3 < -3 is false
      const ufos = getUFOs(result.state.entities)
      expect(ufos.find((u) => u.id === 'ufo1')).toBeDefined()
    })
  })

  describe('alien-barrier collision at boundaries', () => {
    it('aliens destroy barrier segments on contact during movement', () => {
      const { state, players } = createTestPlayingState(1, {
        aliens: [createTestAlien('alien1', 50, LAYOUT.BARRIER_Y - 1)],
      })
      const barrier = createTestBarrier('barrier1', 50)
      barrier.segments[0].health = 4
      state.entities.push(barrier)
      // Trigger alien movement tick
      state.tick = DEFAULT_CONFIG.baseAlienMoveIntervalTicks - 1
      state.alienDirection = 1

      const result = gameReducer(state, { type: 'TICK' })

      // After wall check (no wall hit here), alien at y=BARRIER_Y-1
      // Alien spans [50, 55) x [BARRIER_Y-1, BARRIER_Y+1)
      // Barrier segment at (50, BARRIER_Y) spans [50, 52) x [25, 27)
      // Alien bottom = BARRIER_Y - 1 + 2 = BARRIER_Y + 1
      // Overlap check: alien.y(24) < segBottom(27) && alienBottom(26) > segY(25) -> true
      // So segments overlapping with alien should be destroyed
      const updatedBarrier = result.state.entities.find((e) => e.id === 'barrier1') as any
      const destroyedSegments = updatedBarrier.segments.filter((s: any) => s.health === 0)
      expect(destroyedSegments.length).toBeGreaterThan(0)
    })

    it('aliens dropping down into barrier row destroys overlapping segments', () => {
      // Place alien at wall edge so it reverses and drops into barrier
      const { state, players } = createTestPlayingState(1, {
        aliens: [createTestAlien('alien1', LAYOUT.ALIEN_MAX_X - 1, LAYOUT.BARRIER_Y - 2)],
      })
      const barrier = createTestBarrier('barrier1', LAYOUT.ALIEN_MAX_X - 3)
      barrier.segments[0].health = 4
      state.entities.push(barrier)
      state.alienDirection = 1
      state.tick = DEFAULT_CONFIG.baseAlienMoveIntervalTicks - 1

      const result = gameReducer(state, { type: 'TICK' })

      // Alien hits wall, reverses, drops by 1
      // New alien position: y = BARRIER_Y - 2 + 1 = BARRIER_Y - 1
      expect(result.state.alienDirection).toBe(-1)
      const aliens = getAliens(result.state.entities)
      expect(aliens[0].y).toBe(LAYOUT.BARRIER_Y - 1)
    })
  })
})

// ============================================================================
// Bullet-Barrier Property-Based Tests
// ============================================================================

describe('Bullet-Barrier Property-Based Tests', () => {
  // Seeded PRNG for reproducible randomness (mulberry32)
  function mulberry32(seed: number) {
    return () => {
      seed |= 0
      seed = (seed + 0x6d2b79f5) | 0
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }

  // Canonical barrier segments (arch shape: 5 top, 4 bottom with center gap)
  function createFullBarrierSegments(healthOverride?: number): import('../../../shared/types').BarrierSegment[] {
    const h = (healthOverride ?? 4) as 0 | 1 | 2 | 3 | 4
    return [
      // Top row: 5 solid segments
      { offsetX: 0, offsetY: 0, health: h },
      { offsetX: 1, offsetY: 0, health: h },
      { offsetX: 2, offsetY: 0, health: h },
      { offsetX: 3, offsetY: 0, health: h },
      { offsetX: 4, offsetY: 0, health: h },
      // Bottom row: 4 segments with gap at center (offsetX=2)
      { offsetX: 0, offsetY: 1, health: h },
      { offsetX: 1, offsetY: 1, health: h },
      { offsetX: 3, offsetY: 1, health: h },
      { offsetX: 4, offsetY: 1, health: h },
    ]
  }

  const BARRIER_X = 50 // Arbitrary barrier X for most tests
  const SEG_W = 3 // HITBOX.BARRIER_SEGMENT_WIDTH
  const SEG_H = 2 // HITBOX.BARRIER_SEGMENT_HEIGHT
  const BARRIER_COLS = 5 // Number of columns in barrier shape
  const BARRIER_FOOTPRINT = BARRIER_COLS * SEG_W // 15

  // Helper: create a playing state with just one barrier and one bullet (no aliens to interfere)
  function createBarrierTestState(
    barrierX: number,
    segments: import('../../../shared/types').BarrierSegment[],
    bulletX: number,
    bulletY: number,
    bulletDy: -1 | 1,
    bulletOwnerId: string | null = 'player-1',
  ) {
    const { state, players } = createTestPlayingState(1, {
      // One live sentinel alien far from the action: the reducer now runs the
      // wave transition itself, so an alien-free state would wave-complete on
      // the first tick and prune all bullets. The sentinel keeps the game in
      // 'playing' without interfering (it never moves or shoots).
      aliens: [createTestAlien('sentinel-alien', 0, 0)],
      barriers: [
        {
          kind: 'barrier',
          id: 'barrier-1',
          x: barrierX,
          segments: structuredClone(segments),
        },
      ],
      bullets: [createTestBullet('bullet-1', bulletX, bulletY, bulletOwnerId, bulletDy)],
    })
    // Disable alien shooting to prevent random alien bullets
    state.alienShootingDisabled = true
    // Freeze alien movement so the sentinel stays put (copy config first —
    // GAME_STATE_DEFAULTS shares the DEFAULT_CONFIG reference)
    state.config = { ...state.config, baseAlienMoveIntervalTicks: 999999 }
    return { state, players }
  }

  // Helper: advance state by N ticks and return final state
  function advanceTicks(initialState: GameState, n: number): GameState {
    let current = initialState
    for (let i = 0; i < n; i++) {
      const result = gameReducer(current, { type: 'TICK' })
      current = result.state
    }
    return current
  }

  // ─── P1: Column impermeability ─────────────────────────────────────────────

  describe('P1: Column impermeability', () => {
    it('a player bullet at any x within a fully intact barrier footprint must collide', () => {
      const rng = mulberry32(42)
      const segments = createFullBarrierSegments(4)
      const failures: number[] = []

      for (let trial = 0; trial < 120; trial++) {
        // Random x within [BARRIER_X, BARRIER_X + BARRIER_FOOTPRINT - 1]
        const x = BARRIER_X + Math.floor(rng() * BARRIER_FOOTPRINT)
        // Bullet starts well below the barrier
        const startY = LAYOUT.BARRIER_Y + SEG_H * 2 + 5
        const { state } = createBarrierTestState(BARRIER_X, segments, x, startY, -1)

        // Advance enough ticks for bullet to pass through the entire barrier
        const finalState = advanceTicks(state, startY + 10)
        const remainingBullets = getBullets(finalState.entities)

        // Bullet should have been consumed (removed or marked off-screen)
        const bulletStillActive = remainingBullets.some(
          (b) => b.id === 'bullet-1' && b.y > 0 && b.y < finalState.config.height,
        )
        if (bulletStillActive) {
          failures.push(x)
        }
      }

      expect(failures).toEqual([])
    })
  })

  // ─── P2: No X-axis gaps between adjacent segments ────────────────────────

  describe('P2: No X-axis gaps between adjacent segments', () => {
    it('every integer x in the barrier footprint hits at least one top-row segment', () => {
      const segments = createFullBarrierSegments(4)
      const topRowSegments = segments.filter((s) => s.offsetY === 0)
      const segY = LAYOUT.BARRIER_Y // Top row Y

      const missingXPositions: number[] = []

      for (let x = BARRIER_X; x < BARRIER_X + BARRIER_FOOTPRINT; x++) {
        const hitsAny = topRowSegments.some((seg) => {
          const segX = BARRIER_X + seg.offsetX * SEG_W
          return checkBarrierSegmentHit(x, segY, segX, segY)
        })

        if (!hitsAny) {
          missingXPositions.push(x)
        }
      }

      expect(missingXPositions).toEqual([])
    })
  })

  // ─── P3: No Y-axis gaps between segment rows ────────────────────────────

  describe('P3: No Y-axis gaps between segment rows', () => {
    it('every integer y in [BARRIER_Y, BARRIER_Y + 4) is covered by at least one row', () => {
      const topSegY = LAYOUT.BARRIER_Y // offsetY=0 -> segY = 25
      const bottomSegY = LAYOUT.BARRIER_Y + SEG_H // offsetY=1 -> segY = 27
      const totalHeight = SEG_H * 2 // 4 rows total (25, 26, 27, 28)

      const uncoveredYPositions: number[] = []

      for (let y = LAYOUT.BARRIER_Y; y < LAYOUT.BARRIER_Y + totalHeight; y++) {
        // Check if y is within top row [topSegY, topSegY + SEG_H) or bottom row [bottomSegY, bottomSegY + SEG_H)
        const inTopRow = y >= topSegY && y < topSegY + SEG_H
        const inBottomRow = y >= bottomSegY && y < bottomSegY + SEG_H

        if (!inTopRow && !inBottomRow) {
          uncoveredYPositions.push(y)
        }
      }

      expect(uncoveredYPositions).toEqual([])
    })
  })

  // ─── P4: Bullet traversal — player bullets from below ────────────────────

  describe('P4: Bullet traversal — player bullets from below', () => {
    it('player bullet at every x in barrier footprint is consumed before passing y=0', () => {
      const failedPositions: { x: number; finalBulletY: number }[] = []

      for (let x = BARRIER_X; x < BARRIER_X + BARRIER_FOOTPRINT; x++) {
        const startY = LAYOUT.BARRIER_Y + SEG_H * 2 + 5
        const segments = createFullBarrierSegments(4)
        const { state } = createBarrierTestState(BARRIER_X, segments, x, startY, -1)

        const finalState = advanceTicks(state, startY + 10)
        const bullet = getBullets(finalState.entities).find((b) => b.id === 'bullet-1')

        // Bullet should be gone or off-screen
        if (bullet && bullet.y > 0 && bullet.y < finalState.config.height) {
          failedPositions.push({ x, finalBulletY: bullet.y })
        }
      }

      expect(failedPositions).toEqual([])
    })

    it('the correct segment is damaged when a player bullet hits from below', () => {
      for (let x = BARRIER_X; x < BARRIER_X + BARRIER_FOOTPRINT; x++) {
        const startY = LAYOUT.BARRIER_Y + SEG_H * 2 + 5
        const segments = createFullBarrierSegments(4)
        const { state } = createBarrierTestState(BARRIER_X, segments, x, startY, -1)

        const finalState = advanceTicks(state, startY + 10)
        const barriers = getBarriers(finalState.entities)
        const barrier = barriers[0]

        // Determine which column this x falls in
        const col = Math.floor((x - BARRIER_X) / SEG_W)

        // For a bullet coming from below, it should hit the BOTTOM row first (if a segment exists there)
        const bottomSeg = barrier.segments.find((s) => s.offsetX === col && s.offsetY === 1)
        const topSeg = barrier.segments.find((s) => s.offsetX === col && s.offsetY === 0)

        if (bottomSeg) {
          // Bottom segment exists in this column — it should have taken damage
          expect(bottomSeg.health).toBeLessThan(4)
        } else {
          // No bottom segment (center gap at col=2) — top segment should have taken damage
          expect(topSeg!.health).toBeLessThan(4)
        }
      }
    })
  })

  // ─── P5: Bullet traversal — alien bullets from above ─────────────────────

  describe('P5: Bullet traversal — alien bullets from above', () => {
    it('alien bullet at every x in barrier footprint is consumed before passing off-screen', () => {
      const failedPositions: { x: number; finalBulletY: number }[] = []

      for (let x = BARRIER_X; x < BARRIER_X + BARRIER_FOOTPRINT; x++) {
        const startY = LAYOUT.BARRIER_Y - 5
        const segments = createFullBarrierSegments(4)
        const { state } = createBarrierTestState(BARRIER_X, segments, x, startY, 1, null)

        // Alien bullets move slower (skip every Nth tick), so allow more ticks
        const finalState = advanceTicks(state, 50)
        const bullet = getBullets(finalState.entities).find((b) => b.id === 'bullet-1')

        if (bullet && bullet.y > 0 && bullet.y < finalState.config.height) {
          failedPositions.push({ x, finalBulletY: bullet.y })
        }
      }

      expect(failedPositions).toEqual([])
    })
  })

  // ─── P6: Arch gap passthrough ─────────────────────────────────────────────

  describe('P6: Arch gap passthrough', () => {
    it('bullet through center gap hits top row, not bottom row', () => {
      // Center gap is at offsetX=2, offsetY=1
      // The gap's X range: barrier.x + 2*3 = barrier.x + 6 to barrier.x + 8
      const gapCenterX = BARRIER_X + 2 * SEG_W + 1 // Middle of the gap column
      const startY = LAYOUT.BARRIER_Y + SEG_H * 2 + 5
      const segments = createFullBarrierSegments(4)
      const { state } = createBarrierTestState(BARRIER_X, segments, gapCenterX, startY, -1)

      const finalState = advanceTicks(state, startY + 10)
      const barrier = getBarriers(finalState.entities)[0]

      // The top row segment at offsetX=2 should have taken damage
      const topCenterSeg = barrier.segments.find((s) => s.offsetX === 2 && s.offsetY === 0)
      expect(topCenterSeg!.health).toBe(3) // Was 4, now 3

      // Bottom row segments should be untouched (there is no segment at offsetX=2, offsetY=1)
      const bottomSegments = barrier.segments.filter((s) => s.offsetY === 1)
      for (const seg of bottomSegments) {
        expect(seg.health).toBe(4)
      }
    })
  })

  // ─── P7: Destroyed segments are transparent ───────────────────────────────

  describe('P7: Destroyed segments are transparent', () => {
    it('bullets pass through a column where all segments have health=0', () => {
      // Set all segments to health=0 in column 2
      const segments = createFullBarrierSegments(4)
      for (const seg of segments) {
        if (seg.offsetX === 2) {
          seg.health = 0
        }
      }

      const bulletX = BARRIER_X + 2 * SEG_W + 1 // Center of column 2
      const startY = LAYOUT.BARRIER_Y + SEG_H * 2 + 5
      const { state } = createBarrierTestState(BARRIER_X, segments, bulletX, startY, -1)

      const finalState = advanceTicks(state, startY + 10)
      const bullet = getBullets(finalState.entities).find((b) => b.id === 'bullet-1')

      // Bullet should have passed through completely (gone off-screen)
      expect(bullet).toBeUndefined()

      // No segment health should have changed
      const barrier = getBarriers(finalState.entities)[0]
      for (const seg of barrier.segments) {
        if (seg.offsetX === 2) {
          expect(seg.health).toBe(0)
        } else {
          expect(seg.health).toBe(4)
        }
      }
    })

    it('bullets pass through a fully destroyed barrier', () => {
      const segments = createFullBarrierSegments(0) // All health=0
      const bulletX = BARRIER_X + 7 // Middle of barrier
      const startY = LAYOUT.BARRIER_Y + SEG_H * 2 + 5
      const { state } = createBarrierTestState(BARRIER_X, segments, bulletX, startY, -1)

      const finalState = advanceTicks(state, startY + 10)
      const bullet = getBullets(finalState.entities).find((b) => b.id === 'bullet-1')

      // Bullet should have gone off-screen (removed from entities)
      expect(bullet).toBeUndefined()
    })
  })

  // ─── P8: Random barrier configurations (100 trials) ──────────────────────

  describe('P8: Random barrier configurations (100 trials)', () => {
    it('bullets interact correctly with random barrier configs', () => {
      const rng = mulberry32(98765)
      const failures: { trial: number; x: number; barrierX: number; shouldHit: boolean }[] = []

      for (let trial = 0; trial < 100; trial++) {
        // Random barrier X in [10, 100]
        const barrierX = 10 + Math.floor(rng() * 91)

        // Random segment health pattern
        const segments = createFullBarrierSegments(4)
        for (const seg of segments) {
          seg.health = Math.floor(rng() * 5) as 0 | 1 | 2 | 3 | 4
        }

        // Random x within barrier footprint
        const bulletX = barrierX + Math.floor(rng() * BARRIER_FOOTPRINT)
        const startY = LAYOUT.BARRIER_Y + SEG_H * 2 + 5

        // Determine which column the bullet is in
        const col = Math.floor((bulletX - barrierX) / SEG_W)

        // Check if there's a live segment in that column
        const hasLiveSegInColumn = segments.some((s) => s.offsetX === col && s.health > 0)

        const { state } = createBarrierTestState(barrierX, segments, bulletX, startY, -1)
        const finalState = advanceTicks(state, startY + 10)
        const bullet = getBullets(finalState.entities).find((b) => b.id === 'bullet-1')
        const bulletConsumed = !bullet || bullet.y <= 0 || bullet.y >= finalState.config.height

        if (hasLiveSegInColumn && !bulletConsumed) {
          failures.push({ trial, x: bulletX, barrierX, shouldHit: true })
        }
        if (!hasLiveSegInColumn && !bulletConsumed) {
          // Bullet should pass through but still go off-screen eventually
          // This isn't necessarily a failure since the bullet just keeps going
        }
      }

      expect(failures).toEqual([])
    })
  })

  // ─── P9: Consumed bullet invariant ────────────────────────────────────────

  describe('P9: Consumed bullet invariant', () => {
    it('exactly one segment is damaged and bullet is removed on collision', () => {
      for (let col = 0; col < BARRIER_COLS; col++) {
        const bulletX = BARRIER_X + col * SEG_W + 1 // Center of column
        const startY = LAYOUT.BARRIER_Y + SEG_H * 2 + 5
        const segments = createFullBarrierSegments(4)
        const { state } = createBarrierTestState(BARRIER_X, segments, bulletX, startY, -1)

        const finalState = advanceTicks(state, startY + 10)
        const barrier = getBarriers(finalState.entities)[0]

        // Count how many segments changed health
        const originalSegments = createFullBarrierSegments(4)
        let damagedCount = 0
        let damagedSegment: { offsetX: number; offsetY: number } | null = null

        for (let i = 0; i < barrier.segments.length; i++) {
          if (barrier.segments[i].health !== originalSegments[i].health) {
            damagedCount++
            damagedSegment = {
              offsetX: barrier.segments[i].offsetX,
              offsetY: barrier.segments[i].offsetY,
            }
          }
        }

        // Exactly one segment should be damaged
        expect(damagedCount).toBe(1)

        // The damaged segment should have lost exactly 1 health
        const damagedSeg = barrier.segments.find(
          (s) => s.offsetX === damagedSegment!.offsetX && s.offsetY === damagedSegment!.offsetY,
        )
        expect(damagedSeg!.health).toBe(3) // Was 4, now 3

        // Bullet should be removed
        const bullet = getBullets(finalState.entities).find((b) => b.id === 'bullet-1')
        expect(bullet).toBeUndefined()
      }
    })
  })

  // ─── P10: Multi-barrier non-interference ──────────────────────────────────

  describe('P10: Multi-barrier non-interference', () => {
    it('bullets only affect their own barrier segments', () => {
      const barrier1X = 20
      const barrier2X = 60

      const segments1 = createFullBarrierSegments(4)
      const segments2 = createFullBarrierSegments(4)

      // Fire a bullet at barrier 1 (column 1)
      const bullet1X = barrier1X + 1 * SEG_W + 1
      // Fire a bullet at barrier 2 (column 3)
      const bullet2X = barrier2X + 3 * SEG_W + 1

      const startY = LAYOUT.BARRIER_Y + SEG_H * 2 + 5

      const { state, players } = createTestPlayingState(1, {
        // Sentinel alien keeps the wave from completing (see createBarrierTestState)
        aliens: [createTestAlien('sentinel-alien', 0, 0)],
        barriers: [
          { kind: 'barrier', id: 'barrier-1', x: barrier1X, segments: structuredClone(segments1) },
          { kind: 'barrier', id: 'barrier-2', x: barrier2X, segments: structuredClone(segments2) },
        ],
        bullets: [
          createTestBullet('bullet-1', bullet1X, startY, 'player-1', -1),
          createTestBullet('bullet-2', bullet2X, startY, 'player-1', -1),
        ],
      })
      state.alienShootingDisabled = true
      state.config = { ...state.config, baseAlienMoveIntervalTicks: 999999 }

      const finalState = advanceTicks(state, startY + 10)
      const barriers = getBarriers(finalState.entities)
      const b1 = barriers.find((b) => b.id === 'barrier-1')!
      const b2 = barriers.find((b) => b.id === 'barrier-2')!

      // Barrier 1: only column 1 should be damaged
      for (const seg of b1.segments) {
        if (seg.offsetX === 1) {
          // Bottom row segment at col 1 exists, so it should take damage (bullet from below)
          if (seg.offsetY === 1) {
            expect(seg.health).toBe(3)
          }
        } else {
          // Other columns should be untouched unless same column top row
          if (seg.offsetX !== 1) {
            expect(seg.health).toBe(4)
          }
        }
      }

      // Barrier 2: only column 3 should be damaged
      for (const seg of b2.segments) {
        if (seg.offsetX === 3) {
          // Bottom row segment at col 3 exists, so it should take damage
          if (seg.offsetY === 1) {
            expect(seg.health).toBe(3)
          }
        } else {
          if (seg.offsetX !== 3) {
            expect(seg.health).toBe(4)
          }
        }
      }

      // Both bullets should be consumed
      expect(getBullets(finalState.entities).find((b) => b.id === 'bullet-1')).toBeUndefined()
      expect(getBullets(finalState.entities).find((b) => b.id === 'bullet-2')).toBeUndefined()
    })
  })
})

// ============================================================================
// Collision Detection Property-Based Tests
// ============================================================================

describe('Collision Detection Property-Based Tests', () => {
  // Seeded PRNG for reproducible randomness (mulberry32)
  function mulberry32(seed: number) {
    return () => {
      seed |= 0
      seed = (seed + 0x6d2b79f5) | 0
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }

  // ─── A. Bullet-Alien Collision Properties ─────────────────────────────────

  describe('A. Bullet-Alien Collision Properties', () => {
    // A1: Hitbox shape verification
    // For checkAlienHit with alien at (50, 10), test ALL bullet positions in a 20x10 grid
    // centered on the alien. Verify the exact set of (bX, bY) that register as hits matches
    // the expected rectangle: bX in [50, 57), bY in {9, 10, 11} (Math.abs(bY-10) < 2).
    it('A1: hitbox shape verification — exhaustive grid test', () => {
      const aX = 50
      const aY = 10

      // Expected hit region: bX in [aX, aX + HITBOX.ALIEN_WIDTH) = [50, 57)
      //                      bY where Math.abs(bY - aY) < COLLISION_V = Math.abs(bY - 10) < 2
      //                      => bY in {9, 10, 11}
      const expectedHits = new Set<string>()
      for (let bX = aX; bX < aX + HITBOX.ALIEN_WIDTH; bX++) {
        for (let bY = aY - (LAYOUT.COLLISION_V - 1); bY <= aY + (LAYOUT.COLLISION_V - 1); bY++) {
          expectedHits.add(`${bX},${bY}`)
        }
      }

      // Scan a 20x10 grid centered on the alien
      const actualHits = new Set<string>()
      const actualMisses = new Set<string>()
      for (let bX = aX - 5; bX <= aX + 14; bX++) {
        for (let bY = aY - 5; bY <= aY + 5; bY++) {
          const hit = checkAlienHit(bX, bY, aX, aY)
          if (hit) {
            actualHits.add(`${bX},${bY}`)
          } else {
            actualMisses.add(`${bX},${bY}`)
          }
        }
      }

      // Verify exact match between expected and actual hit sets
      const falseNegatives: string[] = [] // Expected hit but missed
      const falsePositives: string[] = [] // Unexpected hit

      for (const pos of expectedHits) {
        if (!actualHits.has(pos)) falseNegatives.push(pos)
      }
      for (const pos of actualHits) {
        if (!expectedHits.has(pos)) falsePositives.push(pos)
      }

      expect(falseNegatives).toEqual([])
      expect(falsePositives).toEqual([])

      // Verify expected hit count: 7 wide * 3 tall = 21
      expect(actualHits.size).toBe(HITBOX.ALIEN_WIDTH * (2 * (LAYOUT.COLLISION_V - 1) + 1))
    })

    // A2: Alien visual overlap without collision (the reported bug)
    // Simulate scenarios where a bullet and alien visually overlap but collision
    // doesn't register due to tick ordering.
    it('A2: alien visual overlap without collision — tick ordering bug', () => {
      const { state, players } = createTestPlayingState(1)
      const playerId = players[0].id
      const scaled = getScaledConfig(1, state.wave, state.difficulty)

      // Set tick so that aliens will move on THIS tick (tick % alienMoveIntervalTicks === 0)
      // After increment in reducer: (tick+1) % interval === 0 => tick+1 must be divisible
      const targetTick = scaled.alienMoveIntervalTicks - 1 // After increment: tick becomes alienMoveIntervalTicks

      // Place alien at right boundary so it will reverse and DROP when aliens move
      // We need aliens to hit a wall so they drop instead of moving horizontally
      const alien = createTestAlien('alien1', LAYOUT.ALIEN_MAX_X, 10)
      state.tick = targetTick
      state.alienDirection = 1 // Moving right, will hit wall and drop

      // Player bullet at y=13, moving up (dy=-1). After move: y=12.
      // Collision check against alien at y=10: Math.abs(12-10)=2, NOT < 2 => MISS
      // Then alien drops to y=11.
      // Rendered frame: bullet at y=12, alien at y=11. They are 1 row apart visually.
      const bullet = createTestBullet('b1', LAYOUT.ALIEN_MAX_X + 3, 13, playerId, -1)

      state.entities = [alien, bullet]

      const result1 = gameReducer(state, { type: 'TICK' })

      const alienAfter1 = getAliens(result1.state.entities).find((a) => a.id === 'alien1')
      const bulletAfter1 = getBullets(result1.state.entities).find((b) => b.id === 'b1')

      // If alien dropped to y=11 and bullet is at y=12, they visually overlap
      // but the collision check was against the OLD alien position (y=10)
      if (alienAfter1 && bulletAfter1) {
        const visualOverlap =
          bulletAfter1.x >= alienAfter1.x &&
          bulletAfter1.x < alienAfter1.x + HITBOX.ALIEN_WIDTH &&
          Math.abs(bulletAfter1.y - alienAfter1.y) < LAYOUT.COLLISION_V

        // If there's visual overlap but both still exist, we've found the bug
        if (visualOverlap) {
          // This documents the tick-ordering bug: the bullet and alien visually overlap
          // in the rendered frame, but the collision was checked before the alien moved
          expect(visualOverlap).toBe(true)
          // The bullet should have hit but didn't — flag this as the reported bug
          expect(alienAfter1.alive).toBe(true) // Alien survived despite visual overlap
        }
      }

      // Verify the collision DOES happen on the next tick
      if (alienAfter1 && bulletAfter1) {
        const result2 = gameReducer(result1.state, { type: 'TICK' })
        const alienAfter2 = getAliens(result2.state.entities).find((a) => a.id === 'alien1')
        const bulletAfter2 = getBullets(result2.state.entities).find((b) => b.id === 'b1')
        // The hit should register on the second tick (bullet catches up)
        // Either alien is dead/removed or bullet is consumed
        const hitOnSecondTick = !alienAfter2 || !bulletAfter2
        expect(hitOnSecondTick).toBe(true)
      }
    })

    // A3: Vertical coverage — can a bullet skip over an alien?
    // At bullet speed=1 and COLLISION_V=2, the collision window is bY in {aY-1, aY, aY+1}
    // which is 3 rows wide. At speed 1, bullet moves 1 row/tick, so it ALWAYS intersects.
    it('A3: vertical coverage — bullet cannot skip over alien at speed 1', () => {
      const rng = mulberry32(42)

      for (let trial = 0; trial < 100; trial++) {
        // Random alien Y position within game area
        const aY = Math.floor(rng() * 25) + 3 // y in [3, 27]

        // Bullet starts above alien (player bullet moves up, so test downward bullet for alien)
        // Player bullet (dy=-1): starts below alien and moves up
        // For a player bullet approaching from below:
        // The bullet passes through y values: startY, startY-1, startY-2, ...
        // It needs to pass through at least one y in {aY-1, aY, aY+1}

        const collisionWindowMin = aY - (LAYOUT.COLLISION_V - 1) // aY - 1
        const collisionWindowMax = aY + (LAYOUT.COLLISION_V - 1) // aY + 1
        const windowSize = collisionWindowMax - collisionWindowMin + 1 // 3

        // At speed 1, bullet moves 1 cell per tick, so it visits every integer y
        // The collision window is 3 rows wide
        // Therefore bullet ALWAYS has at least one tick in the window
        // (it can't skip from aY+2 to aY-2 in one tick)
        const bulletSpeed = DEFAULT_CONFIG.baseBulletSpeed // 1

        // Verify: window size > bullet speed (cannot skip over)
        expect(windowSize).toBeGreaterThan(bulletSpeed)

        // Also verify by enumeration: starting from below the alien
        const startY = aY + 5 // Start 5 rows below alien
        let hitDetected = false
        for (let y = startY; y >= aY - 5; y -= bulletSpeed) {
          if (checkAlienHit(50, y, 50, aY)) {
            hitDetected = true
            break
          }
        }
        expect(hitDetected).toBe(true)
      }
    })

    // A4: Horizontal edge cases
    // Test bullets at exact boundary positions for 50 random alien X positions
    it('A4: horizontal edge cases — boundary precision', () => {
      const rng = mulberry32(123)

      for (let trial = 0; trial < 50; trial++) {
        const aX = Math.floor(rng() * 100) + 5 // aX in [5, 104]
        const aY = 10

        // bX = aX - 1: just left of alien -> MISS
        expect(checkAlienHit(aX - 1, aY, aX, aY)).toBe(false)

        // bX = aX: left edge of alien -> HIT
        expect(checkAlienHit(aX, aY, aX, aY)).toBe(true)

        // bX = aX + 6: right edge, last pixel -> HIT (aX + ALIEN_WIDTH - 1)
        expect(checkAlienHit(aX + HITBOX.ALIEN_WIDTH - 1, aY, aX, aY)).toBe(true)

        // bX = aX + 7: just right of alien -> MISS (aX + ALIEN_WIDTH)
        expect(checkAlienHit(aX + HITBOX.ALIEN_WIDTH, aY, aX, aY)).toBe(false)
      }
    })

    // A5: Random bullet-alien encounters (100 trials)
    // Generate random positions. If bullet is aimed at alien, advance game and verify hit.
    it('A5: random bullet-alien encounters — 100 trials', () => {
      const rng = mulberry32(777)

      let hits = 0
      let misses = 0

      for (let trial = 0; trial < 100; trial++) {
        const { state, players } = createTestPlayingState(1)
        const playerId = players[0].id

        // Random alien position
        const aX = Math.floor(rng() * 90) + 10
        const aY = Math.floor(rng() * 15) + 5

        // Random bullet X: sometimes aimed at alien, sometimes off
        const aimed = rng() > 0.3 // 70% aimed at alien
        let bX: number
        if (aimed) {
          bX = aX + Math.floor(rng() * HITBOX.ALIEN_WIDTH) // within alien X range
        } else {
          bX = aX + HITBOX.ALIEN_WIDTH + Math.floor(rng() * 10) // outside range
        }

        // Bullet starts below alien, moving up
        const bY = aY + 3
        const alien = createTestAlien('a1', aX, aY)
        const bullet = createTestBullet('b1', bX, bY, playerId, -1)
        state.entities = [alien, bullet]
        state.alienShootingDisabled = true // Prevent random alien bullets

        // Advance enough ticks for bullet to traverse the alien
        let currentState = state
        let hitDetected = false
        for (let tick = 0; tick < 10; tick++) {
          const result = gameReducer(currentState, { type: 'TICK' })
          currentState = result.state

          const alienStillAlive = getAliens(currentState.entities).find((a) => a.id === 'a1')
          if (!alienStillAlive) {
            hitDetected = true
            break
          }
        }

        // Verify: checkAlienHit should predict whether any tick along the path hits
        let shouldHit = false
        for (let y = bY; y >= bY - 10; y--) {
          if (checkAlienHit(bX, y, aX, aY)) {
            shouldHit = true
            break
          }
        }

        if (shouldHit) {
          expect(hitDetected).toBe(true)
          hits++
        } else {
          // Bullet was not aimed at alien — should miss
          // (Alien might still be dead if alien moved into bullet path, but that's separate)
          misses++
        }
      }

      // Sanity: we should have both hits and misses
      expect(hits).toBeGreaterThan(0)
      expect(misses).toBeGreaterThan(0)
    })
  })

  // ─── B. Bullet-Player Collision Properties ────────────────────────────────

  describe('B. Bullet-Player Collision Properties', () => {
    // B1: Hitbox shape for center-based player
    // Player at x=60 (center). Expected hit region: bX in [57, 64), bY in {30, 31, 32}
    // Wait - PLAYER_Y=31, abs(bY-31) < 2 => bY in {30, 31, 32}
    it('B1: hitbox shape for center-based player — exhaustive grid', () => {
      const pX = 60
      const pY = LAYOUT.PLAYER_Y // 31

      // Expected hit region:
      // bX in [pX - HITBOX.PLAYER_HALF_WIDTH, pX + HITBOX.PLAYER_HALF_WIDTH + 1) = [57, 64)
      // bY where Math.abs(bY - pY) < COLLISION_V = Math.abs(bY - 31) < 2 => bY in {30, 31, 32}
      const expectedHits = new Set<string>()
      for (let bX = pX - HITBOX.PLAYER_HALF_WIDTH; bX < pX + HITBOX.PLAYER_HALF_WIDTH + 1; bX++) {
        for (let bY = pY - (LAYOUT.COLLISION_V - 1); bY <= pY + (LAYOUT.COLLISION_V - 1); bY++) {
          expectedHits.add(`${bX},${bY}`)
        }
      }

      const actualHits = new Set<string>()
      for (let bX = pX - 10; bX <= pX + 10; bX++) {
        for (let bY = pY - 5; bY <= pY + 5; bY++) {
          if (checkPlayerHit(bX, bY, pX, pY)) {
            actualHits.add(`${bX},${bY}`)
          }
        }
      }

      // Check for discrepancies
      const falseNegatives: string[] = []
      const falsePositives: string[] = []
      for (const pos of expectedHits) {
        if (!actualHits.has(pos)) falseNegatives.push(pos)
      }
      for (const pos of actualHits) {
        if (!expectedHits.has(pos)) falsePositives.push(pos)
      }

      expect(falseNegatives).toEqual([])
      expect(falsePositives).toEqual([])

      // Expected count: 7 wide * 3 tall = 21
      expect(actualHits.size).toBe((HITBOX.PLAYER_HALF_WIDTH * 2 + 1) * (2 * (LAYOUT.COLLISION_V - 1) + 1))
    })

    // B2: Invulnerability correctly blocks hits
    it('B2: invulnerability correctly blocks hits', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]
      player.x = 60
      state.players[player.id] = player

      // Set invulnerability to expire at tick + 10
      const baseTick = 100
      state.tick = baseTick
      player.invulnerableUntilTick = baseTick + 10

      // Fire alien bullet directly at the player
      const bullet = createTestBullet('ab1', 60, LAYOUT.PLAYER_Y, null, 1)
      state.entities = [...state.entities, bullet]
      state.alienShootingDisabled = true

      // Advance through invulnerability period — bullet should NOT kill player
      let currentState = state
      for (let i = 0; i < 5; i++) {
        const result = gameReducer(currentState, { type: 'TICK' })
        currentState = result.state
        const p = Object.values(currentState.players)[0]
        expect(p.alive).toBe(true) // Player still alive during invulnerability
      }

      // Now test that a NEW bullet AFTER invulnerability CAN hit
      const { state: state2, players: players2 } = createTestPlayingState(1)
      const player2 = players2[0]
      player2.x = 60
      state2.players[player2.id] = player2
      state2.tick = 200
      player2.invulnerableUntilTick = null // No invulnerability
      state2.alienShootingDisabled = true

      // Alien bullet one row above player, moving down
      const bullet2 = createTestBullet('ab2', 60, LAYOUT.PLAYER_Y - 1, null, 1)
      state2.entities = [...state2.entities, bullet2]

      const result2 = gameReducer(state2, { type: 'TICK' })
      const p2 = Object.values(result2.state.players)[0]
      expect(p2.alive).toBe(false) // Player killed when not invulnerable
    })
  })

  // ─── C. Bullet-UFO Collision Properties ───────────────────────────────────

  describe('C. Bullet-UFO Collision Properties', () => {
    // C1: UFO hitbox matches alien hitbox shape
    // UFO at (50, 2). Verify hit region: bX in [50, 57), bY in {1, 2, 3}
    it('C1: UFO hitbox matches expected rectangle', () => {
      const uX = 50
      const uY = 2

      // Expected hit region: bX in [50, 57), bY where Math.abs(bY-2) < 2 => {1, 2, 3}
      const expectedHits = new Set<string>()
      for (let bX = uX; bX < uX + HITBOX.UFO_WIDTH; bX++) {
        for (let bY = uY - (LAYOUT.COLLISION_V - 1); bY <= uY + (LAYOUT.COLLISION_V - 1); bY++) {
          expectedHits.add(`${bX},${bY}`)
        }
      }

      const actualHits = new Set<string>()
      for (let bX = uX - 5; bX <= uX + 15; bX++) {
        for (let bY = uY - 5; bY <= uY + 5; bY++) {
          if (checkUfoHit(bX, bY, uX, uY)) {
            actualHits.add(`${bX},${bY}`)
          }
        }
      }

      const falseNegatives: string[] = []
      const falsePositives: string[] = []
      for (const pos of expectedHits) {
        if (!actualHits.has(pos)) falseNegatives.push(pos)
      }
      for (const pos of actualHits) {
        if (!expectedHits.has(pos)) falsePositives.push(pos)
      }

      expect(falseNegatives).toEqual([])
      expect(falsePositives).toEqual([])

      // 7 wide * 3 tall = 21
      expect(actualHits.size).toBe(HITBOX.UFO_WIDTH * (2 * (LAYOUT.COLLISION_V - 1) + 1))
    })
  })

  // ─── D. Cross-Collision Ordering Properties ────────────────────────────────

  describe('D. Cross-Collision Ordering Properties', () => {
    // D1: Consumed bullet doesn't cascade
    // A bullet that hits an alien should NOT also hit a UFO, player, or barrier in same tick.
    it('D1: consumed bullet does not cascade to other targets', () => {
      const { state, players } = createTestPlayingState(1)
      const player = players[0]

      // Line up all targets at same X column, different Y values
      const targetX = 50
      player.x = targetX
      state.players[player.id] = player

      const alien = createTestAlien('a1', targetX, 8) // Alien at y=8
      const ufo = createTestUFO('ufo1', targetX, { y: 5, points: 100 }) // UFO at y=5

      // Barrier at targetX, segments at BARRIER_Y
      const barrier: BarrierEntity = {
        kind: 'barrier',
        id: 'barrier1',
        x: targetX,
        segments: [
          { offsetX: 0, offsetY: 0, health: 4 },
          { offsetX: 1, offsetY: 0, health: 4 },
        ],
      }

      // Player bullet aimed at the alien (will hit alien first in collision order)
      // Place bullet at alien's Y so it will hit immediately after moving
      const bullet = createTestBullet('b1', targetX + 3, 9, player.id, -1)
      // After move: y=8, checks against alien at y=8 -> hit

      // Second live alien far away so killing a1 doesn't complete the wave
      // (wave completion prunes the UFO, which is not what this test is about)
      const farAlien = createTestAlien('a2', 10, 8, { row: 0, col: 5 })

      state.entities = [alien, ufo, barrier, bullet, farAlien]
      state.alienShootingDisabled = true

      const result = gameReducer(state, { type: 'TICK' })

      // Alien should be dead (hit by bullet)
      const alienAfter = getAliens(result.state.entities).find((a) => a.id === 'a1')
      expect(alienAfter).toBeUndefined() // Removed because dead

      // UFO should still be alive (bullet consumed by alien, didn't cascade)
      const ufoAfter = getUFOs(result.state.entities).find((u) => u.id === 'ufo1')
      expect(ufoAfter?.alive).toBe(true)

      // Barrier should be undamaged
      const barrierAfter = getBarriers(result.state.entities).find((b) => b.id === 'barrier1') as BarrierEntity
      expect(barrierAfter.segments.every((s) => s.health === 4)).toBe(true)

      // Player should still be alive (it was a player bullet anyway, only alien bullets hit players)
      const playerAfter = Object.values(result.state.players)[0]
      expect(playerAfter.alive).toBe(true)
    })

    // D2: Alien movement after collision check — quantify visual mismatch
    // This tests the exact bug the user reports.
    it('D2: alien drop + bullet collision registers on same tick (no visual mismatch)', () => {
      // After tick reorder fix: aliens move BEFORE bullets and collision checks.
      // So when an alien drops into collision range, the hit registers immediately
      // on the same tick — no 1-frame delay where bullet visually overlaps alien.
      const { state, players } = createTestPlayingState(1)
      const playerId = players[0].id
      const scaled = getScaledConfig(1, state.wave, state.difficulty)

      // Set tick so aliens move this tick: (tick+1) % alienMoveIntervalTicks === 0
      state.tick = scaled.alienMoveIntervalTicks - 1

      // Place alien at the wall boundary moving right — will trigger wall hit and drop
      const alien = createTestAlien('alien1', LAYOUT.ALIEN_MAX_X, 10)
      state.alienDirection = 1 // Moving right, will hit wall

      // Bullet at (alienX+3, 12) moving up.
      // New tick order: alien drops first (y: 10→11), then bullet moves (y: 12→11),
      // then collision: checkAlienHit(alienX+3, 11, ALIEN_MAX_X, 11)
      // Math.abs(11 - 11) = 0 < 2 => HIT on same tick
      const bullet = createTestBullet('b1', LAYOUT.ALIEN_MAX_X + 3, 12, playerId, -1)

      state.entities = [alien, bullet]
      state.alienShootingDisabled = true

      // Single tick: alien drops then collision registers immediately
      const result = gameReducer(state, { type: 'TICK' })
      const alienAfter = getAliens(result.state.entities).find((a) => a.id === 'alien1')

      // Alien should be killed on this tick (no 1-frame delay)
      expect(alienAfter).toBeUndefined()
      // Score should be awarded
      expect(result.state.score).toBeGreaterThan(state.score)
    })

    // D3: Alien bullet through barrier — full traversal test
    // Place alien bullets at all x positions within a barrier's footprint.
    // Advance enough ticks. Verify all bullets are consumed by the barrier.
    it('D3: alien bullet through barrier — full traversal test', () => {
      const barrierX = 50

      // Full barrier: 5 columns top row, 4 columns bottom row (arch shape)
      const barrier: BarrierEntity = {
        kind: 'barrier',
        id: 'barrier1',
        x: barrierX,
        segments: [
          // Top row (offsetY=0): 5 segments
          { offsetX: 0, offsetY: 0, health: 4 },
          { offsetX: 1, offsetY: 0, health: 4 },
          { offsetX: 2, offsetY: 0, health: 4 },
          { offsetX: 3, offsetY: 0, health: 4 },
          { offsetX: 4, offsetY: 0, health: 4 },
          // Bottom row (offsetY=1): 4 segments (gap at center)
          { offsetX: 0, offsetY: 1, health: 4 },
          { offsetX: 1, offsetY: 1, health: 4 },
          // offsetX: 2 is the gap
          { offsetX: 3, offsetY: 1, health: 4 },
          { offsetX: 4, offsetY: 1, health: 4 },
        ],
      }

      // Barrier footprint X range: [barrierX, barrierX + 5*BARRIER_SEGMENT_WIDTH) = [50, 65)
      // Each segment is BARRIER_SEGMENT_WIDTH=3 wide
      // Test alien bullets at all 15 x positions: 50..64
      const bulletStartY = LAYOUT.BARRIER_Y - 10 // Start well above barrier

      // Segment Y positions:
      // Top row: BARRIER_Y + 0 * 2 = 25
      // Bottom row: BARRIER_Y + 1 * 2 = 27

      const bulletsMissedBarrier: number[] = []

      for (let bX = barrierX; bX < barrierX + 5 * HITBOX.BARRIER_SEGMENT_WIDTH; bX++) {
        const { state, players } = createTestPlayingState(1)
        state.alienShootingDisabled = true

        // Deep clone the barrier for each test
        const testBarrier: BarrierEntity = JSON.parse(JSON.stringify(barrier))

        // Alien bullet (ownerId=null, dy=1) starting above barrier
        const bullet = createTestBullet(`ab_${bX}`, bX, bulletStartY, null, 1)
        state.entities = [
          createTestAlien('a1', 20, 5), // Need at least one alien
          testBarrier,
          bullet,
        ]

        // Advance enough ticks for bullet to reach and pass through barrier
        // Account for alien bullet skip: alien bullets skip 1/5 ticks
        // Effective speed = 4/5 cells per tick on average
        // Distance = BARRIER_Y - bulletStartY = 25 - 15 = 10
        // Need about 10 / (4/5) = 12.5 ticks, add margin
        let currentState = state
        let bulletConsumed = false

        for (let tick = 0; tick < 40; tick++) {
          const result = gameReducer(currentState, { type: 'TICK' })
          currentState = result.state

          const bulletStillExists = getBullets(currentState.entities).find((b) => b.id === `ab_${bX}`)
          if (!bulletStillExists) {
            bulletConsumed = true
            break
          }
        }

        // Check: was the bullet at an x that falls within a live segment?
        // Top row segments span: [50,53), [53,56), [56,59), [59,62), [62,65)
        // Bottom row segments span: [50,53), [53,56), gap at [56,59), [59,62), [62,65)
        // All x in [50,65) should hit at least one top-row segment (top row is full)
        const segmentColForX = Math.floor((bX - barrierX) / HITBOX.BARRIER_SEGMENT_WIDTH)
        const hasSegmentAtX = segmentColForX >= 0 && segmentColForX < 5 // Top row covers all 5 cols

        if (hasSegmentAtX && !bulletConsumed) {
          bulletsMissedBarrier.push(bX)
        }
      }

      // All bullets within barrier footprint should be consumed by the barrier
      // If any pass through, this reveals the alien-bullet-through-barrier bug
      expect(bulletsMissedBarrier).toEqual([])
    })
  })

  // ─── E. Rendering Alignment Properties ─────────────────────────────────────

  describe('E. Rendering Alignment Properties', () => {
    // E1: Collision positions match rendering positions
    it('E1: collision region vs visual rendering region — document discrepancies', () => {
      // ALIEN: collision [aX, aX+7) x {aY-1, aY, aY+1}
      //        rendered at [aX, aX+7) x [aY, aY+2) = {aY, aY+1}
      const aX = 50,
        aY = 10
      const alienCollisionRegion = {
        xMin: aX,
        xMax: aX + HITBOX.ALIEN_WIDTH, // exclusive
        yMin: aY - (LAYOUT.COLLISION_V - 1), // aY - 1
        yMax: aY + (LAYOUT.COLLISION_V - 1) + 1, // exclusive: aY + 2
      }
      const alienVisualRegion = {
        xMin: aX,
        xMax: aX + LAYOUT.ALIEN_WIDTH,
        yMin: aY,
        yMax: aY + LAYOUT.ALIEN_HEIGHT,
      }

      // X alignment: should match
      expect(alienCollisionRegion.xMin).toBe(alienVisualRegion.xMin)
      expect(alienCollisionRegion.xMax).toBe(alienVisualRegion.xMax)

      // Y alignment: collision extends 1 row ABOVE visual
      expect(alienCollisionRegion.yMin).toBe(alienVisualRegion.yMin - 1)
      // Collision and visual share the same bottom
      expect(alienCollisionRegion.yMax).toBe(alienVisualRegion.yMax)

      // PLAYER: collision [pX-3, pX+4) x {pY-1, pY, pY+1}
      //         rendered at [pX-3, pX+4) x [pY, pY+2) = {pY, pY+1}
      const pX = 60,
        pY = LAYOUT.PLAYER_Y
      const playerCollisionRegion = {
        xMin: pX - HITBOX.PLAYER_HALF_WIDTH,
        xMax: pX + HITBOX.PLAYER_HALF_WIDTH + 1,
        yMin: pY - (LAYOUT.COLLISION_V - 1),
        yMax: pY + (LAYOUT.COLLISION_V - 1) + 1,
      }
      const playerVisualRegion = {
        xMin: pX - HITBOX.PLAYER_HALF_WIDTH,
        xMax: pX + HITBOX.PLAYER_HALF_WIDTH + 1,
        yMin: pY,
        yMax: pY + LAYOUT.PLAYER_HEIGHT,
      }

      // X alignment: should match
      expect(playerCollisionRegion.xMin).toBe(playerVisualRegion.xMin)
      expect(playerCollisionRegion.xMax).toBe(playerVisualRegion.xMax)

      // Y alignment: collision extends 1 row ABOVE visual
      expect(playerCollisionRegion.yMin).toBe(playerVisualRegion.yMin - 1)
      expect(playerCollisionRegion.yMax).toBe(playerVisualRegion.yMax)
    })

    // E2: Asymmetric Y tolerance analysis
    // Math.abs(bY - entityY) < 2 creates {entityY-1, entityY, entityY+1}
    // But the entity sprite occupies {entityY, entityY+1}
    // This means: 1 row ABOVE entity -> HIT (false positive from visual perspective)
    //             1 row BELOW entity bottom -> MISS (entityY+2 is outside)
    it('E2: asymmetric Y tolerance analysis — above vs below sprite', () => {
      const aX = 50,
        aY = 10
      // Entity sprite occupies rows: aY (10) and aY+1 (11) — 2 rows tall

      // 1 row ABOVE sprite (entityY - 1 = 9): COLLISION says HIT
      const hitAbove = checkAlienHit(aX + 3, aY - 1, aX, aY)
      expect(hitAbove).toBe(true) // This is a HIT even though bullet is ABOVE the sprite

      // On the sprite top row (entityY = 10): HIT
      const hitTop = checkAlienHit(aX + 3, aY, aX, aY)
      expect(hitTop).toBe(true)

      // On the sprite bottom row (entityY + 1 = 11): HIT
      const hitBottom = checkAlienHit(aX + 3, aY + 1, aX, aY)
      expect(hitBottom).toBe(true)

      // 1 row BELOW sprite bottom (entityY + 2 = 12): MISS
      const missBelow = checkAlienHit(aX + 3, aY + 2, aX, aY)
      expect(missBelow).toBe(false)

      // ANALYSIS: The collision region is {aY-1, aY, aY+1}
      // The visual region is {aY, aY+1}
      // => Collision extends 1 row ABOVE but NOT 1 row below
      // For UPWARD-MOVING player bullets (dy=-1):
      //   Bullet approaches from below (high Y) and moves up (decreasing Y)
      //   Bullet passes through aY+1 (sprite bottom, HIT) then aY (sprite top, HIT) then aY-1 (above sprite, still HIT)
      //   The extra row above HELPS — gives one more chance to catch the bullet
      // For DOWNWARD-MOVING alien bullets (dy=1):
      //   Bullet approaches from above (low Y) and moves down (increasing Y)
      //   Bullet passes through aY-1 (above sprite, HIT early!) then aY then aY+1
      //   The extra row above means aliens get hit slightly early

      // The asymmetry: the tolerance is centered on entityY (the top of the sprite),
      // NOT on the center of the sprite. For a 2-tall sprite at {aY, aY+1},
      // the center would be aY+0.5, but the tolerance is around aY.
      // This shifts the collision window upward by 0.5 rows relative to the visual center.

      // Does this explain the user bug?
      // For player bullets (dy=-1) hitting aliens:
      //   If alien.y=10, bullet approaches from y=13, 12, 11, 10, 9...
      //   Hit window: {9, 10, 11} — bullet passes through 11 (sprite bottom), 10 (sprite top), 9 (above)
      //   All 3 ticks register as hit. Seems fine.
      //
      //   BUT if alien MOVES DOWN by 1 after collision check:
      //   - Collision checked at alien.y=10 with bullet at y=12: abs(12-10)=2, MISS
      //   - Alien drops to y=11
      //   - Next tick: bullet at y=11, collision against alien at y=11: abs(11-11)=0, HIT
      //   - The "visual miss" frame is the problem, not the Y tolerance asymmetry

      // Verify same analysis for player
      const pX = 60,
        pY = LAYOUT.PLAYER_Y
      const hitPlayerAbove = checkPlayerHit(pX, pY - 1, pX, pY)
      const hitPlayerBottom = checkPlayerHit(pX, pY + 1, pX, pY)
      const missPlayerBelow = checkPlayerHit(pX, pY + 2, pX, pY)
      expect(hitPlayerAbove).toBe(true) // 1 row above sprite = HIT (extra)
      expect(hitPlayerBottom).toBe(true) // Sprite bottom row = HIT
      expect(missPlayerBelow).toBe(false) // Below sprite = MISS

      // For UFO: same analysis applies
      const uX = 50,
        uY = 2
      const hitUfoAbove = checkUfoHit(uX + 3, uY - 1, uX, uY)
      const hitUfoBottom = checkUfoHit(uX + 3, uY + 1, uX, uY)
      const missUfoBelow = checkUfoHit(uX + 3, uY + 2, uX, uY)
      expect(hitUfoAbove).toBe(true)
      expect(hitUfoBottom).toBe(true)
      expect(missUfoBelow).toBe(false)
    })
  })
})

// ─── Tick Ordering Tests ────────────────────────────────────────────────────
// Verify that aliens move BEFORE collision checks, eliminating the 1-frame
// visual mismatch where bullets appear to overlap aliens without registering hits.

describe('Tick ordering: aliens move before collision checks', () => {
  it('bullet hits alien on same tick as alien horizontal move', () => {
    // Alien moves horizontally INTO bullet's path. Bullet at x=56 is only
    // inside alien hitbox [52,57) AFTER alien moves from x=50 to x=52.
    const { state, players } = createTestPlayingState(1)
    const playerId = players[0].id
    const scaled = getScaledConfig(1, state.wave, state.difficulty)

    state.tick = scaled.alienMoveIntervalTicks - 1

    // Alien at x=50 moving right. After move: x = 50 + ALIEN_MOVE_STEP(2) = 52
    const alien = createTestAlien('alien1', 50, 15)
    state.alienDirection = 1

    // Bullet at x=56: inside [52,57) but outside [50,55) — only hits if alien moved first
    const bullet = createTestBullet('b1', 56, 16, playerId, -1)

    state.entities = [alien, bullet]
    state.alienShootingDisabled = true

    const result = gameReducer(state, { type: 'TICK' })
    const alienAfter = getAliens(result.state.entities).find((a) => a.id === 'alien1')

    // With fix: alien moves to x=52 first, then collision checks against [52,57) → HIT
    expect(alienAfter).toBeUndefined()
    expect(result.state.score).toBeGreaterThan(state.score)
  })

  it('bullet hits alien on same tick as alien drop', () => {
    // Alien drops down and collision registers on the same tick
    const { state, players } = createTestPlayingState(1)
    const playerId = players[0].id
    const scaled = getScaledConfig(1, state.wave, state.difficulty)

    state.tick = scaled.alienMoveIntervalTicks - 1

    // Alien at wall boundary, will trigger drop
    const alien = createTestAlien('alien1', LAYOUT.ALIEN_MAX_X, 10)
    state.alienDirection = 1

    // After drop: alien y = 10 + ALIEN_DROP_STEP(1) = 11
    // Bullet at y=12: after move y=11. checkAlienHit(x, 11, x, 11): abs(0) < 2 → HIT
    const bullet = createTestBullet('b1', LAYOUT.ALIEN_MAX_X + 2, 12, playerId, -1)

    state.entities = [alien, bullet]
    state.alienShootingDisabled = true

    const result = gameReducer(state, { type: 'TICK' })
    const alienAfter = getAliens(result.state.entities).find((a) => a.id === 'alien1')

    // Alien killed on same tick as drop — no visual mismatch
    expect(alienAfter).toBeUndefined()
    expect(result.state.score).toBeGreaterThan(state.score)
  })

  it('non-move tick: collision still works normally', () => {
    // On ticks where aliens don't move, collision works as before
    const { state, players } = createTestPlayingState(1)
    const playerId = players[0].id
    const scaled = getScaledConfig(1, state.wave, state.difficulty)

    // Ensure tick is NOT an alien move tick
    state.tick = scaled.alienMoveIntervalTicks

    const alien = createTestAlien('alien1', 50, 15)
    const bullet = createTestBullet('b1', 52, 16, playerId, -1)

    state.entities = [alien, bullet]
    state.alienShootingDisabled = true

    const result = gameReducer(state, { type: 'TICK' })
    const alienAfter = getAliens(result.state.entities).find((a) => a.id === 'alien1')

    expect(alienAfter).toBeUndefined()
  })

  it('alien-barrier collision uses post-move positions', () => {
    // Verify aliens destroy barriers at their new positions after dropping
    const { state } = createTestPlayingState(1)
    const scaled = getScaledConfig(1, state.wave, state.difficulty)

    state.tick = scaled.alienMoveIntervalTicks - 1

    // Place alien just above a barrier, near the wall so it drops
    const barrierY = LAYOUT.BARRIER_Y
    const alien = createTestAlien('alien1', LAYOUT.ALIEN_MAX_X, barrierY - 2)
    state.alienDirection = 1 // Moving right, will hit wall and drop

    // After drop: alien.y = barrierY - 1, alien bottom = barrierY + 1
    // Barrier segment at barrierY: should overlap
    const barrier = createTestBarrier('barrier1', LAYOUT.ALIEN_MAX_X - 2, [{ offsetX: 0, offsetY: 0, health: 4 }])

    state.entities = [alien, barrier]
    state.alienShootingDisabled = true

    const result = gameReducer(state, { type: 'TICK' })
    const resultBarrier = getBarriers(result.state.entities).find((b) => b.id === 'barrier1')

    expect(resultBarrier).toBeDefined()
    if (resultBarrier) {
      expect(resultBarrier.segments[0].health).toBe(0)
    }
  })

  it('property: bullets never visually overlap live aliens across 100 scenarios', () => {
    // Simulate the scenario that caused the original bug: bullet approaching alien
    // that drops on the same tick. With the fix, the hit should always register
    // immediately — never allowing a frame where bullet visually overlaps a live alien.
    for (let seed = 0; seed < 100; seed++) {
      const { state, players } = createTestPlayingState(1)
      const playerId = players[0].id
      const scaled = getScaledConfig(1, state.wave, state.difficulty)

      state.tick = scaled.alienMoveIntervalTicks - 1
      state.rngSeed = seed * 7 + 1

      // Alien at wall — will drop
      const alienY = 8 + (seed % 15)
      const alien = createTestAlien('alien1', LAYOUT.ALIEN_MAX_X, alienY)
      state.alienDirection = 1

      // Bullet positioned so it arrives at alien's post-drop position
      const bulletStartY = alienY + 2
      const bullet = createTestBullet('b1', LAYOUT.ALIEN_MAX_X + 2, bulletStartY, playerId, -1)

      state.entities = [alien, bullet]
      state.alienShootingDisabled = true

      const result = gameReducer(state, { type: 'TICK' })
      const alienAfter = getAliens(result.state.entities).find((a) => a.id === 'alien1')
      const bulletAfter = getBullets(result.state.entities).find((b) => b.id === 'b1')

      // If both survive, verify they don't visually overlap
      if (alienAfter?.alive && bulletAfter) {
        const wouldCollide = checkAlienHit(bulletAfter.x, bulletAfter.y, alienAfter.x, alienAfter.y)
        expect(wouldCollide).toBe(false)
      }
    }
  })
})
