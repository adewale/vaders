// worker/src/GameRoom.ts
// GameRoom Durable Object with WebSocket Hibernation for cost-efficient real-time game state

import { DurableObject } from 'cloudflare:workers'
import type {
  GameState,
  Player,
  BarrierEntity,
  DifficultyConfig,
  ServerMessage,
  CompactSync,
  SyncOptions,
  ClientMessage,
  PlayerSlot,
  ErrorCode,
  InputState,
  Ending,
} from '../../shared/types'
import {
  HITBOX,
  REFUSED_CLOSE_CODE,
  RECONNECT_CLOSE_CODE,
  LEAVE_CLOSE_CODE,
  WIPE_TIMING,
  PLAYER_COLORS,
  BARRIER_SHAPE_COLS,
  COUNTDOWN_SECONDS,
  DEFAULT_DIFFICULTY,
  createBarrierSegments,
  validateDifficultyConfig,
} from '../../shared/types'
import { createTeamStats, isTeamGame } from '../../shared/team'
import { compactSync, packSync } from '../../shared/sync'
import { getScaledConfig, getPlayerSpawnX } from './game/scaling'
import { gameReducer, type GameAction } from './game/reducer'

/**
 * Per-request debug tracing for the WebSocket hot path.
 *
 * Off by default — previously every ws message / join / broadcast wrote a
 * `console.log(...)` line, so production Logpush was flooded with per-message
 * breadcrumbs that weren't structured wide events and carried no useful
 * signal once the feature they debugged was stable. Flip this to `true`
 * locally to turn the breadcrumbs back on. Kept deliberately simple (no env
 * plumbing) so enabling it is a one-line diff, and tree-shaking drops the
 * callsites entirely when false.
 */
const DEBUG_TRACE = false

function debugLog(tag: string, data: Record<string, unknown>): void {
  if (!DEBUG_TRACE) return
  console.log(tag, data)
}
import { createDefaultGameState, migrateGameState } from '../../shared/state-defaults'
import type { Env, MatchmakerStub } from './env'
import type { MatchmakerLogContext } from './Matchmaker'
import { logEvent } from './logger'
import { type MatchRecord, recordTick, startRecord } from './matchRecord'

export type { Env }

/**
 * Header used by the Worker entry to propagate a per-request ID into the DO
 * so wide-event logs can be stitched across the Worker→DO hop. Must match
 * the constant in index.ts.
 */
const REQUEST_ID_HEADER = 'x-vaders-request-id'
const REGION_HEADER = 'x-vaders-region'

/** Extract the originating edge region (colo) threaded from the Worker entry on
 *  the WS-upgrade request, if present. */
function getRegion(request?: Request): string | undefined {
  return request?.headers.get(REGION_HEADER) ?? undefined
}

/**
 * Extract the requestId from the inbound request header, or generate one if
 * absent. Generating a fresh UUID is the right fallback for WebSocket
 * messages that arrive AFTER the initial upgrade (the DO may have hibernated
 * and the original request is long gone); it's also the right fallback for
 * direct internal DO fetches in tests.
 */
function getRequestId(request?: Request): string {
  if (request) {
    const fromHeader = request.headers.get(REQUEST_ID_HEADER)
    if (fromHeader) return fromHeader
  }
  return crypto.randomUUID()
}

// WebSocket attachment for player session data. Attachments survive
// hibernation while the WebSocket remains connected and are intentionally
// small (<2KB Cloudflare limit).
interface WebSocketAttachment extends SyncOptions {
  playerId?: string
  acceptedAt?: number
}

function playerAttachment(playerId: string, msg: SyncOptions): WebSocketAttachment {
  return {
    playerId,
    compactSync: msg.compactSync === true ? true : undefined,
    packedSync: msg.packedSync === 1 ? 1 : undefined,
  }
}

// Rate limiting constants
const RATE_LIMIT_WINDOW_MS = 1000
const RATE_LIMIT_MAX_MESSAGES = 60
const UNAUTHENTICATED_SOCKET_TIMEOUT_MS = 5000

// App-level heartbeat. The client sends exactly JSON.stringify({type:'ping'}).
// The runtime auto-responds with the pong below WITHOUT waking the DO, so idle
// lobbies hibernate through keepalives (Cloudflare: "Ping/pong handling does
// not interrupt hibernation"). serverTime is omitted — no client reads it.
const PING_REQUEST_BODY = JSON.stringify({ type: 'ping' })
const PONG_RESPONSE_BODY = JSON.stringify({ type: 'pong' })
// Liveness window mirroring the client watchdog (PING_INTERVAL + PONG_TIMEOUT).
const HEARTBEAT_LIVENESS_MS = 35000
const REJOIN_GRACE_MS = 80_000 // same window as the 2,400-tick heartbeat reap
const CLEANUP_DELAY_MS = 5 * 60 * 1000
const CHECKPOINT_TICKS = 15 // at most 14 uncheckpointed ticks (under half a second)
const ACTIVE = new Set<GameState['status']>(['playing', 'wipe_exit', 'wipe_hold', 'wipe_reveal'])

function canReserveSeat(game: GameState): boolean {
  return ACTIVE.has(game.status) || (game.status === 'game_over' && (game.mode === 'coop' || !!game.teamStats))
}

/** A match with ticks to run. A paused one keeps its place but runs none. */
function running(game: GameState): boolean {
  return ACTIVE.has(game.status) && !game.paused
}

/** Teammates play on, so only a match that began alone can stop. */
function canPause(game: GameState): boolean {
  return ACTIVE.has(game.status) && !isTeamGame(game)
}

function lobbyPlayer(id: string, name: string, slot: PlayerSlot, x: number): Player {
  return {
    id,
    name,
    slot,
    x,
    color: PLAYER_COLORS[slot],
    lastShotTick: 0,
    alive: true,
    lives: 5,
    respawnAtTick: null,
    invulnerableUntilTick: null,
    kills: 0,
    inputState: { left: false, right: false },
    lastActiveTick: 0,
  }
}

// alarm() error boundary: a faulting alarm is caught and re-armed deliberately
// (backed off) rather than left to Cloudflare's blind retry. After this many
// consecutive failures the room gives up and ends the game (bounded failure).
const ALARM_ERROR_BACKOFF_MS = 1000
const ALARM_MAX_CONSECUTIVE_ERRORS = 10

// A timer in memory paces the game. An alarm every few seconds restarts it if
// the room was evicted. Alarms cannot pace it: each one is a storage write, and
// in production they stretched a 33ms tick to about 80ms (2026-12-22).
const WATCHDOG_MS = 5000
const TIMER_LOST_MS = 1000

// Per-connection rate limiting state (not serialized into attachment — lives in memory only)
interface RateLimitState {
  count: number
  windowStart: number
}

/**
 * Type guard: validates that a parsed JSON value is a non-null object
 * with a string `type` field, suitable for use as a ClientMessage.
 */
function isValidClientMessage(msg: unknown): msg is { type: string; [key: string]: unknown } {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    !Array.isArray(msg) &&
    typeof (msg as Record<string, unknown>).type === 'string'
  )
}

/**
 * Validates that a room code matches the expected format: exactly 6 uppercase alphanumeric characters.
 */
function isValidRoomCode(code: unknown): code is string {
  return typeof code === 'string' && /^[A-Z0-9]{6}$/.test(code)
}

/**
 * Validates that a value is a valid InputState: an object with boolean `left` and `right` properties.
 */
function isValidInputState(held: unknown): held is InputState {
  return (
    typeof held === 'object' &&
    held !== null &&
    typeof (held as Record<string, unknown>).left === 'boolean' &&
    typeof (held as Record<string, unknown>).right === 'boolean'
  )
}

/**
 * Validates that a value is a valid move direction: exactly 'left' or 'right'.
 */
function isValidMoveDirection(direction: unknown): direction is 'left' | 'right' {
  return direction === 'left' || direction === 'right'
}

/**
 * GameRoom Durable Object
 *
 * Uses Hibernatable WebSockets API for cost-efficient connections.
 * An idle room sleeps while its WebSocket connections stay open, waking only
 * when messages arrive or alarms fire. A running match stays in memory.
 *
 * Key patterns from Cloudflare skill:
 * - WebSocket hibernation: ctx.acceptWebSocket() + webSocketMessage()
 * - A timer for game ticks, with an alarm to restart it after an eviction
 * - SQLite storage for structured data
 * - blockConcurrencyWhile() for state loading
 */
export class GameRoom extends DurableObject<Env> {
  private game: GameState | null = null
  private inputQueue: GameAction[] = []
  private rateLimits: Map<WebSocket, RateLimitState> = new Map()
  // Current request's correlation id — set by each entry point (fetch, ws
  // message, ws close, alarm) so logEvent() calls reached from within share
  // a stable requestId. This is a "contextual" field rather than passing
  // requestId through every private method signature, which would be noisy.
  private currentRequestId: string | null = null
  // Originating edge region (colo), threaded in on the WS-upgrade request and
  // reused for subsequent ws-message / alarm logs from this DO instance. The
  // DO runs in its own isolate, so this is the only way its logs can carry the
  // user's region — the Worker-isolate global the logger used to read is never
  // visible here.
  private currentRegion: string | null = null
  // Wave-by-wave record of the running match. In memory only: a room evicted
  // in the middle of a match logs its ending without the breakdown.
  private record: MatchRecord | null = null
  private pausedAt = 0
  private tickTimer: ReturnType<typeof setTimeout> | null = null
  private nextTickAt = 0
  // Consecutive tick or alarm failures (in-memory; resets on success or eviction).
  private alarmErrorCount = 0

  /**
   * Emit a wide-event log line with the room-scoped envelope: roomCode,
   * requestId, region, and whatever caller-supplied fields. All meaningful
   * state changes inside the DO should go through this so logs are consistent.
   */
  private log(eventName: string, data: Record<string, unknown> = {}): void {
    logEvent(eventName, {
      roomCode: this.game?.roomCode,
      requestId: this.currentRequestId ?? undefined,
      region: this.currentRegion ?? undefined,
      ...data,
    })
  }

  /** Correlation context for RPC calls into the Matchmaker. */
  private logContext(): MatchmakerLogContext {
    return { requestId: this.currentRequestId ?? undefined, region: this.currentRegion ?? undefined }
  }

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)

    // Auto-respond to the app-level heartbeat in the runtime so idle lobbies
    // stay hibernated through pings instead of waking the DO every 30s per
    // connection. Re-set on every constructor run (i.e. every wake/eviction).
    if (typeof WebSocketRequestResponsePair !== 'undefined') {
      ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING_REQUEST_BODY, PONG_RESPONSE_BODY))
    }

    // Load state from SQLite on wake (hibernation-aware)
    ctx.blockConcurrencyWhile(async () => {
      // Initialize SQLite schema if needed
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS game_state (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          data TEXT NOT NULL,
          next_entity_id INTEGER NOT NULL DEFAULT 1
        );
        CREATE TABLE IF NOT EXISTS rejoin_sessions (
          token TEXT PRIMARY KEY,
          player_id TEXT NOT NULL,
          expires_at INTEGER NOT NULL
        )
      `)

      // Load existing state if any
      const rows = this.ctx.storage.sql
        .exec<{ data: string; next_entity_id: number }>('SELECT data, next_entity_id FROM game_state WHERE id = 1')
        .toArray()

      if (rows.length > 0) {
        // Migrate persisted state to fill any missing fields with defaults
        const persisted = JSON.parse(rows[0].data) as Partial<GameState> & { roomCode: string }
        // Backward compat: older persisted states kept the entity-id counter
        // in the SQLite column rather than in GameState. Adopt the column
        // value so rehydrated rooms keep generating non-colliding ids.
        if (persisted.nextEntityId === undefined) {
          persisted.nextEntityId = rows[0].next_entity_id
        }
        this.game = migrateGameState(persisted)

        // --- Phantom-player reconciliation (Option A) ---
        // After a DO eviction or hibernation wake, state.players is
        // rehydrated from SQL but the WebSockets that created those
        // entries may not be attached. Cross-check against
        // ctx.getWebSockets() and prune missing players outside grace. Without this, phantoms persist across DO lifecycle
        // events and block countdown forever — reproduced in production
        // as room XPJZ7K (2026-04-13). See state-machine.pbt.test.ts
        // "phantom players" section for the characterisation + regression
        // guards.
        const live = new Set<string>()
        for (const ws of this.ctx.getWebSockets()) {
          const a = ws.deserializeAttachment() as WebSocketAttachment | null
          if (a?.playerId) live.add(a.playerId)
        }
        // Only intentional, time-limited reservations survive a missing socket.
        // A lobby has no reservations and cannot accumulate phantom ready votes.
        const now = Date.now()
        const game = this.game
        const phantoms = Object.keys(game.players).filter(
          (id) => !live.has(id) && !(canReserveSeat(game) && (game.players[id].rejoinUntil ?? 0) > now),
        )
        if (phantoms.length > 0) {
          for (const id of phantoms) {
            this.game = gameReducer(this.game, { type: 'PLAYER_LEAVE', playerId: id }).state
          }
          // If countdown was in-flight and the threshold no longer holds,
          // reset to waiting so a fresh ready flow can begin.
          if (this.game.status === 'countdown' && Object.keys(this.game.players).length < 2) {
            this.game.status = 'waiting'
            this.game.countdownRemaining = null
          }
          const remaining = Object.keys(this.game.players).length
          if (!remaining && ACTIVE.has(this.game.status)) {
            this.endGame('defeat', 'abandoned')
          } else {
            if (this.returnToLobbyIfReady()) this.broadcastState()
            this.persistState()
            if (!remaining) await this.scheduleWakeNoLaterThan(now + CLEANUP_DELAY_MS)
            if (this.game.status === 'waiting' && remaining >= 2 && remaining === this.game.readyPlayerIds.length) {
              await this.startCountdown()
            } else {
              this.refreshRegistry()
            }
          }
          logEvent('reconcile_prune_phantoms', {
            roomCode: this.game.roomCode,
            pruned: phantoms,
            kept: [...live],
            remainingPlayers: Object.keys(this.game.players).length,
            prunedCount: phantoms.length,
          })
        }
        this.scheduleTick() // A match woken by a message need not wait for the watchdog.
      }
    })
  }

  private generateEntityId(): string {
    // Counter lives in GameState (not instance state) so the reducer can
    // also generate ids — see specs/difficulty-tuning-spec.md §3.4.
    if (!this.game) throw new Error('generateEntityId called before game state initialized')
    return `e_${this.game.nextEntityId++}`
  }

  private persistState() {
    if (!this.game) return
    // The next_entity_id column is retained for backward compat (older rows
    // are read in the constructor); state.nextEntityId is the source of truth.
    this.ctx.storage.sql.exec(
      `INSERT OR REPLACE INTO game_state (id, data, next_entity_id) VALUES (1, ?, ?)`,
      JSON.stringify(this.game),
      this.game.nextEntityId,
    )
  }

  private createInitialState(roomCode: string): GameState {
    return createDefaultGameState(roomCode)
  }

  private createRejoinToken(playerId: string): string {
    const token = crypto.randomUUID()
    const expiresAt = Date.now() + 24 * 60 * 60 * 1000
    this.ctx.storage.sql.exec(
      'INSERT OR REPLACE INTO rejoin_sessions (token, player_id, expires_at) VALUES (?, ?, ?)',
      token,
      playerId,
      expiresAt,
    )
    return token
  }

  private consumeValidRejoinToken(token: string): string | null {
    const rows = this.ctx.storage.sql
      .exec<{ player_id: string; expires_at: number }>(
        'SELECT player_id, expires_at FROM rejoin_sessions WHERE token = ?',
        token,
      )
      .toArray()
    if (rows.length === 0) return null
    const session = rows[0]
    if (session.expires_at <= Date.now()) {
      this.ctx.storage.sql.exec('DELETE FROM rejoin_sessions WHERE token = ?', token)
      return null
    }
    return session.player_id
  }

  /**
   * Schedule a wake no later than `when`, without clobbering a sooner pending
   * alarm. A Durable Object has a SINGLE alarm and setAlarm() overwrites it —
   * the countdown (1s), match watchdog (5s), cleanup (5min), and the
   * unauthenticated-socket timeout (5s) all share it. Soft deadlines must
   * never push out a sooner hard-cadence alarm (notably the countdown), or it
   * freezes until the later alarm fires. This is Cloudflare's documented
   * "Multiple Events (Single Alarm)" pattern: min-merge via getAlarm().
   */
  private async scheduleWakeNoLaterThan(when: number): Promise<void> {
    const current = await this.ctx.storage.getAlarm()
    if (current === null || current === undefined || when < current) {
      await this.ctx.storage.setAlarm(when)
    }
  }

  private async ensureUnauthenticatedSocketAlarm() {
    const hasUnauthenticatedSocket = this.ctx.getWebSockets().some((ws) => {
      const attachment = ws.deserializeAttachment() as WebSocketAttachment | null
      return !attachment?.playerId
    })
    if (!hasUnauthenticatedSocket) return
    // Min-merge: a reconnect mid-match must not push the pending game-tick
    // alarm out to +5s (which froze the room). closeStaleUnauthenticatedSockets
    // runs at the top of every alarm() anyway, so a sooner tick alarm still
    // reaps the unauthenticated socket promptly.
    await this.scheduleWakeNoLaterThan(Date.now() + UNAUTHENTICATED_SOCKET_TIMEOUT_MS)
  }

  private closeStaleUnauthenticatedSockets(now = Date.now()): number {
    let closed = 0
    for (const ws of this.ctx.getWebSockets()) {
      const attachment = ws.deserializeAttachment() as WebSocketAttachment | null
      if (attachment?.playerId) continue
      const acceptedAt = attachment?.acceptedAt ?? now
      if (now - acceptedAt >= UNAUTHENTICATED_SOCKET_TIMEOUT_MS) {
        try {
          ws.close(1008, 'Join timeout')
          closed++
        } catch {}
      }
    }
    return closed
  }

  /**
   * HTTP fetch handler for non-WebSocket requests
   */
  async fetch(request: Request): Promise<Response> {
    // Capture the per-request id + region (threaded from Worker entry via
    // headers) so any logEvent() call reached during this fetch carries them.
    // The WS upgrade carries the region; keep the prior value for header-less
    // internal fetches so a DO instance remembers its connections' region.
    this.currentRequestId = getRequestId(request)
    this.currentRegion = getRegion(request) ?? this.currentRegion
    const url = new URL(request.url)

    // POST /init - Initialize room with code
    if (url.pathname === '/init' && request.method === 'POST') {
      if (this.game !== null) {
        return new Response('Already initialized', { status: 409 })
      }
      let body: unknown
      try {
        body = await request.json()
      } catch {
        return new Response('Invalid JSON body', { status: 400 })
      }
      const roomCode = (body as Record<string, unknown>)?.roomCode
      if (!isValidRoomCode(roomCode)) {
        return new Response('Invalid room code format (expected 6 uppercase alphanumeric characters)', { status: 400 })
      }
      this.game = this.createInitialState(roomCode)
      this.persistState()
      // Also expire rooms abandoned before the first socket upgrade.
      await this.scheduleWakeNoLaterThan(Date.now() + CLEANUP_DELAY_MS)
      return new Response('OK')
    }

    // WebSocket upgrade - use Hibernatable WebSockets API
    if (request.headers.get('Upgrade') === 'websocket') {
      if (!this.game) {
        return this.refuse('invalid_room', 'Room not initialized')
      }
      if (this.game.status === 'playing' && !url.searchParams.has('rejoin')) {
        return this.refuse('game_in_progress', 'Game in progress')
      }
      if (Object.keys(this.game.players).length >= 4 && !url.searchParams.has('rejoin')) {
        return this.refuse('room_full', 'Room is full')
      }

      // Create WebSocket pair and accept with hibernation
      const pair = new WebSocketPair()

      // Accept WebSocket with hibernation support (DO can sleep while connection stays open)
      // Attachment stores player session data that survives hibernation
      this.ctx.acceptWebSocket(pair[1])
      pair[1].serializeAttachment({ acceptedAt: Date.now() } satisfies WebSocketAttachment)
      await this.ensureUnauthenticatedSocketAlarm()

      return new Response(null, { status: 101, webSocket: pair[0] })
    }

    // GET /info - Room status
    if (url.pathname === '/info') {
      if (!this.game) {
        return new Response(JSON.stringify({ error: 'Room not initialized' }), { status: 404 })
      }
      return new Response(
        JSON.stringify({
          roomCode: this.game.roomCode,
          playerCount: Object.keys(this.game.players).length,
          status: this.game.status,
        }),
        { headers: { 'Content-Type': 'application/json' } },
      )
    }

    return new Response('Not Found', { status: 404 })
  }

  /**
   * Hibernatable WebSocket message handler
   * Called when any connected WebSocket receives a message, waking the DO if hibernating
   */
  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    // Each incoming WS message is effectively a fresh "request" — after
    // hibernation the original HTTP upgrade's requestId is long gone, so we
    // mint a new one per message to correlate this message's events.
    this.currentRequestId = getRequestId()

    if (!this.game) return

    // --- Rate limiting ---
    const now = Date.now()
    let rl = this.rateLimits.get(ws)
    if (!rl) {
      rl = { count: 0, windowStart: now }
      this.rateLimits.set(ws, rl)
    }
    // Reset window if elapsed
    if (now - rl.windowStart >= RATE_LIMIT_WINDOW_MS) {
      rl.count = 0
      rl.windowStart = now
    }
    rl.count++
    if (rl.count > RATE_LIMIT_MAX_MESSAGES) {
      // Only send an error on the first exceeded message to avoid amplification
      if (rl.count === RATE_LIMIT_MAX_MESSAGES + 1) {
        this.sendError(ws, 'rate_limited', 'Too many messages, slow down')
      }
      return
    }

    try {
      const parsed: unknown = JSON.parse(message as string)

      // --- Validate message shape ---
      if (!isValidClientMessage(parsed)) {
        this.sendError(ws, 'invalid_message', 'Message must be an object with a string "type" field')
        return
      }

      const msg = parsed as ClientMessage
      const attachment = ws.deserializeAttachment() as WebSocketAttachment | null
      const playerId = attachment?.playerId

      // Heartbeat bump (Option B): any inbound message proves the WS is
      // alive. Refresh lastActiveTick so the reap-stale-players check in
      // tick() knows this player is still reachable. Ping messages are
      // included — that's the whole point of the 30s ping interval.
      if (playerId && this.game.players[playerId]) {
        this.game.players[playerId].lastActiveTick = this.game.tick
      }

      // Diagnostic logging for multiplayer debugging
      debugLog('[WS] Message', {
        type: msg.type,
        hasAttachment: !!attachment,
        playerId: playerId ?? 'NULL',
        playerExists: playerId ? !!this.game.players[playerId] : false,
        gameStatus: this.game.status,
        playerCount: Object.keys(this.game.players).length,
      })

      // Clients that predate pausing come back from a lost connection without
      // knowing the match is held. Any sign of play carries it on.
      if (
        this.game.paused &&
        playerId &&
        this.game.players[playerId] &&
        (msg.type === 'shoot' || msg.type === 'move' || (msg.type === 'input' && (msg.held?.left || msg.held?.right)))
      ) {
        this.setPaused(false)
      }

      switch (msg.type) {
        case 'rejoin': {
          if (attachment?.playerId) {
            this.sendError(ws, 'already_joined', 'Already in room')
            return
          }
          const rawToken = parsed.token
          if (typeof rawToken !== 'string' || rawToken.length === 0) {
            this.sendError(ws, 'invalid_rejoin', 'Invalid rejoin token')
            return
          }
          const rejoinPlayerId = this.consumeValidRejoinToken(rawToken)
          const player = rejoinPlayerId && this.game.players[rejoinPlayerId]
          if (!rejoinPlayerId || !player || (player.rejoinUntil != null && player.rejoinUntil <= Date.now())) {
            this.sendError(ws, 'invalid_rejoin', 'Invalid or expired rejoin token')
            return
          }
          // A late close from a replaced socket must not remove the new seat.
          for (const prior of this.ctx.getWebSockets()) {
            if (
              prior !== ws &&
              (prior.deserializeAttachment() as WebSocketAttachment | null)?.playerId === rejoinPlayerId
            ) {
              prior.serializeAttachment(null)
              try {
                prior.close(1000, 'Reconnected')
              } catch {}
            }
          }
          player.lastActiveTick = this.game.tick
          player.rejoinUntil = undefined
          this.clearInput(player)
          this.persistState()
          ws.serializeAttachment(playerAttachment(rejoinPlayerId, msg))
          ws.send(
            JSON.stringify({
              type: 'sync',
              state: this.game,
              playerId: rejoinPlayerId,
              rejoinToken: rawToken,
              config: this.game.config,
            }),
          )
          this.broadcastState()
          this.log('room_rejoin', { playerId: rejoinPlayerId })
          return
        }

        case 'join': {
          // Prevent duplicate joins
          if (attachment?.playerId) {
            this.sendError(ws, 'already_joined', 'Already in room')
            return
          }

          // Reject joins outside the `waiting` state. Previously only
          // `countdown` was checked, so a WS that bypassed the upgrade
          // guard (e.g. hibernation wake against a `playing` / `wipe_*`
          // / `game_over` room) could inject a brand-new player
          // mid-match. The PBT harness caught this as a HIGH-severity
          // bug; see worker/src/state-machine.pbt.test.ts "late-join
          // attempt during playing IS allowed".
          if (this.game.status === 'countdown') {
            this.sendError(ws, 'countdown_in_progress', 'Game starting, try again')
            return
          }
          if (this.game.status !== 'waiting') {
            this.sendError(ws, 'game_in_progress', 'Game already in progress')
            return
          }
          if (Object.keys(this.game.players).length >= 4) {
            this.sendError(ws, 'room_full', 'Room is full')
            return
          }

          // Validate player name
          const rawName = parsed.name
          const playerName = typeof rawName === 'string' ? rawName.slice(0, 12) : 'Player'

          const slot = this.getNextSlot()
          const playerCount = Object.keys(this.game.players).length + 1
          const x = getPlayerSpawnX(slot, playerCount, this.game.config.width)
          const player = lobbyPlayer(crypto.randomUUID(), playerName, slot, x)

          this.game.players[player.id] = player
          this.game.mode = Object.keys(this.game.players).length === 1 ? 'solo' : 'coop'

          // Store playerId in WebSocket attachment (survives hibernation)
          ws.serializeAttachment(playerAttachment(player.id, msg))
          debugLog('[JOIN] Attachment set', {
            playerId: player.id,
            name: player.name,
            slot: player.slot,
            totalPlayers: Object.keys(this.game.players).length,
          })

          const rejoinToken = this.createRejoinToken(player.id)

          // Send initial sync with playerId, rejoin token, and config (only on join)
          ws.send(
            JSON.stringify({
              type: 'sync',
              state: this.game,
              playerId: player.id,
              rejoinToken,
              config: this.game.config,
            }),
          )
          this.broadcast({ type: 'event', name: 'player_joined', data: { player } })
          this.broadcastState()
          this.persistState()
          this.refreshRegistry()

          // Wide event: a new player joined the room. One log line per join.
          this.log('room_join', {
            playerId: player.id,
            playerName: player.name,
            slot: player.slot,
            totalPlayers: Object.keys(this.game.players).length,
          })
          break
        }

        case 'start_solo': {
          // Only start a solo game from the `waiting` state. Without this
          // guard, `start_solo` was bypassing the reducer's TRANSITIONS
          // table — a player could issue it from `game_over` (or any
          // other status) and call startGame() directly, silently
          // resetting the wipe phase + alien formation without passing
          // through the documented state machine. MEDIUM-severity PBT
          // finding; see state-machine.pbt.test.ts.
          if (this.game.status !== 'waiting') return
          if (Object.keys(this.game.players).length === 1 && playerId) {
            this.game.mode = 'solo'
            this.game.maxLives = 3
            this.game.lives = 3
            await this.startGame()
          }
          break
        }

        case 'forfeit': {
          // A legacy client or accidental single key press must never end a team's match.
          if ((this.game.mode === 'coop' || this.game.teamStats) && msg.confirmTeam !== true) break
          if (playerId && this.game.players[playerId] && ACTIVE.has(this.game.status)) {
            this.endGame('defeat', 'forfeit')
          }
          break
        }

        case 'rematch': {
          if (
            !playerId ||
            !this.game.players[playerId] ||
            this.game.status !== 'game_over' ||
            !canReserveSeat(this.game) ||
            typeof msg.want !== 'boolean'
          )
            break
          const votes = this.game.readyPlayerIds
          if (votes.includes(playerId) === msg.want) break
          this.game.readyPlayerIds = msg.want ? [...votes, playerId] : votes.filter((id) => id !== playerId)
          if (this.returnToLobbyIfReady()) this.refreshRegistry()
          this.persistState()
          this.broadcastState()
          break
        }

        case 'ready': {
          // Ready is only meaningful in the lobby. Without this guard the
          // handler bypassed the state machine: a scripted client could send
          // `ready` mid-match and, once every live player's id was collected,
          // checkStartConditions() would fire a countdown from `playing` and
          // startGame() would wipe the live match. See state-machine.pbt and
          // GameRoom.test "ignores ready during active play".
          if (this.game.status !== 'waiting') break
          if (playerId && this.game.players[playerId] && !this.game.readyPlayerIds.includes(playerId)) {
            this.game.readyPlayerIds.push(playerId)
            debugLog('[READY]', {
              playerId,
              readyCount: this.game.readyPlayerIds.length,
              totalPlayers: Object.keys(this.game.players).length,
            })
            this.broadcast({ type: 'event', name: 'player_ready', data: { playerId } })
            this.broadcastState()
            this.persistState()

            // Wide event: a player readied up. Fires once per ready, not on
            // duplicate ready attempts (guarded by !includes above).
            this.log('player_ready', {
              playerId,
              readyCount: this.game.readyPlayerIds.length,
              totalPlayers: Object.keys(this.game.players).length,
            })

            await this.checkStartConditions()
          }
          break
        }

        case 'unready': {
          // Unready only matters in the lobby (`waiting`) or to cancel a
          // pending `countdown`. Ignore it during active play / game_over so
          // it can't churn state or broadcasts outside the lobby flow.
          if (this.game.status !== 'waiting' && this.game.status !== 'countdown') break
          if (playerId && this.game.players[playerId]) {
            const wasReady = this.game.readyPlayerIds.includes(playerId)
            this.game.readyPlayerIds = this.game.readyPlayerIds.filter((id) => id !== playerId)
            this.broadcast({ type: 'event', name: 'player_unready', data: { playerId } })
            this.broadcastState()

            if (wasReady && this.game.status === 'countdown') {
              await this.cancelCountdown('Player unreadied')
            } else {
              this.persistState()
            }
          }
          break
        }

        case 'input': {
          if (!isValidInputState(msg.held)) break
          const inputAccepted = !!(playerId && this.game.players[playerId])
          if (!inputAccepted) {
            debugLog('[INPUT] DROPPED', {
              playerId: playerId ?? 'NULL',
              reason: !playerId ? 'no playerId' : 'player not found',
            })
          }
          if (inputAccepted) {
            this.inputQueue.push({ type: 'PLAYER_INPUT', playerId, input: msg.held })
            // No tick is coming to apply it.
            if (this.game.paused) {
              this.settleKeys()
              this.persistState()
              this.broadcastState()
            }
          }
          break
        }

        case 'move': {
          // Discrete movement - one step per message (for terminals without key release events)
          if (!isValidMoveDirection(msg.direction)) break
          const moveAccepted = !!(
            playerId &&
            this.game.players[playerId] &&
            (this.game.status === 'playing' || this.game.status === 'countdown')
          )
          if (!moveAccepted) {
            debugLog('[MOVE] DROPPED', {
              playerId: playerId ?? 'NULL',
              playerExists: playerId ? !!this.game.players[playerId] : false,
              status: this.game.status,
              direction: msg.direction,
            })
          }
          if (moveAccepted) {
            this.inputQueue.push({ type: 'PLAYER_MOVE', playerId, direction: msg.direction })
          }
          break
        }

        case 'pause': {
          if (playerId && this.game.players[playerId] && typeof msg.on === 'boolean') this.setPaused(msg.on)
          break
        }

        case 'shoot': {
          const shootAccepted = !!(playerId && this.game.players[playerId] && this.game.status === 'playing')
          if (!shootAccepted) {
            debugLog('[SHOOT] DROPPED', {
              playerId: playerId ?? 'NULL',
              playerExists: playerId ? !!this.game.players[playerId] : false,
              status: this.game.status,
            })
          }
          if (shootAccepted) {
            this.inputQueue.push({ type: 'PLAYER_SHOOT', playerId })
          }
          break
        }

        case 'ping': {
          ws.send(JSON.stringify({ type: 'pong', serverTime: Date.now() }))
          break
        }
      }
    } catch (_err) {
      this.sendError(ws, 'invalid_message', 'Failed to parse message')
    }
  }

  private clearInput(player: Player) {
    player.inputState = { left: false, right: false }
    player.shotQueuedTick = null
    this.inputQueue = this.inputQueue.filter((action) => !('playerId' in action && action.playerId === player.id))
  }

  /**
   * Hibernatable WebSocket close handler
   */
  async webSocketClose(ws: WebSocket, code: number, _reason: string, wasClean: boolean) {
    // Fresh requestId for this hibernation-wake event so its log correlates.
    this.currentRequestId = getRequestId()

    // Finish the close handshake on runtimes that leave the server end open.
    // Without this the browser can sit in CLOSING until its own timeout.
    try {
      ws.close()
    } catch {
      // The transport was already lost.
    }

    // Clean up rate limit state for this connection
    this.rateLimits.delete(ws)

    const attachment = ws.deserializeAttachment() as WebSocketAttachment | null
    const playerId = attachment?.playerId

    if (playerId && this.game?.players[playerId]) {
      const player = this.game.players[playerId]
      this.clearInput(player)
      if (code !== LEAVE_CLOSE_CODE && (!wasClean || code === RECONNECT_CLOSE_CODE) && canReserveSeat(this.game)) {
        // Disconnects keep their player slot for rejoin. Clear held
        // input so a dropped client cannot keep drifting/shooting by stale state.
        player.rejoinUntil ??= Date.now() + REJOIN_GRACE_MS
        if (this.game.status === 'game_over') {
          // A disconnected voter must see the results again before returning to a lobby.
          this.game.readyPlayerIds = this.game.readyPlayerIds.filter((id) => id !== playerId)
          this.fireAndForget('expire_reserved_seat', this.scheduleWakeNoLaterThan(player.rejoinUntil))
        } else if (canPause(this.game)) {
          // Nobody else is playing. Hold the match until this player is back.
          this.setPaused(true)
          this.fireAndForget('expire_reserved_seat', this.scheduleWakeNoLaterThan(player.rejoinUntil))
        }
        this.persistState()
        this.broadcastState()
        this.log('room_disconnect_grace', {
          playerId,
          closeCode: code,
          wasClean,
        })
        return
      }

      // Re-evaluate readiness using the remaining roster.
      await this.removePlayer(playerId)
      this.broadcastState()

      // Wide event: a player left the room. Fires exactly once per close.
      this.log('room_leave', {
        playerId,
        remainingPlayers: Object.keys(this.game?.players ?? {}).length,
        closeCode: code,
        wasClean,
      })
    }
  }

  /**
   * Hibernatable WebSocket error handler
   */
  async webSocketError(ws: WebSocket, _error: unknown) {
    // Treat errors same as close
    await this.webSocketClose(ws, 1006, 'Error', false)
  }

  private getNextSlot(): PlayerSlot {
    const usedSlots = new Set(Object.values(this.game!.players).map((p) => p.slot))
    for (const slot of [1, 2, 3, 4] as const) {
      if (!usedSlots.has(slot)) return slot
    }
    return 1
  }

  private async checkStartConditions() {
    if (!this.game) return
    // Defense in depth: a coop countdown may only be kicked off from the
    // lobby. Mirrors the status guard on the `ready` handler so no caller can
    // start a countdown (and thus a match-resetting startGame) mid-game.
    if (this.game.status !== 'waiting') return
    const playerCount = Object.keys(this.game.players).length
    const readyCount = this.game.readyPlayerIds.length
    const willStart = playerCount >= 2 && readyCount === playerCount
    // One wide event per evaluation so the countdown decision is
    // queryable in Logpush. Useful when a user reports "we both readied
    // and nothing happened" — the log tells you whether the server saw
    // the ready, how many it counted, and whether it believed the
    // threshold was met.
    this.log('check_start_conditions', {
      playerCount,
      readyCount,
      willStart,
      reason: willStart ? 'all-players-ready' : playerCount < 2 ? 'too-few-players' : 'not-all-ready',
    })
    debugLog('[CHECK_START]', { playerCount, readyCount, willStart })

    if (willStart) {
      await this.startCountdown()
    }
  }

  private async startCountdown() {
    if (!this.game) return
    debugLog('[COUNTDOWN_START]', {
      players: Object.keys(this.game.players),
      readyPlayerIds: this.game.readyPlayerIds,
      wsCount: this.ctx.getWebSockets().length,
    })
    this.game.status = 'countdown'
    this.game.countdownRemaining = COUNTDOWN_SECONDS

    this.persistState()
    await this.ctx.storage.setAlarm(Date.now() + 1000)
    this.refreshRegistry()
    this.broadcast({ type: 'event', name: 'countdown_tick', data: { count: COUNTDOWN_SECONDS } })
    this.broadcastState()

    // Wide event: countdown began. Captures who was in the room at kickoff.
    this.log('countdown_start', {
      players: Object.keys(this.game.players),
      durationSeconds: COUNTDOWN_SECONDS,
    })
  }

  private async cancelCountdown(reason: string) {
    if (!this.game) return
    this.game.status = 'waiting'
    this.game.countdownRemaining = null
    this.persistState()
    await this.ctx.storage.deleteAlarm()
    await this.ensureUnauthenticatedSocketAlarm()
    this.refreshRegistry()
    this.broadcast({ type: 'event', name: 'countdown_cancelled', data: { reason } })
    this.broadcastState()
  }

  private matchmakerStub(): MatchmakerStub {
    return this.env.MATCHMAKER.get(this.env.MATCHMAKER.idFromName('global')) as unknown as MatchmakerStub
  }

  private async updateRoomRegistry() {
    if (!this.game) return
    const registration = await this.matchmakerStub().register(
      this.game.roomCode,
      Object.keys(this.game.players).length,
      this.game.status,
      this.logContext(),
    )
    if (registration?.ok === false) throw new Error(registration.code)
  }

  // Discovery is best-effort. Never block the next tick on another object.
  // One bounded retry reads the latest state, so an old countdown cannot
  // overwrite a subsequent cancellation during a registry outage.
  private refreshRegistry() {
    this.fireAndForget(
      'update_room_registry',
      this.updateRoomRegistry().catch(async (err) => {
        this.log('registry_retry', { message: String(err) })
        await new Promise((resolve) => setTimeout(resolve, 250))
        await this.updateRoomRegistry()
      }),
    )
  }

  private fireAndForget(label: string, task: Promise<unknown>): void {
    const guarded = task.catch((err) => {
      this.log('async_task_failed', {
        task: label,
        message: err instanceof Error ? err.message : String(err),
      })
    })
    // Extend the DO's lifetime until the background task settles. Without this,
    // an eviction between the handler returning and the task completing would
    // silently drop it — e.g. a registry update lost, reintroducing
    // matchmaker/reality drift. ctx.waitUntil is absent in some test harnesses;
    // degrade gracefully there.
    this.ctx.waitUntil?.(guarded)
  }

  /**
   * Resolve the difficulty document for a new game: the DIFFICULTY_CONFIG
   * env var (JSON string) if present and valid, otherwise DEFAULT_DIFFICULTY.
   * A bad config must never crash a room — log `difficulty_config_invalid`
   * and fall back to the shipped defaults.
   */
  private resolveDifficultyConfig(): DifficultyConfig {
    const raw = this.env.DIFFICULTY_CONFIG
    if (!raw) return structuredClone(DEFAULT_DIFFICULTY)

    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch (err) {
      this.log('difficulty_config_invalid', {
        reason: 'json_parse_failed',
        message: err instanceof Error ? err.message : String(err),
      })
      return structuredClone(DEFAULT_DIFFICULTY)
    }

    const issues = validateDifficultyConfig(parsed)
    if (issues.length > 0) {
      this.log('difficulty_config_invalid', { reason: 'validation_failed', issues })
      return structuredClone(DEFAULT_DIFFICULTY)
    }
    return parsed as DifficultyConfig
  }

  /** Results votes are separate from readiness. Preserve socket identities and tokens,
   * but start the lobby with fresh state, including when a non-voter leaves. */
  private returnToLobbyIfReady(): boolean {
    const game = this.game
    if (game?.status !== 'game_over') return false
    const roster = Object.values(game.players).sort((a, b) => a.slot - b.slot)
    if (!roster.length || roster.some((p) => p.rejoinUntil != null || !game.readyPlayerIds.includes(p.id))) return false

    const lobby = this.createInitialState(game.roomCode)
    lobby.mode = roster.length === 1 ? 'solo' : 'coop'
    for (const [i, p] of roster.entries()) {
      const x = getPlayerSpawnX(i + 1, roster.length, lobby.config.width)
      lobby.players[p.id] = lobbyPlayer(p.id, p.name, p.slot, x)
    }
    this.inputQueue = []
    this.game = lobby
    return true
  }

  private async startGame() {
    if (!this.game) return
    const playerCount = Object.keys(this.game.players).length
    // Snapshot the resolved difficulty document into state so the running
    // game is self-describing and the reducer reads it per tick.
    this.game.difficulty = this.resolveDifficultyConfig()
    this.game.mode = playerCount > 1 ? 'coop' : 'solo'
    this.game.chapter = undefined
    this.game.teamStats = playerCount > 1 ? createTeamStats() : undefined
    const scaled = getScaledConfig(playerCount, 1, this.game.difficulty)

    debugLog('[GAME_START]', {
      players: Object.entries(this.game.players).map(([id, p]) => ({ id, name: p.name, slot: p.slot })),
      wsCount: this.ctx.getWebSockets().length,
      mode: playerCount === 1 ? 'solo' : 'coop',
    })

    // Start in wipe_hold phase (skip exit for game start)
    this.game.status = 'wipe_hold'
    this.game.countdownRemaining = null
    this.game.maxLives = scaled.lives
    this.game.lives = scaled.lives
    // Reset per-match fields that earlier versions of startGame() forgot.
    // Defense-in-depth: even when the `start_solo` status guard (above)
    // prevents replay from game_over, startGame() itself should always
    // produce a clean match regardless of caller. The PBT harness caught
    // score/readyPlayerIds/wave leaking through the accidental-replay
    // path — see state-machine.pbt.test.ts "accidental replay via
    // start_solo does NOT reset …" for the characterisation.
    this.game.readyPlayerIds = []
    this.game.score = 0
    this.game.wave = 1
    this.game.alienDirection = 1
    // Assign by rank, preserving identity and color when a lobby slot is vacant.
    this.game.result = null
    const roster = Object.values(this.game.players).sort((a, b) => a.slot - b.slot)
    for (const [index, player] of roster.entries()) {
      const x = getPlayerSpawnX(index + 1, playerCount, this.game.config.width)
      // Recreate the match fields together so no rescue, shot queue or
      // personal highlight survives a rematch. Keep connection ownership.
      this.game.players[player.id] = {
        ...lobbyPlayer(player.id, player.name, player.slot, x),
        lives: this.game.lives,
        lastActiveTick: player.lastActiveTick,
        rejoinUntil: player.rejoinUntil,
      }
    }
    this.game.tick = 0
    this.record = startRecord(playerCount)
    this.game.wipeTicksRemaining = WIPE_TIMING.HOLD_TICKS
    this.game.wipeWaveNumber = 1
    // Note: alienShootingDisabled is set via GAME_STATE_DEFAULTS in state-defaults.ts

    // Initialize barriers only - aliens created at wipe_hold→wipe_reveal transition
    this.game.entities = [...this.createBarriers(scaled.barriers)]

    this.broadcast({ type: 'event', name: 'game_start', data: undefined })
    this.broadcastState()
    this.persistState()
    this.scheduleTick()
    await this.scheduleWakeNoLaterThan(Date.now() + WATCHDOG_MS)
    this.refreshRegistry()

    // Wide event: the game actually began (post-countdown, entering wipes).
    this.log('game_start', {
      mode: this.game.mode,
      playerCount,
      wave: this.game.wave,
      difficultyConfigName: this.game.difficulty.name,
    })
  }

  /**
   * Book the next tick against the previous deadline, so time spent on one tick
   * or a late timer never slows the game. After a long stall, carry on from now
   * and do not rush through the missed ticks.
   */
  private scheduleTick() {
    if (!this.game || !running(this.game)) return
    const interval = this.game.config.tickIntervalMs
    const now = Date.now()
    this.nextTickAt = Math.max(this.nextTickAt + interval, now)
    if (this.nextTickAt > now + interval) this.nextTickAt = now + interval
    this.armTickTimer(this.nextTickAt - now)
  }

  /**
   * Apply the keys pressed and let go since the last tick. A paused room can
   * be put to sleep, and one that forgot a key had been let go would wake up
   * with the ship still moving.
   */
  private settleKeys() {
    if (!this.game) return
    for (const action of this.inputQueue) {
      if (action.type === 'PLAYER_INPUT') this.game = gameReducer(this.game, action).state
    }
    this.inputQueue = this.inputQueue.filter((action) => action.type !== 'PLAYER_INPUT')
  }

  /** Freeze a solo match, or carry on from the same tick. */
  private setPaused(on: boolean) {
    if (!this.game || !canPause(this.game) || !!this.game.paused === on) return
    const now = Date.now()
    if (on) {
      this.settleKeys()
      this.game.paused = true
      this.pausedAt = now
      this.stopTickTimer()
    } else {
      delete this.game.paused
      // Time spent away is not a slow tick rate.
      if (this.record && this.pausedAt) this.record.startedAt += now - this.pausedAt
      this.scheduleTick()
      this.fireAndForget('resume_watchdog', this.scheduleWakeNoLaterThan(now + WATCHDOG_MS))
    }
    this.persistState()
    this.broadcastState()
    this.log(on ? 'match_paused' : 'match_resumed', { tick: this.game.tick, wave: this.game.wave })
  }

  private armTickTimer(delay: number) {
    this.stopTickTimer()
    this.tickTimer = setTimeout(() => {
      this.tickTimer = null
      void this.guard(() => this.runTick())
    }, delay)
  }

  private stopTickTimer() {
    if (this.tickTimer !== null) clearTimeout(this.tickTimer)
    this.tickTimer = null
  }

  private runTick() {
    this.tick()
    this.scheduleTick()
  }

  /** Alarm handler: countdown, cleanup, and the watchdog for a running match. */
  async alarm() {
    await this.guard(() => this.runAlarm())
  }

  /** Contain a fault in a tick or an alarm, then retry with a backoff. */
  private async guard(work: () => void | Promise<void>) {
    // Neither timers nor alarms carry an HTTP request, so mint a requestId
    // for any logEvent() reached from here.
    this.currentRequestId = getRequestId()
    try {
      await work()
      this.alarmErrorCount = 0
    } catch (err) {
      this.alarmErrorCount++
      this.log('alarm_error', {
        message: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
        status: this.game?.status,
        tick: this.game?.tick,
        consecutiveErrors: this.alarmErrorCount,
      })
      const active = this.game && (ACTIVE.has(this.game.status) || this.game.status === 'countdown')
      if (active && this.alarmErrorCount < ALARM_MAX_CONSECUTIVE_ERRORS) {
        // Re-arm deliberately with a backoff instead of letting Cloudflare
        // retry blindly. The alarm restarts the tick timer.
        this.stopTickTimer()
        await this.ctx.storage.setAlarm(Date.now() + ALARM_ERROR_BACKOFF_MS)
      } else if (active) {
        // Bounded failure: a persistently faulting room halts rather than
        // spinning forever.
        this.log('alarm_error_giving_up', { consecutiveErrors: this.alarmErrorCount, status: this.game?.status })
        try {
          this.endGame('defeat', 'error')
        } catch {}
      }
    }
  }

  /**
   * The actual alarm work: countdown ticks, the watchdog, and empty-room cleanup.
   * Wrapped by alarm() in an error boundary so a fault can't trigger a platform
   * retry storm against poisoned state.
   */
  private async runAlarm() {
    const closedUnauthenticated = this.closeStaleUnauthenticatedSockets()
    if (closedUnauthenticated > 0) {
      this.log('ws_unauth_timeout', { closedCount: closedUnauthenticated })
    }

    // Handle countdown. Persisted GameState is the source of truth so a
    // hibernated/evicted DO can resume countdown after constructor rehydration.
    if (
      this.game?.status === 'countdown' &&
      this.game.countdownRemaining !== null &&
      this.game.countdownRemaining > 0
    ) {
      this.game.countdownRemaining--

      if (this.game.countdownRemaining === 0) {
        this.game.countdownRemaining = null
        this.persistState()
        this.log('countdown_tick', { count: 0, transitioningToGame: true })
        await this.startGame()
      } else {
        // Wide event per countdown tick — 3 lines per game, safe for Logpush
        // cost. Lets us observe countdown duration end-to-end and catch
        // "the countdown fired but the game never started" cases.
        this.log('countdown_tick', { count: this.game.countdownRemaining, transitioningToGame: false })
        this.broadcast({ type: 'event', name: 'countdown_tick', data: { count: this.game.countdownRemaining } })
        this.broadcastState()
        this.persistState()
        await this.ctx.storage.setAlarm(Date.now() + 1000)
      }
      return
    }

    // Handle game tick (including wipe phases)
    if (!this.game || !running(this.game)) {
      // Keep the auth-timeout alarm alive only while unauthenticated sockets exist.
      if (
        this.ctx.getWebSockets().some((ws) => !(ws.deserializeAttachment() as WebSocketAttachment | null)?.playerId)
      ) {
        await this.ensureUnauthenticatedSocketAlarm()
      }
      // A match can end or pause while a seat is reserved. Clear expired
      // seats here, because no tick will.
      if (this.game?.status === 'game_over' || this.game?.paused) {
        for (const player of Object.values(this.game.players)) {
          if (player.rejoinUntil != null) {
            if (player.rejoinUntil > Date.now()) await this.scheduleWakeNoLaterThan(player.rejoinUntil)
            else {
              await this.removePlayer(player.id)
              this.broadcastState()
            }
          }
        }
      }
      // Room cleanup if empty
      if (this.game && Object.keys(this.game.players).length === 0) {
        await this.cleanup()
      }
      return
    }

    // The timer died with the last instance, or never fired. Take over from it.
    if (this.tickTimer === null || Date.now() - this.nextTickAt > TIMER_LOST_MS) this.runTick()
    if (this.game && running(this.game)) {
      // Nothing sent meanwhile depends on this write, so don't hold it back.
      await this.ctx.storage.setAlarm(Date.now() + WATCHDOG_MS, { allowUnconfirmed: true })
    }
  }

  private tick() {
    if (!this.game) return

    if (!running(this.game)) return

    // 0. Heartbeat reap (Option B): any player whose lastActiveTick is
    // > IDLE_STALE_TICKS behind the current tick is presumed phantom
    // (their WS is dead but Cloudflare's close event hasn't fired). Only
    // reap during active play — waiting is handled by Option A on wake
    // and by normal lobby flow; countdown is too short to matter.
    // Threshold 2400 ticks = 80s at 30Hz ≈ 2 × (PING_INTERVAL + PONG_TIMEOUT)
    // so we allow two missed pings before treating a player as gone.
    const IDLE_STALE_TICKS = 2400

    // 0a. Reconcile liveness from auto-responded pings. With
    // setWebSocketAutoResponse the runtime answers heartbeat pings while the DO
    // sleeps, so they never reach webSocketMessage and can't bump lastActiveTick
    // directly. The runtime stamps each socket's last auto-response, which still
    // proves the connection is alive — fold that in before reaping so an idle
    // player who is only pinging (no input) is not wrongly reaped.
    const nowMs = Date.now()
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as WebSocketAttachment | null
      const pid = att?.playerId
      if (!pid || !this.game.players[pid]) continue
      const lastPing = this.ctx.getWebSocketAutoResponseTimestamp(ws)
      if (lastPing && nowMs - lastPing.getTime() < HEARTBEAT_LIVENESS_MS) {
        this.game.players[pid].lastActiveTick = this.game.tick
      }
    }

    let reaped = 0
    for (const id of Object.keys(this.game.players)) {
      const p = this.game.players[id]
      if (p.lastActiveTick === null || p.lastActiveTick === undefined) {
        // Migrated record from pre-heartbeat state — lazy-initialise so
        // we don't false-reap the first time we see it.
        p.lastActiveTick = this.game.tick
        continue
      }
      const idle = this.game.tick - p.lastActiveTick
      if (p.rejoinUntil != null ? nowMs >= p.rejoinUntil : idle > IDLE_STALE_TICKS) {
        this.log('reap_idle_player', {
          playerId: id,
          playerName: p.name,
          idleTicks: idle,
          thresholdTicks: IDLE_STALE_TICKS,
        })
        const leaveResult = gameReducer(this.game, { type: 'PLAYER_LEAVE', playerId: id })
        this.game = leaveResult.state
        for (const event of leaveResult.events) this.broadcast(event)
        if (leaveResult.persist) this.persistState()
        reaped++
      }
    }
    if (reaped > 0) {
      // Reaping the last player during active play must end the game —
      // otherwise status=playing + playerCount=0 violates the
      // playing_with_zero_players invariant and the room never cleans up.
      if (Object.keys(this.game.players).length === 0 && ACTIVE.has(this.game.status)) {
        this.log('reap_emptied_room', { wasStatus: this.game.status })
        this.endGame('defeat', 'abandoned')
        return
      }
      // Registry counts changed — refresh matchmaker asynchronously.
      this.refreshRegistry()
    }

    // 1. Process queued input actions via reducer
    const queuedActions = this.inputQueue
    this.inputQueue = []

    for (const action of queuedActions) {
      const result = gameReducer(this.game, action)
      this.game = result.state
      for (const event of result.events) {
        this.broadcast(event)
      }
      if (result.persist) this.persistState()
    }

    // 2. Run TICK action via reducer
    const tickResult = gameReducer(this.game, { type: 'TICK' })
    if (this.record) recordTick(this.record, this.game, tickResult.state, tickResult.events)
    this.game = tickResult.state
    for (const event of tickResult.events) {
      // endGame owns the one terminal event for every exit path.
      if (event.type === 'event' && event.name === 'game_over') continue
      this.broadcast(event)
      if (event.type === 'event' && event.name === 'wave_complete') {
        this.logWaveComplete()
      }
    }

    // 3. Handle game_over status
    if (this.game.status === 'game_over') {
      const invaded = Object.values(this.game.players).some((p) => p.lives > 0)
      this.endGame(this.game.result ?? 'defeat', invaded ? 'invaded' : 'lives')
      return
    }

    // Refresh the baseline every ten seconds in addition to lifecycle events.
    this.broadcastState(this.game.tick % 300 !== 0)

    // Save after sending. A storage write holds back every message behind it.
    if (tickResult.persist || this.game.tick % CHECKPOINT_TICKS === 0) this.persistState()

    // 4. Heartbeat: update registry every ~60s (1800 ticks at 30Hz)
    if (this.game.tick % 1800 === 0) {
      this.refreshRegistry()
    }
  }

  private broadcastState(allowCompact = false) {
    if (!this.game) return
    // Encode each variant at most once, even in mixed-version rooms.
    let full: string | undefined
    let tick: CompactSync | undefined
    let compact: string | undefined
    let packed: string | undefined
    // Use ctx.getWebSockets() for hibernatable WebSockets
    const webSockets = this.ctx.getWebSockets()
    let sent = 0,
      failed = 0
    for (const ws of webSockets) {
      try {
        const peer = allowCompact ? (ws.deserializeAttachment() as WebSocketAttachment | null) : null
        if (peer?.packedSync === 1) {
          tick ??= compactSync(this.game)
          packed ??= JSON.stringify(packSync(tick))
          ws.send(packed)
        } else if (peer?.compactSync) {
          tick ??= compactSync(this.game)
          compact ??= JSON.stringify(tick)
          ws.send(compact)
        } else {
          full ??= JSON.stringify({ type: 'sync', state: this.game })
          ws.send(full)
        }
        sent++
      } catch (err) {
        failed++
        debugLog('[BROADCAST] Send failed', { error: String(err) })
        // Wide event on send failure. Keyed per-socket via its player
        // attachment so we can correlate repeated failures to a specific
        // player/client. Emitting here (inside the loop) is fine: failures
        // are rare; the common success path has zero new log lines.
        const attachment = ws.deserializeAttachment() as WebSocketAttachment | null
        this.log('ws_error', {
          playerId: attachment?.playerId,
          errorCode: 'broadcast_send_failed',
          message: String(err),
        })
      }
    }
    // Log only on status changes or periodically to reduce noise
    if (this.game.status !== 'playing' || this.game.tick % 300 === 0) {
      debugLog('[BROADCAST]', { status: this.game.status, wsCount: webSockets.length, sent, failed })
    }
  }

  private logWaveComplete() {
    if (!this.game) return
    // The reducer has advanced the wave. tickResult.persist handles the single state write.
    const survivors = Object.values(this.game.players).filter((p) => p.alive).length
    this.log('wave_complete', {
      wave: this.game.wave - 1,
      nextWave: this.game.wave,
      survivors,
    })
  }

  private endGame(result: 'victory' | 'defeat', ending: Ending) {
    if (!this.game) return
    this.game.status = 'game_over'
    this.game.result = result
    this.game.ending = ending
    delete this.game.paused
    this.game.readyPlayerIds = []
    this.inputQueue = []
    // No need to clear interval - we use alarms which auto-stop
    this.broadcast({ type: 'event', name: 'game_over', data: { result } })
    this.broadcastState()
    this.persistState()
    this.refreshRegistry()

    // Wide event: the game ended. Captures outcome and per-player kill
    // distribution — the business context that matters for postmortems and
    // analytics (not just "game ended").
    const playerKills: Record<string, number> = {}
    for (const [id, p] of Object.entries(this.game.players)) {
      playerKills[id] = p.kills
    }
    this.log('game_over', {
      outcome: result,
      finalScore: this.game.score,
      finalWave: this.game.wave,
      playerKills,
      ending,
      difficultyConfigName: this.game.difficulty.name,
      survivalTicks: this.game.tick,
      ticksPerSecond: this.record && Math.round((this.game.tick * 10000) / (Date.now() - this.record.startedAt)) / 10,
      playerCount: this.record?.playerCount,
      livesLostByWave: this.record?.livesLostByWave,
      waveClearTicks: this.record?.waveClearTicks,
    })
    this.record = null

    // With no game ticks left, a reservation needs its own wake before cleanup.
    const wake = Math.min(
      Date.now() + CLEANUP_DELAY_MS,
      ...Object.values(this.game.players).map((p) => p.rejoinUntil ?? Number.POSITIVE_INFINITY),
    )
    this.fireAndForget('schedule_cleanup_alarm', this.scheduleWakeNoLaterThan(wake))
  }

  private createBarriers(barrierCount: number): BarrierEntity[] {
    if (!this.game) return []
    const width = this.game.config.width
    const barriers: BarrierEntity[] = []
    const spacing = width / (barrierCount + 1)

    for (let i = 0; i < barrierCount; i++) {
      // Center each barrier: BARRIER_SHAPE_COLS segments × BARRIER_SEGMENT_WIDTH chars each
      const barrierTotalWidth = BARRIER_SHAPE_COLS * HITBOX.BARRIER_SEGMENT_WIDTH
      const x = Math.floor(spacing * (i + 1)) - Math.floor(barrierTotalWidth / 2)
      barriers.push({
        kind: 'barrier',
        id: this.generateEntityId(),
        x,
        segments: createBarrierSegments(),
      })
    }
    return barriers
  }

  private async removePlayer(playerId: string) {
    if (!this.game) return

    // Use the reducer to handle player removal (A5: go through reducer pattern)
    // This ensures bullet cleanup and state consistency
    const result = gameReducer(this.game, { type: 'PLAYER_LEAVE', playerId })
    this.game = result.state
    for (const event of result.events) {
      this.broadcast(event)
    }

    const playerCount = Object.keys(this.game.players).length

    if (playerCount === 0 && ACTIVE.has(this.game.status)) {
      this.endGame('defeat', 'abandoned')
      return
    }
    this.returnToLobbyIfReady()
    if (this.game.status === 'countdown' && playerCount < 2) {
      await this.cancelCountdown('Player disconnected')
    } else if (this.game.status === 'waiting' && playerCount >= 2 && this.game.readyPlayerIds.length === playerCount) {
      await this.startCountdown()
    } else {
      // An in-progress countdown continues if all remaining players are ready.
      this.persistState()
      this.refreshRegistry()
    }
    if (playerCount === 0) await this.scheduleWakeNoLaterThan(Date.now() + CLEANUP_DELAY_MS)
  }

  private broadcast(msg: ServerMessage) {
    const data = JSON.stringify(msg)
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(data)
      } catch {}
    }
  }

  /**
   * Turn a player away. A browser can't read the reply to a failed upgrade,
   * so open the socket, say why and close it.
   */
  private refuse(code: ErrorCode, message: string): Response {
    const pair = new WebSocketPair()
    pair[1].accept()
    this.sendError(pair[1], code, message)
    pair[1].close(REFUSED_CLOSE_CODE, code)
    this.log('join_refused', { code })
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  /**
   * Send an error message to a specific WebSocket.
   * Centralizes error response formatting.
   */
  private sendError(ws: WebSocket, code: ErrorCode, message: string) {
    ws.send(JSON.stringify({ type: 'error', code, message }))
  }

  private async cleanup() {
    if (this.game) {
      this.fireAndForget('unregister_room', this.matchmakerStub().unregister(this.game.roomCode, this.logContext()))
    }
    this.stopTickTimer()
    await this.ctx.storage.deleteAlarm()
    this.ctx.storage.sql.exec('DELETE FROM game_state')
    // Drop the room's rejoin tokens too. They were only ever deleted on
    // expiry/consume, so a cleaned-up room left its token rows in SQLite
    // forever (a per-room leak across the fleet). The table itself is
    // recreated by the constructor's CREATE TABLE IF NOT EXISTS on next use.
    this.ctx.storage.sql.exec('DELETE FROM rejoin_sessions')
    this.game = null
  }
}
