// client-core/src/input/shotGate.ts
// Honest local shoot feedback: predicts whether the server will fire a press.
//
// Technique: client-side prediction of a server rule, for presentation only.
// The server (worker/src/game/reducer.ts, shootReducer) fires a press when the
// cooldown has elapsed, queues it if the cooldown ends within SHOT_BUFFER_TICKS
// (input buffering), and otherwise drops it. Clients used to play the shoot
// sound on every press, so presses the server dropped still went "pew". This
// gate mirrors the same rule in local wall-clock time so the sound plays now,
// plays when the buffered shot actually fires, or does not play.
//
// The gate never decides gameplay. Clients still send every press to the
// server; only the sound follows this prediction. Network jitter can make the
// prediction wrong by a tick at the edges, which costs at most one mistimed
// sound.

import type { GameConfig, GameState } from '../../../shared/types'
import { SHOT_BUFFER_TICKS } from '../../../shared/types'

export type ShotDecision = { kind: 'fire' } | { kind: 'queued'; delayMs: number } | { kind: 'dropped' }

export interface ShotGateTiming {
  cooldownMs: number
  bufferMs: number
}

export interface ShotGateState {
  /** Wall-clock time of the last shot we predict fired (or will fire), or null. */
  lastShotMs: number | null
  /** Wall-clock time a buffered shot will fire, or null if none is queued. */
  queuedAtMs: number | null
}

export const INITIAL_SHOT_GATE_STATE: ShotGateState = { lastShotMs: null, queuedAtMs: null }

/** Convert the server's tick-based cooldown into wall-clock timing. */
export function shotGateTimingFromConfig(
  config: Pick<GameConfig, 'playerCooldownTicks' | 'tickIntervalMs'>,
): ShotGateTiming {
  return {
    cooldownMs: config.playerCooldownTicks * config.tickIntervalMs,
    bufferMs: SHOT_BUFFER_TICKS * config.tickIntervalMs,
  }
}

/**
 * Pure decision step. Given the gate state, the press time and the timing,
 * return what the server will do with the press and the next gate state.
 */
export function decideShot(
  state: ShotGateState,
  nowMs: number,
  timing: ShotGateTiming,
): { decision: ShotDecision; state: ShotGateState } {
  // A queued shot whose time has passed has fired; it is now the last shot.
  const queuedAtMs = state.queuedAtMs !== null && state.queuedAtMs <= nowMs ? null : state.queuedAtMs

  if (state.lastShotMs === null || nowMs - state.lastShotMs >= timing.cooldownMs) {
    return { decision: { kind: 'fire' }, state: { lastShotMs: nowMs, queuedAtMs: null } }
  }

  const remainingMs = timing.cooldownMs - (nowMs - state.lastShotMs)
  if (remainingMs <= timing.bufferMs && queuedAtMs === null) {
    const fireAtMs = state.lastShotMs + timing.cooldownMs
    return {
      decision: { kind: 'queued', delayMs: remainingMs },
      state: { lastShotMs: fireAtMs, queuedAtMs: fireAtMs },
    }
  }

  return { decision: { kind: 'dropped' }, state: { lastShotMs: state.lastShotMs, queuedAtMs } }
}

/**
 * Stateful wrapper for frontends. `onPress` returns the decision; the caller
 * plays the sound now, schedules it after `delayMs`, or stays silent.
 * Call `reset()` when the local player dies or a new game starts.
 */
export function createShotGate(getTiming: () => ShotGateTiming): {
  onPress: (nowMs: number) => ShotDecision
  reset: () => void
} {
  let state: ShotGateState = INITIAL_SHOT_GATE_STATE
  return {
    onPress(nowMs) {
      const result = decideShot(state, nowMs, getTiming())
      state = result.state
      return result.decision
    },
    reset() {
      state = INITIAL_SHOT_GATE_STATE
    },
  }
}

/**
 * The server accepts shots only while the game is playing and the shooter is
 * alive (worker/src/GameRoom.ts 'shoot' case and shootReducer). Frontends use
 * this to stay silent for presses the server will ignore outright.
 */
export function canLocalPlayerShoot(
  state: Pick<GameState, 'status' | 'players' | 'paused'> | null | undefined,
  playerId: string | null | undefined,
): boolean {
  if (!state || !playerId || state.status !== 'playing' || state.paused) return false
  return state.players[playerId]?.alive === true
}
