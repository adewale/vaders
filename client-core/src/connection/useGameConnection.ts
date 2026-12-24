// client-core/src/connection/useGameConnection.ts
// WebSocket connection hook with prediction and interpolation

import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import type {
  GameState,
  GameConfig,
  ClientMessage,
  CompactSync,
  PackedSync,
  ServerMessage,
  ServerEvent,
  InputState,
} from '../../../shared/types'
import { decodeCompactSync } from '../../../shared/sync'
import { LEAVE_CLOSE_CODE, RECONNECT_CLOSE_CODE } from '../../../shared/types'
import { createRenderSampler } from './renderState'
import { describeServerError, isRefusal } from './serverErrors'
import { type Liveness, createLiveness, markAlive, isConnectionStale, PING_INTERVAL } from './liveness'

// Application-level heartbeat. Browsers cannot send WebSocket protocol ping
// frames, so this data message intentionally wakes a hibernated Durable Object
// about every 30s. For Vaders' low traffic, reliable phantom-player detection
// and user-visible reconnect behavior are worth that small idle-room cost.
// PING_INTERVAL / PONG_TIMEOUT / staleness live in ./liveness so the heartbeat
// reset on (re)open cannot drift from the staleness check that consumes it.

function rejoinStorageKey(roomUrl: string): string {
  return `vaders:rejoin:${roomUrl}`
}

function readStoredRejoinToken(roomUrl: string): string | null {
  try {
    return globalThis.sessionStorage?.getItem(rejoinStorageKey(roomUrl)) ?? null
  } catch {
    return null
  }
}

function writeStoredRejoinToken(roomUrl: string, token: string): void {
  try {
    globalThis.sessionStorage?.setItem(rejoinStorageKey(roomUrl), token)
  } catch {
    // Non-browser frontends keep the in-memory token ref only.
  }
}

function clearStoredRejoinToken(roomUrl: string): void {
  try {
    globalThis.sessionStorage?.removeItem(rejoinStorageKey(roomUrl))
  } catch {
    // ignore
  }
}

// Reconnection constants
const RECONNECT_BASE_DELAY = 1000 // Start at 1 second
const RECONNECT_MAX_DELAY = 10000 // Cap at 10 seconds
const RECONNECT_MAX_ATTEMPTS = 5
// Long enough for a reply, so agreement in progress isn't mistaken for a lost message.
const INPUT_REPEAT_MS = 250
// A shot the server hasn't confirmed by now never fired.
const SHOT_CONFIRM_MS = 300
const PAUSE_CONFIRM_MS = 1000

// Event data types for type-safe access
export type GameEventName = ServerEvent['name']
export type GameEventData<T extends GameEventName> = Extract<ServerEvent, { name: T }>['data']

interface ConnectionState {
  serverState: GameState | null
  prevState: GameState | null
  lastSyncTime: number
  playerId: string | null
  config: GameConfig | null
  connected: boolean
  reconnecting: boolean
  error: string | null
  // Event handling
  lastEvent: ServerEvent | null
  gameResult: 'victory' | 'defeat' | null
}

export function useGameConnection(roomUrl: string, playerName: string) {
  const [state, setState] = useState<ConnectionState>({
    serverState: null,
    prevState: null,
    lastSyncTime: 0,
    playerId: null,
    config: null,
    connected: false,
    reconnecting: false,
    error: null,
    lastEvent: null,
    gameResult: null,
  })

  const wsRef = useRef<WebSocket | null>(null)
  // Liveness is marked alive on BOTH socket-open and pong (see ./liveness).
  // Resetting on open is what stops a stale pong from a previous socket from
  // tearing down a freshly reconnected one.
  const livenessRef = useRef<Liveness>(createLiveness(Date.now()))
  const pingIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const localInputRef = useRef<InputState>({ left: false, right: false })
  const inputSentRef = useRef(0)
  const serverStateRef = useRef<GameState | null>(null)
  /** When we last asked for a pause. */
  const pausingRef = useRef(0)
  const playerIdRef = useRef<string | null>(null)
  // A shot on its way to the server: when it left, and the last shot confirmed before it.
  const shotRef = useRef<{ at: number; after: number } | null>(null)
  const rejoinTokenRef = useRef<string | null>(null)

  // Reconnection refs
  const intentionalCloseRef = useRef(false)
  const reconnectAttemptRef = useRef(0)
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const soloResultRef = useRef(false)

  // Connect to WebSocket
  useEffect(() => {
    // Reset reconnection state on fresh mount / roomUrl change
    intentionalCloseRef.current = false
    soloResultRef.current = false
    let teamMatch = false
    reconnectAttemptRef.current = 0
    rejoinTokenRef.current = readStoredRejoinToken(roomUrl)
    const syncOptions = { compactSync: true, packedSync: 1 } as const
    const join = { type: 'join', name: playerName, ...syncOptions } satisfies ClientMessage

    const connect = () => {
      try {
        const rejoinToken = rejoinTokenRef.current
        const ws = new WebSocket(rejoinToken ? `${roomUrl}${roomUrl.includes('?') ? '&' : '?'}rejoin=1` : roomUrl)
        wsRef.current = ws

        ws.onopen = () => {
          // Successful connection (or reconnection) - reset attempt counter
          reconnectAttemptRef.current = 0
          // Mark alive on open: a brand-new socket has never received a pong,
          // so the previous socket's timestamp must not count against it.
          markAlive(livenessRef.current, Date.now())
          setState((s) => ({ ...s, connected: true, reconnecting: false, error: null }))

          // Rejoin if we have a room-scoped token; otherwise perform a fresh join.
          ws.send(
            JSON.stringify(
              rejoinToken ? ({ type: 'rejoin', token: rejoinToken, ...syncOptions } satisfies ClientMessage) : join,
            ),
          )

          // Start ping interval
          if (pingIntervalRef.current) {
            clearInterval(pingIntervalRef.current)
          }
          pingIntervalRef.current = setInterval(() => {
            if (isConnectionStale(livenessRef.current, Date.now())) {
              ws.close(RECONNECT_CLOSE_CODE, 'Heartbeat timeout')
              return
            }
            ws.send(JSON.stringify({ type: 'ping' } satisfies ClientMessage))
          }, PING_INTERVAL)
        }

        // Scope cached settings to one socket, including on reconnect.
        let joined = false
        let refused = false
        let settings: Pick<GameState, 'config' | 'difficulty'> | undefined
        ws.onmessage = (event) => {
          try {
            const msg: ServerMessage | CompactSync | PackedSync = JSON.parse(event.data)

            if (msg.type === 'pong') {
              markAlive(livenessRef.current, Date.now())
              return
            }

            if (msg.type === 'sync') {
              joined = true
              let game: GameState
              if ('compact' in msg) {
                if (!settings) return // wait for the next full refresh
                game = decodeCompactSync(msg, settings)
              } else {
                game = msg.state
                settings = { config: game.config, difficulty: game.difficulty }
                if (msg.rejoinToken) {
                  rejoinTokenRef.current = msg.rejoinToken
                  writeStoredRejoinToken(roomUrl, msg.rejoinToken)
                }
              }
              teamMatch = game.mode === 'coop' || !!game.teamStats
              soloResultRef.current = game.status === 'game_over' && !teamMatch
              const inLobby = game.status === 'waiting'
              if (inLobby) localInputRef.current = { left: false, right: false }
              const playerId = 'playerId' in msg ? msg.playerId : undefined
              setState((s) => ({
                ...s,
                prevState: inLobby && s.serverState?.status === 'game_over' ? null : s.serverState,
                lastEvent: inLobby && s.serverState?.status === 'game_over' ? null : s.lastEvent,
                serverState: game,
                gameResult: game.status === 'game_over' ? (game.result ?? s.gameResult) : null,
                lastSyncTime: Date.now(),
                playerId: playerId ?? s.playerId,
                config: game.config,
              }))
              return
            }

            if (msg.type === 'error') {
              if (msg.code === 'invalid_rejoin') {
                clearStoredRejoinToken(roomUrl)
                rejoinTokenRef.current = null
                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(JSON.stringify(join))
                }
                return
              }
              refused ||= isRefusal(msg.code) && !soloResultRef.current && !joined
              setState((s) => ({ ...s, error: describeServerError(msg.code, msg.message) }))
              return
            }

            // Handle game events
            if (msg.type === 'event') {
              if (msg.name === 'game_over') soloResultRef.current = !teamMatch
              setState((s) => {
                const updates: Partial<ConnectionState> = { lastEvent: msg }

                // Extract game result from game_over event
                if (msg.name === 'game_over') {
                  updates.gameResult = (msg.data as { result: 'victory' | 'defeat' }).result
                }

                return { ...s, ...updates }
              })
              return
            }

            // Unknown message type: don't silently drop it — surface a dev
            // signal so protocol drift (e.g. a server sending a new type before
            // the client is updated) is visible instead of vanishing.
            console.warn('[vaders] ignoring unknown server message type:', (msg as { type?: unknown })?.type)
          } catch {
            // Malformed/unparseable frame. Warn rather than swallow silently —
            // corruption or a non-JSON payload would otherwise go unnoticed.
            console.warn('[vaders] dropped unparseable server message')
          }
        }

        ws.onclose = () => {
          setState((s) => ({ ...s, connected: false }))
          if (pingIntervalRef.current) {
            clearInterval(pingIntervalRef.current)
            pingIntervalRef.current = null
          }

          // Co-op results remain interactive until the team leaves or votes to replay.
          if (!intentionalCloseRef.current && !soloResultRef.current && !refused) {
            scheduleReconnect()
          }
        }

        ws.onerror = () => {
          // Only set error if we're not going to retry
          // (onclose fires after onerror, which will trigger reconnection)
          if (intentionalCloseRef.current || soloResultRef.current) {
            setState((s) => ({ ...s, error: 'Connection error' }))
          }
        }
      } catch (_err) {
        setState((s) => ({ ...s, error: 'Failed to connect', reconnecting: false }))
      }
    }

    const scheduleReconnect = () => {
      if (reconnectAttemptRef.current >= RECONNECT_MAX_ATTEMPTS) {
        setState((s) => ({
          ...s,
          reconnecting: false,
          error: 'Connection lost. Could not reconnect after multiple attempts.',
        }))
        return
      }

      reconnectAttemptRef.current += 1
      const attempt = reconnectAttemptRef.current
      const delay = Math.min(RECONNECT_BASE_DELAY * 2 ** (attempt - 1), RECONNECT_MAX_DELAY)

      setState((s) => ({ ...s, reconnecting: true }))

      reconnectTimerRef.current = setTimeout(() => {
        reconnectTimerRef.current = null
        connect()
      }, delay)
    }

    connect()

    return () => {
      // Mark as intentional so the close handler doesn't trigger reconnection
      intentionalCloseRef.current = true
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current)
        reconnectTimerRef.current = null
      }
      if (wsRef.current) {
        wsRef.current.onclose = null
        wsRef.current.close(LEAVE_CLOSE_CODE, 'Leave room')
      }
      if (pingIntervalRef.current) {
        clearInterval(pingIntervalRef.current)
        pingIntervalRef.current = null
      }
    }
  }, [roomUrl, playerName])

  // Send a message
  const send = useCallback((msg: ClientMessage) => {
    if (msg.type === 'pause') pausingRef.current = msg.on ? Date.now() : 0
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg))
    }
  }, [])

  // The server takes any sign of play as a wish to carry on. A held trigger must
  // not undo a pause that is still on its way there.
  const stopped = useCallback(
    () => !!serverStateRef.current?.paused || Date.now() - pausingRef.current < PAUSE_CONFIRM_MS,
    [],
  )

  const sendInput = useCallback(() => {
    inputSentRef.current = Date.now()
    send({ type: 'input', held: localInputRef.current })
  }, [send])

  // Update input state
  // IMPORTANT: We copy the input state to avoid reference issues
  const updateInput = useCallback(
    (held: InputState) => {
      localInputRef.current = { left: held.left, right: held.right }
      // Held keys go out once the match carries on.
      if (!stopped()) sendInput()
    },
    [sendInput, stopped],
  )

  // Shoot
  const shoot = useCallback(() => {
    if (!stopped()) send({ type: 'shoot' })
  }, [send, stopped])

  // Discrete move (one step per call) - for terminals without key release events
  const move = useCallback(
    (direction: 'left' | 'right') => {
      if (!stopped()) send({ type: 'move', direction })
    },
    [send, stopped],
  )

  /** Show a shot at once. The server still decides whether it counts. */
  const showShot = useCallback(() => {
    const me = playerIdRef.current && serverStateRef.current?.players[playerIdRef.current]
    if (me) shotRef.current = { at: Date.now(), after: me.lastShotTick }
  }, [])

  const { serverState, prevState, playerId, lastSyncTime } = state
  serverStateRef.current = serverState
  playerIdRef.current = playerId

  if (!serverState?.paused && prevState?.paused) pausingRef.current = 0

  // The server forgets held keys when a socket drops, and older servers forget
  // them on respawn and at each new wave. Repeat them until the two agree.
  useEffect(() => {
    const me = playerId && serverState?.players[playerId]
    if (!me || !me.alive || !me.inputState || serverState.status !== 'playing' || stopped()) return
    const { left, right } = localInputRef.current
    if (me.inputState.left === left && me.inputState.right === right) return
    if (Date.now() - inputSentRef.current > INPUT_REPEAT_MS) sendInput()
  }, [serverState, playerId, sendInput, stopped])

  const sample = useMemo(
    () => (serverState ? createRenderSampler(serverState, prevState, playerId) : null),
    [serverState, prevState, playerId],
  )
  // The browser supplies the same animation clock it uses for projectiles.
  // Terminal renders sample on demand when their React tree updates.
  const getRenderState = useCallback(
    (progress?: number, curved?: boolean) => {
      if (!sample || !serverState) return null
      const t = progress ?? (Date.now() - lastSyncTime) / serverState.config.tickIntervalMs
      const me = playerId ? serverState.players[playerId] : undefined
      const shot = shotRef.current
      const firing = !!shot && !!me && me.lastShotTick === shot.after && Date.now() - shot.at < SHOT_CONFIRM_MS
      return sample(localInputRef.current, t, curved, firing)
    },
    [sample, serverState, playerId, lastSyncTime],
  )

  return {
    serverState: state.serverState,
    prevState: state.prevState,
    getRenderState,
    playerId: state.playerId,
    connected: state.connected,
    reconnecting: state.reconnecting,
    error: state.error,
    lastEvent: state.lastEvent,
    gameResult: state.gameResult,
    send,
    updateInput,
    move,
    shoot,
    showShot,
  }
}
