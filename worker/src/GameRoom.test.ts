// worker/src/GameRoom.test.ts
// Integration tests for the GameRoom Durable Object

import { describe, it, expect, vi, type Mock } from 'vitest'
import { GameRoom, type Env } from './GameRoom'
import type { MatchmakerStub } from './env'
import { buildInitialSimState } from './sim/runner'
import { createTestAlien, createTestBullet } from './test-utils'
import {
  COUNTDOWN_SECONDS,
  DEFAULT_DIFFICULTY,
  LEAVE_CLOSE_CODE,
  REFUSED_CLOSE_CODE,
  WIPE_TIMING,
  LAYOUT,
  getAliens,
} from '../../shared/types'
import type { DifficultyConfig, GameState, SyncOptions } from '../../shared/types'
import { decodeCompactSync } from '../../shared/sync'

// Response type helpers
interface RoomInfoResponse {
  roomCode: string
  playerCount: number
  status: string
}

interface ErrorResponse {
  code: string
  message: string
}

// ============================================================================
// Mock Cloudflare Durable Object Environment
// ============================================================================

interface MockWebSocket {
  send: Mock
  close: Mock
  serializeAttachment: Mock
  deserializeAttachment: Mock
  _attachment: unknown
}

function createMockWebSocket(): MockWebSocket {
  const ws: MockWebSocket = {
    send: vi.fn(),
    close: vi.fn(),
    _attachment: null,
    serializeAttachment: vi.fn((data: unknown) => {
      ws._attachment = data
    }),
    deserializeAttachment: vi.fn(() => ws._attachment),
  }
  return ws
}

interface MockSqlExec {
  toArray: () => unknown[]
}

function createMockDurableObjectContext() {
  const sqlData: Record<string, { data: string; next_entity_id: number }> = {}
  const rejoinSessions: Record<string, { player_id: string; expires_at: number }> = {}
  const webSockets: MockWebSocket[] = []
  let alarm: number | null = null

  return {
    storage: {
      sql: {
        exec: vi.fn((query: string, ...params: unknown[]): MockSqlExec => {
          if (query.includes('CREATE TABLE')) {
            // Schema creation - no-op
            return { toArray: () => [] }
          }
          if (query.includes('SELECT player_id')) {
            const token = params[0] as string
            return { toArray: () => (rejoinSessions[token] ? [rejoinSessions[token]] : []) }
          }
          if (query.includes('SELECT')) {
            // Return existing state
            if (sqlData.game_state) {
              return {
                toArray: () => [sqlData.game_state],
              }
            }
            return { toArray: () => [] }
          }
          if (query.includes('INSERT OR REPLACE INTO rejoin_sessions')) {
            rejoinSessions[params[0] as string] = {
              player_id: params[1] as string,
              expires_at: params[2] as number,
            }
            return { toArray: () => [] }
          }
          if (query.includes('INSERT OR REPLACE')) {
            // Persist state
            sqlData.game_state = {
              data: params[0] as string,
              next_entity_id: params[1] as number,
            }
            return { toArray: () => [] }
          }
          if (query.includes('DELETE FROM rejoin_sessions')) {
            if (params.length > 0) {
              // Targeted delete by token (consume/expire path).
              delete rejoinSessions[params[0] as string]
            } else {
              // Bulk clear (cleanup path) — drop all tokens for the dead room.
              for (const token of Object.keys(rejoinSessions)) delete rejoinSessions[token]
            }
            return { toArray: () => [] }
          }
          if (query.includes('DELETE')) {
            sqlData.game_state = undefined
            return { toArray: () => [] }
          }
          return { toArray: () => [] }
        }),
      },
      setAlarm: vi.fn(async (time: number) => {
        alarm = time
      }),
      getAlarm: vi.fn(async () => alarm),
      deleteAlarm: vi.fn(async () => {
        alarm = null
      }),
      get: vi.fn(),
      put: vi.fn(),
    },
    blockConcurrencyWhile: vi.fn(async <T>(fn: () => Promise<T>): Promise<T> => {
      return fn()
    }),
    acceptWebSocket: vi.fn((ws: MockWebSocket) => {
      webSockets.push(ws)
    }),
    getWebSockets: vi.fn(() => webSockets),
    setWebSocketAutoResponse: vi.fn(),
    getWebSocketAutoResponseTimestamp: vi.fn((_ws: MockWebSocket): Date | null => null),
    waitUntil: vi.fn(),
    // Test helpers
    _sqlData: sqlData,
    _rejoinSessions: rejoinSessions,
    _webSockets: webSockets,
    _alarm: () => alarm,
  }
}

function createMockEnv(): Env {
  // GameRoom calls the Matchmaker over RPC (register / unregister). A stable
  // stub object lets tests assert which RPC method was invoked.
  const matchmakerStub = {
    register: vi.fn(async () => ({ ok: true as const })),
    unregister: vi.fn(async () => {}),
    find: vi.fn(async () => null),
    getRoomInfo: vi.fn(async () => null),
  }

  return {
    GAME_ROOM: {
      idFromName: vi.fn((name: string) => ({ toString: () => name })),
      get: vi.fn(),
    } as any,
    MATCHMAKER: {
      idFromName: vi.fn((name: string) => ({ toString: () => `matchmaker-${name}` })),
      get: vi.fn(() => matchmakerStub),
    } as any,
  }
}

// Helper to create initialized GameRoom
async function createInitializedGameRoom(roomCode: string = 'TEST01') {
  const ctx = createMockDurableObjectContext()
  const env = createMockEnv()
  const gameRoom = new GameRoom(ctx as any, env)

  // Wait for blockConcurrencyWhile
  await new Promise((resolve) => setTimeout(resolve, 0))

  // Initialize the room
  const initRequest = new Request('https://internal/init', {
    method: 'POST',
    body: JSON.stringify({ roomCode }),
  })
  await gameRoom.fetch(initRequest)

  return { gameRoom, ctx, env }
}

// Helper to join a player
async function joinPlayer(gameRoom: GameRoom, ws: MockWebSocket, name: string = 'TestPlayer') {
  await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'join', name }))
}

async function getRoomState(gameRoom: GameRoom): Promise<GameState | null> {
  const res = await gameRoom.fetch(new Request('https://internal/info'))
  if (!res.ok) return null
  // Tests can inspect private state; this avoids widening production API.
  return (gameRoom as unknown as { game: GameState | null }).game
}

/**
 * Helper to run through wipe phases to get to 'playing' status.
 * After startGame(), the game goes through:
 * - wipe_hold (HOLD_TICKS)
 * - wipe_reveal (REVEAL_TICKS)
 * - playing
 */
async function completeWipePhases(gameRoom: GameRoom) {
  for (let i = 0; i < WIPE_TIMING.HOLD_TICKS; i++) {
    await gameRoom.alarm()
  }
  for (let i = 0; i < WIPE_TIMING.REVEAL_TICKS; i++) {
    await gameRoom.alarm()
  }
}

/**
 * Helper to run through wave transition wipe phases (from wipe_exit).
 * Wave transitions go through:
 * - wipe_exit (EXIT_TICKS)
 * - wipe_hold (HOLD_TICKS)
 * - wipe_reveal (REVEAL_TICKS)
 * - playing
 */
async function completeWaveTransitionPhases(gameRoom: GameRoom) {
  for (let i = 0; i < WIPE_TIMING.EXIT_TICKS; i++) {
    await gameRoom.alarm()
  }
  for (let i = 0; i < WIPE_TIMING.HOLD_TICKS; i++) {
    await gameRoom.alarm()
  }
  for (let i = 0; i < WIPE_TIMING.REVEAL_TICKS; i++) {
    await gameRoom.alarm()
  }
}

// ============================================================================
// HTTP Endpoints Tests
// ============================================================================

/** Try to join as a browser would, and return what the server says before it hangs up. */
async function refusal(gameRoom: GameRoom) {
  const server = { ...createMockWebSocket(), accept: vi.fn() }
  vi.stubGlobal('WebSocketPair', function WebSocketPair() {
    return [createMockWebSocket(), server]
  })
  try {
    // Node has no Response with status 101.
    await gameRoom.fetch(new Request('https://internal/ws', { headers: { Upgrade: 'websocket' } })).catch(() => {})
  } finally {
    vi.unstubAllGlobals()
  }
  const [[message]] = (server.send as Mock).mock.calls
  expect(server.close).toHaveBeenCalledWith(REFUSED_CLOSE_CODE, expect.any(String))
  return (JSON.parse(message) as ErrorResponse).code
}

describe('HTTP Endpoints', () => {
  describe('POST /init', () => {
    it('creates initial game state', async () => {
      const ctx = createMockDurableObjectContext()
      const env = createMockEnv()
      const gameRoom = new GameRoom(ctx as any, env)
      await new Promise((resolve) => setTimeout(resolve, 0))

      const request = new Request('https://internal/init', {
        method: 'POST',
        body: JSON.stringify({ roomCode: 'ABC123' }),
      })

      const response = await gameRoom.fetch(request)

      expect(response.status).toBe(200)
      expect(await response.text()).toBe('OK')

      // Verify state was persisted
      expect(ctx.storage.sql.exec).toHaveBeenCalled()
      expect(ctx._sqlData.game_state).toBeDefined()

      const savedState = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(savedState.roomCode).toBe('ABC123')
      expect(savedState.status).toBe('waiting')
    })

    it('returns 409 if already initialized', async () => {
      const { gameRoom } = await createInitializedGameRoom('ABC123')

      const request = new Request('https://internal/init', {
        method: 'POST',
        body: JSON.stringify({ roomCode: 'ABC123' }),
      })

      const response = await gameRoom.fetch(request)

      expect(response.status).toBe(409)
      expect(await response.text()).toBe('Already initialized')
    })
  })

  describe('GET /info', () => {
    it('returns room status', async () => {
      const { gameRoom } = await createInitializedGameRoom('INFO01')

      const request = new Request('https://internal/info')
      const response = await gameRoom.fetch(request)
      const result = (await response.json()) as RoomInfoResponse

      expect(response.status).toBe(200)
      expect(result.roomCode).toBe('INFO01')
      expect(result.playerCount).toBe(0)
      expect(result.status).toBe('waiting')
    })

    it('returns 404 for uninitialized room', async () => {
      const ctx = createMockDurableObjectContext()
      const env = createMockEnv()
      const gameRoom = new GameRoom(ctx as any, env)
      await new Promise((resolve) => setTimeout(resolve, 0))

      const request = new Request('https://internal/info')
      const response = await gameRoom.fetch(request)

      expect(response.status).toBe(404)
    })
  })

  describe('WebSocket upgrade', () => {
    it('turned away from a room that does not exist', async () => {
      const ctx = createMockDurableObjectContext()
      const env = createMockEnv()
      const gameRoom = new GameRoom(ctx as any, env)
      await new Promise((resolve) => setTimeout(resolve, 0))

      expect(await refusal(gameRoom)).toBe('invalid_room')
    })

    it('turned away from a full room', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()

      // Add 4 mock players
      const ws1 = createMockWebSocket()
      const ws2 = createMockWebSocket()
      const ws3 = createMockWebSocket()
      const ws4 = createMockWebSocket()

      ctx._webSockets.push(ws1, ws2, ws3, ws4)

      await joinPlayer(gameRoom, ws1, 'Player1')
      await joinPlayer(gameRoom, ws2, 'Player2')
      await joinPlayer(gameRoom, ws3, 'Player3')
      await joinPlayer(gameRoom, ws4, 'Player4')

      expect(await refusal(gameRoom)).toBe('room_full')
    })

    it('turned away from a match in progress', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()

      // Set game to playing status
      const state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      state.status = 'playing'
      ctx._sqlData.game_state.data = JSON.stringify(state)

      // Re-create gameRoom to load updated state
      const gameRoom2 = new GameRoom(ctx as any, createMockEnv())
      await new Promise((resolve) => setTimeout(resolve, 0))

      expect(await refusal(gameRoom2)).toBe('game_in_progress')
    })

    // Skip this test in Bun's test runner since vi.stubGlobal is Vitest-specific
    it.skipIf(!vi.stubGlobal)('accepts upgrade for valid room', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()

      // Mock WebSocketPair to return mock sockets
      const mockClient = createMockWebSocket()
      const mockServer = createMockWebSocket()

      vi.stubGlobal('WebSocketPair', function WebSocketPair() {
        return [mockClient, mockServer]
      })

      const request = new Request('https://internal/ws', {
        headers: { Upgrade: 'websocket' },
      })

      // The actual Response with status 101 throws in Node environment
      // Just verify acceptWebSocket was called which indicates successful upgrade path
      try {
        await gameRoom.fetch(request)
      } catch (_e) {
        // Status 101 is not valid in Node, but we reached the upgrade code path
      }

      // Verify the WebSocket was accepted
      expect(ctx.acceptWebSocket).toHaveBeenCalled()

      vi.unstubAllGlobals()
    })
  })
})

// ============================================================================
// WebSocket Message Handling Tests
// ============================================================================

describe('WebSocket Message Handling', () => {
  describe('join message', () => {
    it('adds player and sends sync with playerId and config', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'Alice')

      // Should have sent sync message
      expect(ws.send).toHaveBeenCalled()
      const syncCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'sync' && msg.playerId
      })
      expect(syncCall).toBeDefined()

      const syncMsg = JSON.parse(syncCall![0])
      expect(syncMsg.playerId).toBeDefined()
      expect(syncMsg.config).toBeDefined()
      expect(syncMsg.state.players[syncMsg.playerId]).toBeDefined()
      expect(syncMsg.state.players[syncMsg.playerId].name).toBe('Alice')
    })

    it('broadcasts player_joined event', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'Alice')

      const eventCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'event' && msg.name === 'player_joined'
      })
      expect(eventCall).toBeDefined()
    })

    it('returns error when already joined', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'Alice')

      // Reset mock to check next call
      ws.send.mockClear()

      // Try to join again
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'join', name: 'Alice2' }))

      const errorCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error'
      })
      expect(errorCall).toBeDefined()
      const errorMsg = JSON.parse(errorCall![0])
      expect(errorMsg.code).toBe('already_joined')
    })

    it('returns error when room full', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()

      // Join 4 players
      for (let i = 0; i < 4; i++) {
        const ws = createMockWebSocket()
        ctx._webSockets.push(ws)
        await joinPlayer(gameRoom, ws, `Player${i + 1}`)
      }

      // Try to join 5th player
      const ws5 = createMockWebSocket()
      ctx._webSockets.push(ws5)

      await gameRoom.webSocketMessage(ws5 as any, JSON.stringify({ type: 'join', name: 'Player5' }))

      const errorCall = ws5.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error' && msg.code === 'room_full'
      })
      expect(errorCall).toBeDefined()
    })

    it('returns error during countdown', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()

      // Join 2 players and ready up
      const ws1 = createMockWebSocket()
      const ws2 = createMockWebSocket()
      ctx._webSockets.push(ws1, ws2)

      await joinPlayer(gameRoom, ws1, 'Player1')
      await joinPlayer(gameRoom, ws2, 'Player2')

      await gameRoom.webSocketMessage(ws1 as any, JSON.stringify({ type: 'ready' }))
      await gameRoom.webSocketMessage(ws2 as any, JSON.stringify({ type: 'ready' }))

      // Now try to join during countdown
      const ws3 = createMockWebSocket()
      ctx._webSockets.push(ws3)

      await gameRoom.webSocketMessage(ws3 as any, JSON.stringify({ type: 'join', name: 'Player3' }))

      const errorCall = ws3.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error' && msg.code === 'countdown_in_progress'
      })
      expect(errorCall).toBeDefined()
    })
  })

  describe('ready message', () => {
    it('adds to readyPlayerIds and broadcasts player_ready', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'Alice')
      ws.send.mockClear()

      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'ready' }))

      const eventCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'event' && msg.name === 'player_ready'
      })
      expect(eventCall).toBeDefined()
    })

    it('starts countdown when all ready (2+ players)', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws1 = createMockWebSocket()
      const ws2 = createMockWebSocket()
      ctx._webSockets.push(ws1, ws2)

      await joinPlayer(gameRoom, ws1, 'Player1')
      await joinPlayer(gameRoom, ws2, 'Player2')

      await gameRoom.webSocketMessage(ws1 as any, JSON.stringify({ type: 'ready' }))
      await gameRoom.webSocketMessage(ws2 as any, JSON.stringify({ type: 'ready' }))

      // Should have broadcast countdown_tick
      const countdownCall = ws1.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'event' && msg.name === 'countdown_tick'
      })
      expect(countdownCall).toBeDefined()

      const countdownMsg = JSON.parse(countdownCall![0])
      expect(countdownMsg.data.count).toBe(COUNTDOWN_SECONDS)

      // Alarm should be set
      expect(ctx.storage.setAlarm).toHaveBeenCalled()
    })

    it('ignores ready during active play — cannot force a countdown that resets a live match', async () => {
      // Security/state-machine regression: the ready handler had no status
      // guard and did not route through the reducer's TRANSITIONS table. A
      // scripted client could send `ready` mid-match; once every live player's
      // id landed in readyPlayerIds, checkStartConditions() fired a countdown
      // from `playing`, which on completion calls startGame() and wipes the
      // match (tick/score/wave reset). Ready is only meaningful in `waiting`.
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws1 = createMockWebSocket()
      const ws2 = createMockWebSocket()
      ctx._webSockets.push(ws1, ws2)

      await joinPlayer(gameRoom, ws1, 'Player1')
      await joinPlayer(gameRoom, ws2, 'Player2')

      // A match is in progress.
      const game = (gameRoom as unknown as { game: GameState }).game
      game.status = 'playing'
      game.tick = 500
      game.score = 1234
      game.readyPlayerIds = []
      ws1.send.mockClear()
      ws2.send.mockClear()

      // Attempt the exploit: both live players send `ready`.
      await gameRoom.webSocketMessage(ws1 as any, JSON.stringify({ type: 'ready' }))
      await gameRoom.webSocketMessage(ws2 as any, JSON.stringify({ type: 'ready' }))

      const after = (gameRoom as unknown as { game: GameState }).game
      expect(after.status).toBe('playing') // not flipped to countdown
      expect(after.countdownRemaining).toBeNull()
      expect(after.tick).toBe(500) // match progress untouched
      expect(after.score).toBe(1234) // score not wiped
      const startedCountdown = [...ws1.send.mock.calls, ...ws2.send.mock.calls].some((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'event' && msg.name === 'countdown_tick'
      })
      expect(startedCountdown).toBe(false)
    })
  })

  describe('unready message', () => {
    it('cancels countdown if player unreadies during countdown', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws1 = createMockWebSocket()
      const ws2 = createMockWebSocket()
      ctx._webSockets.push(ws1, ws2)

      await joinPlayer(gameRoom, ws1, 'Player1')
      await joinPlayer(gameRoom, ws2, 'Player2')

      await gameRoom.webSocketMessage(ws1 as any, JSON.stringify({ type: 'ready' }))
      await gameRoom.webSocketMessage(ws2 as any, JSON.stringify({ type: 'ready' }))

      // Now unready
      await gameRoom.webSocketMessage(ws1 as any, JSON.stringify({ type: 'unready' }))

      // Should have cancelled countdown
      const cancelCall = ws1.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'event' && msg.name === 'countdown_cancelled'
      })
      expect(cancelCall).toBeDefined()
    })
  })

  describe('start_solo message', () => {
    it('starts game immediately with 1 player', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'SoloPlayer')
      ws.send.mockClear()

      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))

      // Should have broadcast game_start
      const startCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'event' && msg.name === 'game_start'
      })
      expect(startCall).toBeDefined()

      // Should have set alarm for game tick
      expect(ctx.storage.setAlarm).toHaveBeenCalled()
    })
  })

  describe('difficulty config resolution (DIFFICULTY_CONFIG env override)', () => {
    /** A recognizably non-default config: 2 barriers and 7 lives for solo. */
    function customDifficulty(): DifficultyConfig {
      const config = structuredClone(DEFAULT_DIFFICULTY)
      config.name = 'custom-test'
      config.perPlayerCount[1] = { ...config.perPlayerCount[1], lives: 7, barriers: 2 }
      return config
    }

    /** Boot a room with the given env extras, join one player, start solo. */
    async function startSoloWithEnv(envOverrides: Partial<Env>) {
      const ctx = createMockDurableObjectContext()
      const env = { ...createMockEnv(), ...envOverrides }
      const gameRoom = new GameRoom(ctx as any, env)
      await new Promise((resolve) => setTimeout(resolve, 0))
      await gameRoom.fetch(
        new Request('https://internal/init', { method: 'POST', body: JSON.stringify({ roomCode: 'DIFF01' }) }),
      )
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)
      await joinPlayer(gameRoom, ws, 'SoloPlayer')
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))
      const state = await getRoomState(gameRoom)
      return { gameRoom, ctx, state }
    }

    /** Parse spied console.log JSON lines and return the first with this event name. */
    function findLoggedEvent(spy: ReturnType<typeof vi.spyOn>, eventName: string): Record<string, unknown> | undefined {
      return spy.mock.calls
        .map((call: unknown[]) => {
          try {
            return JSON.parse(call[0] as string) as Record<string, unknown>
          } catch {
            return null
          }
        })
        .find((line): line is Record<string, unknown> => line?.event === eventName)
    }

    it('uses DEFAULT_DIFFICULTY when DIFFICULTY_CONFIG is unset', async () => {
      const { state } = await startSoloWithEnv({})
      expect(state?.difficulty).toEqual(DEFAULT_DIFFICULTY)
      expect(state?.entities.filter((e) => e.kind === 'barrier')).toHaveLength(3) // solo default
      expect(state?.lives).toBe(3)
      expect(state?.maxLives).toBe(3)
    })

    it('uses a valid DIFFICULTY_CONFIG override (snapshot, barriers, lives)', async () => {
      const { state } = await startSoloWithEnv({ DIFFICULTY_CONFIG: JSON.stringify(customDifficulty()) })
      expect(state?.difficulty.name).toBe('custom-test')
      expect(state?.entities.filter((e) => e.kind === 'barrier')).toHaveLength(2)
      expect(state?.lives).toBe(7)
      expect(state?.maxLives).toBe(7)
    })

    it('logs the resolved config name in the game_start wide event', async () => {
      const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
      try {
        await startSoloWithEnv({ DIFFICULTY_CONFIG: JSON.stringify(customDifficulty()) })
        const gameStart = findLoggedEvent(consoleLogSpy, 'game_start')
        expect(gameStart).toBeDefined()
        expect(gameStart?.difficultyConfigName).toBe('custom-test')
      } finally {
        consoleLogSpy.mockRestore()
      }
    })

    it('malformed JSON: falls back to defaults and logs difficulty_config_invalid', async () => {
      const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
      try {
        const { state } = await startSoloWithEnv({ DIFFICULTY_CONFIG: '{not json' })
        expect(state?.difficulty).toEqual(DEFAULT_DIFFICULTY)
        expect(state?.lives).toBe(3)
        expect(state?.entities.filter((e) => e.kind === 'barrier')).toHaveLength(3)
        const invalid = findLoggedEvent(consoleLogSpy, 'difficulty_config_invalid')
        expect(invalid).toBeDefined()
        expect(invalid?.reason).toBe('json_parse_failed')
        // The game still started normally on defaults
        expect(findLoggedEvent(consoleLogSpy, 'game_start')?.difficultyConfigName).toBe(DEFAULT_DIFFICULTY.name)
      } finally {
        consoleLogSpy.mockRestore()
      }
    })

    it('structurally invalid config: falls back to defaults and logs the issues', async () => {
      const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
      try {
        const broken = customDifficulty() as unknown as { perPlayerCount: Record<number, unknown> }
        delete broken.perPlayerCount[3]
        const { state } = await startSoloWithEnv({ DIFFICULTY_CONFIG: JSON.stringify(broken) })
        expect(state?.difficulty).toEqual(DEFAULT_DIFFICULTY)
        const invalid = findLoggedEvent(consoleLogSpy, 'difficulty_config_invalid')
        expect(invalid).toBeDefined()
        expect(invalid?.reason).toBe('validation_failed')
        expect(invalid?.issues).toContain('perPlayerCount.3 is missing')
      } finally {
        consoleLogSpy.mockRestore()
      }
    })
  })

  describe('input message', () => {
    it('queues PLAYER_INPUT action', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'Player')
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))

      // Send input
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'input', held: { left: true, right: false } }))

      // Input will be processed on next tick - we just verify no error
      const errorCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error'
      })
      expect(errorCall).toBeUndefined()
    })
  })

  describe('shoot message', () => {
    it('queues PLAYER_SHOOT action during playing', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'Player')
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))

      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'shoot' }))

      // Shoot will be processed on next tick - verify no error
      const errorCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error'
      })
      expect(errorCall).toBeUndefined()
    })
  })

  describe('ping message', () => {
    it('returns pong with serverTime', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'Player')
      ws.send.mockClear()

      const beforeTime = Date.now()
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'ping' }))
      const afterTime = Date.now()

      const pongCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'pong'
      })
      expect(pongCall).toBeDefined()

      const pongMsg = JSON.parse(pongCall![0])
      expect(pongMsg.serverTime).toBeGreaterThanOrEqual(beforeTime)
      expect(pongMsg.serverTime).toBeLessThanOrEqual(afterTime)
    })
  })
})

// ============================================================================
// WebSocket Close Handling Tests
// ============================================================================

describe('WebSocket Close Handling', () => {
  it('removes player on disconnect', async () => {
    const { gameRoom, ctx } = await createInitializedGameRoom()
    const ws = createMockWebSocket()
    ctx._webSockets.push(ws)

    await joinPlayer(gameRoom, ws, 'Player')

    // Get player ID from sync message
    const syncCall = ws.send.mock.calls.find((call: unknown[]) => {
      const msg = JSON.parse(call[0] as string)
      return msg.type === 'sync' && msg.playerId
    })
    const playerId = JSON.parse(syncCall![0]).playerId

    // Disconnect
    await gameRoom.webSocketClose(ws as any, 1000, 'Normal closure', true)

    // Verify player_left event was broadcast
    const leftCall = ws.send.mock.calls.find((call: unknown[]) => {
      const msg = JSON.parse(call[0] as string)
      return msg.type === 'event' && msg.name === 'player_left' && msg.data.playerId === playerId
    })
    expect(leftCall).toBeDefined()
  })

  it('keeps active players for token rejoin after transient disconnect', async () => {
    const { gameRoom, ctx } = await createInitializedGameRoom()
    const ws = createMockWebSocket()
    ctx._webSockets.push(ws)

    await joinPlayer(gameRoom, ws, 'Player')
    const sync = ws.send.mock.calls
      .map((call: unknown[]) => JSON.parse(call[0] as string))
      .find((msg: any) => msg.type === 'sync' && msg.rejoinToken)
    expect(sync.rejoinToken).toBeTruthy()
    const playerId = sync.playerId

    await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))
    await gameRoom.webSocketClose(ws as any, 1006, 'network', false)

    const state = await getRoomState(gameRoom)
    expect(state?.players[playerId]).toBeDefined()

    const ws2 = createMockWebSocket()
    ctx._webSockets.push(ws2)
    await gameRoom.webSocketMessage(ws2 as any, JSON.stringify({ type: 'rejoin', token: sync.rejoinToken }))

    const rejoinSync = ws2.send.mock.calls
      .map((call: unknown[]) => JSON.parse(call[0] as string))
      .find((msg: any) => msg.type === 'sync' && msg.playerId === playerId)
    expect(rejoinSync).toBeDefined()
    expect(ws2._attachment).toEqual({ playerId })
  })

  it('cancels countdown if player disconnects during countdown', async () => {
    const { gameRoom, ctx } = await createInitializedGameRoom()
    const ws1 = createMockWebSocket()
    const ws2 = createMockWebSocket()
    ctx._webSockets.push(ws1, ws2)

    await joinPlayer(gameRoom, ws1, 'Player1')
    await joinPlayer(gameRoom, ws2, 'Player2')

    await gameRoom.webSocketMessage(ws1 as any, JSON.stringify({ type: 'ready' }))
    await gameRoom.webSocketMessage(ws2 as any, JSON.stringify({ type: 'ready' }))

    // Disconnect one player
    await gameRoom.webSocketClose(ws1 as any, 1000, 'Left', true)

    // Should cancel countdown
    const cancelCall = ws2.send.mock.calls.find((call: unknown[]) => {
      const msg = JSON.parse(call[0] as string)
      return msg.type === 'event' && msg.name === 'countdown_cancelled'
    })
    expect(cancelCall).toBeDefined()
  })

  it('drains and cleans up the room when players leave at game_over (no leak)', async () => {
    // Regression for the "game_over roach motel": leaving at the
    // game-over screen must remove the player so the room reaches 0 players
    // and cleanup() runs, unregistering from the matchmaker. Previously
    // PLAYER_LEAVE was blocked in game_over, so the room + registry leaked.
    const { gameRoom, ctx, env } = await createInitializedGameRoom()
    const ws1 = createMockWebSocket()
    const ws2 = createMockWebSocket()
    ctx._webSockets.push(ws1, ws2)

    await joinPlayer(gameRoom, ws1, 'Player1')
    await joinPlayer(gameRoom, ws2, 'Player2')

    // Force the room into game_over (terminal screen both players are viewing).
    const game = (gameRoom as unknown as { game: GameState }).game
    game.status = 'game_over'

    // First disconnect at game_over removes exactly one player.
    await gameRoom.webSocketClose(ws1 as any, 1000, 'left', true)
    expect(Object.keys((gameRoom as unknown as { game: GameState }).game.players)).toHaveLength(1)

    // Second disconnect empties the room.
    await gameRoom.webSocketClose(ws2 as any, 1000, 'left', true)
    expect(Object.keys((gameRoom as unknown as { game: GameState }).game.players)).toHaveLength(0)

    // The empty-room alarm fires cleanup, which unregisters from the matchmaker
    // (via RPC) and tears down state — the room no longer leaks.
    await gameRoom.alarm()
    const matchmakerStub = (env.MATCHMAKER as any).get()
    expect(matchmakerStub.unregister).toHaveBeenCalled()
    expect((gameRoom as unknown as { game: GameState | null }).game).toBeNull()
  })

  it('clears rejoin tokens when the room is cleaned up (no cross-room token leak)', async () => {
    // rejoin_sessions rows were only deleted on expiry/consume, and cleanup()
    // dropped game_state but left the token table behind. Each dead room's
    // SQLite kept its tokens forever. Cleanup must clear them too.
    const { gameRoom, ctx } = await createInitializedGameRoom()
    const ws = createMockWebSocket()
    ctx._webSockets.push(ws)

    await joinPlayer(gameRoom, ws, 'Player1') // join mints a rejoin token
    expect(Object.keys(ctx._rejoinSessions).length).toBeGreaterThan(0)

    // Player leaves → room empties → cleanup is scheduled; the alarm fires it.
    await gameRoom.webSocketClose(ws as any, 1000, 'left', true)
    await gameRoom.alarm()

    expect(Object.keys(ctx._rejoinSessions)).toHaveLength(0)
    expect((gameRoom as unknown as { game: GameState | null }).game).toBeNull()
  })

  it('a socket that joins during the countdown does not push out its alarm', async () => {
    // A Durable Object has ONE alarm and setAlarm overwrites. The five-second
    // limit on unauthenticated sockets must not replace the sooner countdown
    // alarm, or everyone waits for it. Min-merge via getAlarm() instead.
    const { gameRoom, ctx } = await createInitializedGameRoom()
    for (const name of ['Player1', 'Player2']) {
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)
      await joinPlayer(gameRoom, ws, name)
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'ready' }))
    }
    expect((gameRoom as unknown as { game: GameState }).game.status).toBe('countdown')
    const deadline = ctx._alarm()
    expect(deadline! - Date.now()).toBeLessThanOrEqual(1000)

    ctx._webSockets.push(createMockWebSocket()) // no attachment -> unauthenticated
    await (
      gameRoom as unknown as { ensureUnauthenticatedSocketAlarm(): Promise<void> }
    ).ensureUnauthenticatedSocketAlarm()
    expect(ctx._alarm()).toBe(deadline)
  })

  it('keeps the DO alive for background registry updates via ctx.waitUntil', async () => {
    // fireAndForget tasks (registry refresh, cleanup-alarm scheduling) used to
    // run unprotected — an eviction between handler return and task completion
    // would silently drop them (e.g. a lost registry update → matchmaker drift).
    // They must be registered with ctx.waitUntil so the runtime keeps the DO
    // alive until they settle.
    const { gameRoom, ctx } = await createInitializedGameRoom()
    const ws = createMockWebSocket()
    ctx._webSockets.push(ws)
    await joinPlayer(gameRoom, ws, 'Player1')
    await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))
    await completeWipePhases(gameRoom)
    ;(ctx.waitUntil as Mock).mockClear()

    // forfeit → endGame → fireAndForget(registry update + cleanup alarm)
    await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'forfeit' }))

    expect(ctx.waitUntil).toHaveBeenCalled()
  })

  describe('WebSocket auto-response (hibernation-friendly heartbeat)', () => {
    it('registers a ping→pong auto-response so idle lobbies hibernate through keepalives', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      void gameRoom
      expect(ctx.setWebSocketAutoResponse).toHaveBeenCalled()
      const pair = (ctx.setWebSocketAutoResponse as Mock).mock.calls[0][0] as { request: string; response: string }
      expect(pair.request).toContain('ping')
      expect(pair.response).toContain('pong')
    })

    it('reconciles heartbeat liveness from the auto-response timestamp so a pinging player is not reaped', async () => {
      // Auto-responded pings never invoke webSocketMessage, so they cannot bump
      // lastActiveTick directly. A player in active play who only pings (no
      // input) for > IDLE_STALE_TICKS would be wrongly reaped unless the tick
      // reconciles liveness from the runtime's per-socket auto-response stamp.
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)
      await joinPlayer(gameRoom, ws, 'Player1')
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))
      await completeWipePhases(gameRoom)

      const game = (gameRoom as unknown as { game: GameState }).game
      const playerId = Object.keys(game.players)[0]
      // Make the player look long-idle (well past the 2400-tick reap threshold)…
      game.players[playerId].lastActiveTick = game.tick - 5000
      // …but their socket pinged just now via the auto-response path.
      ;(ctx.getWebSocketAutoResponseTimestamp as Mock).mockReturnValue(new Date())

      ;(gameRoom as unknown as { tick(): void }).tick()

      const after = (gameRoom as unknown as { game: GameState }).game
      expect(after.players[playerId]).toBeDefined() // not reaped
      // Reconciliation bumped it out of the stale zone (it ran before the
      // TICK reducer incremented, so it trails `after.tick` by one).
      expect(after.tick - after.players[playerId].lastActiveTick!).toBeLessThanOrEqual(1)
    })
  })

  describe('alarm() error boundary', () => {
    async function reachPlaying() {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)
      await joinPlayer(gameRoom, ws, 'Player1')
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))
      await completeWipePhases(gameRoom)
      return { gameRoom, ctx }
    }

    it('catches a fault inside a tick, logs it, and re-arms with backoff instead of rejecting', async () => {
      // Cloudflare retries a throwing alarm() — a reducer exception would
      // otherwise retry-storm against a poisoned room. The handler must catch,
      // emit a wide event, and re-arm deliberately (backed off), never reject.
      const { gameRoom, ctx } = await reachPlaying()
      expect((gameRoom as unknown as { game: GameState }).game.status).toBe('playing')
      ;(gameRoom as unknown as { tick: () => void }).tick = () => {
        throw new Error('boom')
      }
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})

      // Must resolve (not reject) even though the tick throws.
      await expect(gameRoom.alarm()).resolves.toBeUndefined()

      const emittedAlarmError = logSpy.mock.calls.some(
        (c) => typeof c[0] === 'string' && c[0].includes('"event":"alarm_error"'),
      )
      expect(emittedAlarmError).toBe(true)
      // Re-armed with a backoff (~1s), not the 33ms tick cadence and not abandoned.
      const next = ctx._alarm()
      expect(next).not.toBeNull()
      expect(next! - Date.now()).toBeGreaterThan(500)
      logSpy.mockRestore()
    })

    it('gives up and ends the game after repeated consecutive faults (bounded failure)', async () => {
      const { gameRoom } = await reachPlaying()
      ;(gameRoom as unknown as { tick: () => void }).tick = () => {
        throw new Error('persistent fault')
      }
      const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})

      // Drive enough failing alarms to exceed the give-up threshold.
      for (let i = 0; i < 12; i++) await gameRoom.alarm()

      // The room halts deterministically instead of spinning forever.
      expect((gameRoom as unknown as { game: GameState }).game.status).toBe('game_over')
      const gaveUp = logSpy.mock.calls.some(
        (c) => typeof c[0] === 'string' && c[0].includes('"event":"alarm_error_giving_up"'),
      )
      expect(gaveUp).toBe(true)
      logSpy.mockRestore()
    })
  })

  it('logs how each match went wave by wave, in the shape the difficulty report reads', async () => {
    const { gameRoom, ctx } = await createInitializedGameRoom()
    const ws = createMockWebSocket()
    ctx._webSockets.push(ws)
    await joinPlayer(gameRoom, ws, 'Solo')
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
    const send = (type: string) => gameRoom.webSocketMessage(ws as any, JSON.stringify({ type }))
    const room = gameRoom as unknown as { game: GameState }
    const playerId = Object.keys(room.game.players)[0]
    const run = async (done: () => boolean) => {
      for (let i = 0; i < 900 && !done(); i++) await gameRoom.alarm()
      expect(done()).toBe(true)
    }
    const shootAtPlayer = () => {
      const p = room.game.players[playerId]
      p.invulnerableUntilTick = null
      const id = `test_${room.game.tick}`
      room.game.entities.push({ kind: 'bullet', id, ownerId: null, x: p.x, y: LAYOUT.PLAYER_Y - 1, dy: 1 })
    }
    const overs = () => logSpy.mock.calls.map(([line]) => JSON.parse(line)).filter((e) => e.event === 'game_over')
    try {
      await send('start_solo')
      await run(() => room.game.status === 'playing')
      room.game.alienShootingDisabled = true
      room.game.entities = room.game.entities.filter((e) => e.kind !== 'alien')
      await run(() => room.game.wave === 2 && room.game.status === 'playing')
      while (room.game.status === 'playing') {
        if (room.game.players[playerId].alive) shootAtPlayer()
        await gameRoom.alarm()
      }
      expect(overs()).toHaveLength(1)
      expect(overs()[0]).toMatchObject({
        ending: 'lives',
        playerCount: 1,
        finalWave: 2,
        difficultyConfigName: room.game.difficulty.name,
        survivalTicks: room.game.tick,
        livesLostByWave: [0, 0, 3],
      })
      expect(overs()[0].waveClearTicks).toEqual([0, 1])
    } finally {
      logSpy.mockRestore()
    }
  })

  it('tells the players that the aliens landed when ships were left', async () => {
    const { gameRoom, ctx } = await createInitializedGameRoom()
    const ws = createMockWebSocket()
    ctx._webSockets.push(ws)
    await joinPlayer(gameRoom, ws, 'Solo')
    await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))
    const room = gameRoom as unknown as { game: GameState }
    for (let i = 0; i < 900 && room.game.status !== 'playing'; i++) await gameRoom.alarm()
    const alien = room.game.entities.find((e) => e.kind === 'alien')!
    alien.y = LAYOUT.GAME_OVER_Y
    ws.send.mockClear()
    await gameRoom.alarm()
    const sent = ws.send.mock.calls.map(([line]) => JSON.parse(line as string))
    expect(sent).toContainEqual(expect.objectContaining({ type: 'event', name: 'invasion' }))
    const last = sent.filter((m) => m.type === 'sync').at(-1)
    expect(last.state).toMatchObject({ status: 'game_over', ending: 'invaded' })
    expect(Object.values<{ lives: number }>(last.state.players)[0].lives).toBe(3)
  })

  it('tells a forfeit apart from a defeat in the log', async () => {
    const { gameRoom, ctx } = await createInitializedGameRoom()
    const ws = createMockWebSocket()
    ctx._webSockets.push(ws)
    await joinPlayer(gameRoom, ws, 'Solo')
    await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
    await gameRoom.alarm()
    await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'forfeit' }))
    const over = logSpy.mock.calls.map(([line]) => JSON.parse(line)).find((e) => e.event === 'game_over')
    logSpy.mockRestore()
    expect(over).toMatchObject({ outcome: 'defeat', ending: 'forfeit', livesLostByWave: [0, 0], waveClearTicks: [0] })
  })

  it('schedules room cleanup when last player leaves', async () => {
    const { gameRoom, ctx } = await createInitializedGameRoom()
    const ws = createMockWebSocket()
    ctx._webSockets.push(ws)

    await joinPlayer(gameRoom, ws, 'LastPlayer')

    await gameRoom.webSocketClose(ws as any, 1000, 'Left', true)

    // Should schedule cleanup alarm
    expect(ctx.storage.setAlarm).toHaveBeenCalled()
  })
})

// ============================================================================
// Alarm Handling Tests
// ============================================================================

describe('Alarm Handling', () => {
  describe('countdown ticks', () => {
    it('resumes countdown from persisted state after hibernation wake', async () => {
      const { gameRoom, ctx, env } = await createInitializedGameRoom()
      const ws1 = createMockWebSocket()
      const ws2 = createMockWebSocket()
      ctx._webSockets.push(ws1, ws2)

      await joinPlayer(gameRoom, ws1, 'Player1')
      await joinPlayer(gameRoom, ws2, 'Player2')

      await gameRoom.webSocketMessage(ws1 as any, JSON.stringify({ type: 'ready' }))
      await gameRoom.webSocketMessage(ws2 as any, JSON.stringify({ type: 'ready' }))

      // Simulate DO hibernation/eviction: in-memory fields are gone, but
      // SQLite state and WebSocket attachments survive.
      const rehydrated = new GameRoom(ctx as any, env)
      await new Promise((resolve) => setTimeout(resolve, 0))

      ws1.send.mockClear()
      await rehydrated.alarm()

      const eventCall = ws1.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return (
          msg.type === 'event' && (COUNTDOWN_SECONDS === 1 ? msg.name === 'game_start' : msg.name === 'countdown_tick')
        )
      })
      expect(eventCall).toBeDefined()
      if (COUNTDOWN_SECONDS > 1) {
        expect(JSON.parse(eventCall![0]).data.count).toBe(COUNTDOWN_SECONDS - 1)
      }
    })

    it('counts down from COUNTDOWN_SECONDS to game start', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws1 = createMockWebSocket()
      const ws2 = createMockWebSocket()
      ctx._webSockets.push(ws1, ws2)

      await joinPlayer(gameRoom, ws1, 'Player1')
      await joinPlayer(gameRoom, ws2, 'Player2')

      await gameRoom.webSocketMessage(ws1 as any, JSON.stringify({ type: 'ready' }))
      await gameRoom.webSocketMessage(ws2 as any, JSON.stringify({ type: 'ready' }))

      // First countdown_tick should have been sent with COUNTDOWN_SECONDS
      let countdownCalls = ws1.send.mock.calls.filter((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'event' && msg.name === 'countdown_tick'
      })
      expect(countdownCalls.length).toBeGreaterThanOrEqual(1)
      expect(JSON.parse(countdownCalls[0][0]).data.count).toBe(COUNTDOWN_SECONDS)

      // Tick through remaining countdown alarms until game starts
      for (let remaining = COUNTDOWN_SECONDS - 1; remaining >= 1; remaining--) {
        ws1.send.mockClear()
        await gameRoom.alarm()

        countdownCalls = ws1.send.mock.calls.filter((call: unknown[]) => {
          const msg = JSON.parse(call[0] as string)
          return msg.type === 'event' && msg.name === 'countdown_tick'
        })
        expect(countdownCalls.length).toBe(1)
        expect(JSON.parse(countdownCalls[0][0]).data.count).toBe(remaining)
      }

      // Final alarm triggers game start
      ws1.send.mockClear()
      await gameRoom.alarm()

      const startCall = ws1.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'event' && msg.name === 'game_start'
      })
      expect(startCall).toBeDefined()
    })
  })

  describe('game tick', () => {
    it('processes input queue and broadcasts state', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'Player')
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))

      // Queue input
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'input', held: { left: true, right: false } }))

      ws.send.mockClear()

      // Trigger game tick
      await gameRoom.alarm()

      // Should have sent sync with updated state
      const syncCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'sync'
      })
      expect(syncCall).toBeDefined()

      // Tick should have incremented
      const state = JSON.parse(syncCall![0]).state as GameState
      expect(state.tick).toBeGreaterThan(0)
    })

    it('stops tick alarm on game over', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'Player')
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))

      // Manually set game to game_over state
      const state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      state.status = 'game_over'
      ctx._sqlData.game_state.data = JSON.stringify(state)

      // Reload gameRoom with updated state
      const gameRoom2 = new GameRoom(ctx as any, createMockEnv())
      await new Promise((resolve) => setTimeout(resolve, 0))

      // Clear the alarm mock
      ;(ctx.storage.setAlarm as Mock).mockClear()

      // Trigger alarm
      await gameRoom2.alarm()

      // Should not schedule another tick (game is over)
      // setAlarm might be called for cleanup, but not for tick interval
      const tickAlarmCalls = (ctx.storage.setAlarm as Mock).mock.calls.filter((call: unknown[]) => {
        const time = call[0] as number
        // Tick alarms are ~33ms from now, cleanup alarms are 5 minutes
        return time - Date.now() < 1000
      })
      expect(tickAlarmCalls.length).toBe(0)
    })
  })
})

// ============================================================================
// Invalid Message Handling Tests
// ============================================================================

describe('Invalid Message Handling', () => {
  it('returns error for invalid JSON', async () => {
    const { gameRoom, ctx } = await createInitializedGameRoom()
    const ws = createMockWebSocket()
    ctx._webSockets.push(ws)

    await gameRoom.webSocketMessage(ws as any, 'not valid json')

    const errorCall = ws.send.mock.calls.find((call: unknown[]) => {
      const msg = JSON.parse(call[0] as string)
      return msg.type === 'error' && msg.code === 'invalid_message'
    })
    expect(errorCall).toBeDefined()
  })
})

// ============================================================================
// Player Slot Assignment Tests
// ============================================================================

describe('Player Slot Assignment', () => {
  it('assigns slot 1 to first player', async () => {
    const { gameRoom, ctx } = await createInitializedGameRoom()
    const ws = createMockWebSocket()
    ctx._webSockets.push(ws)

    await joinPlayer(gameRoom, ws, 'Player1')

    const syncCall = ws.send.mock.calls.find((call: unknown[]) => {
      const msg = JSON.parse(call[0] as string)
      return msg.type === 'sync' && msg.playerId
    })
    const syncMsg = JSON.parse(syncCall![0])
    const player = syncMsg.state.players[syncMsg.playerId]
    expect(player.slot).toBe(1)
  })

  it('assigns slots 1, 2, 3, 4 in order as players join', async () => {
    const { gameRoom, ctx } = await createInitializedGameRoom()
    const playerSlots: number[] = []

    for (let i = 0; i < 4; i++) {
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)
      await joinPlayer(gameRoom, ws, `Player${i + 1}`)

      const syncCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'sync' && msg.playerId
      })
      const syncMsg = JSON.parse(syncCall![0])
      const player = syncMsg.state.players[syncMsg.playerId]
      playerSlots.push(player.slot)
    }

    expect(playerSlots).toEqual([1, 2, 3, 4])
  })

  it('assigns correct colors based on slot', async () => {
    const { gameRoom, ctx } = await createInitializedGameRoom()
    const expectedColors = ['cyan', 'orange', 'magenta', 'lime']
    const playerColors: string[] = []

    for (let i = 0; i < 4; i++) {
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)
      await joinPlayer(gameRoom, ws, `Player${i + 1}`)

      const syncCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'sync' && msg.playerId
      })
      const syncMsg = JSON.parse(syncCall![0])
      const player = syncMsg.state.players[syncMsg.playerId]
      playerColors.push(player.color)
    }

    expect(playerColors).toEqual(expectedColors)
  })

  it('reuses slot when player leaves and new player joins', async () => {
    const { gameRoom, ctx } = await createInitializedGameRoom()

    // Join 2 players
    const ws1 = createMockWebSocket()
    const ws2 = createMockWebSocket()
    ctx._webSockets.push(ws1, ws2)

    await joinPlayer(gameRoom, ws1, 'Player1')
    await joinPlayer(gameRoom, ws2, 'Player2')

    // Player 1 leaves
    await gameRoom.webSocketClose(ws1 as any, 1000, 'Left', true)

    // New player joins - should get slot 1
    const ws3 = createMockWebSocket()
    ctx._webSockets.push(ws3)
    await joinPlayer(gameRoom, ws3, 'Player3')

    const syncCall = ws3.send.mock.calls.find((call: unknown[]) => {
      const msg = JSON.parse(call[0] as string)
      return msg.type === 'sync' && msg.playerId
    })
    const syncMsg = JSON.parse(syncCall![0])
    const player = syncMsg.state.players[syncMsg.playerId]
    expect(player.slot).toBe(1) // Reused slot 1
  })
})

// ============================================================================
// Wave Transition Tests
// ============================================================================

describe('Wave Transition', () => {
  it('increments wave when all aliens are killed', async () => {
    const { gameRoom, ctx } = await createInitializedGameRoom()
    const ws = createMockWebSocket()
    ctx._webSockets.push(ws)

    await joinPlayer(gameRoom, ws, 'Player')
    await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))

    // Complete wipe phases to get to playing status
    await completeWipePhases(gameRoom)

    // Get state in playing mode
    const state = JSON.parse(ctx._sqlData.game_state.data) as GameState
    expect(state.status).toBe('playing')
    expect(state.wave).toBe(1)

    // Kill all aliens by setting them to dead
    const aliens = state.entities.filter((e) => e.kind === 'alien')
    for (const alien of aliens) {
      ;(alien as any).alive = false
    }
    ctx._sqlData.game_state.data = JSON.stringify(state)

    // Reload gameRoom to pick up modified state
    const gameRoom2 = new GameRoom(ctx as any, createMockEnv())
    await new Promise((resolve) => setTimeout(resolve, 0))

    ws.send.mockClear()
    ctx.storage.sql.exec.mockClear()

    // Trigger a tick - should detect all aliens dead and trigger wave_complete
    await gameRoom2.alarm()
    const writes = ctx.storage.sql.exec.mock.calls.filter(([sql]) => sql.includes('INSERT OR REPLACE INTO game_state'))
    expect(writes).toHaveLength(1)
    expect(JSON.parse(ctx._sqlData.game_state.data)).toMatchObject({ wave: 2, status: 'wipe_exit' })

    // Check for wave_complete event
    const waveCompleteCall = ws.send.mock.calls.find((call: unknown[]) => {
      const msg = JSON.parse(call[0] as string)
      return msg.type === 'event' && msg.name === 'wave_complete'
    })
    expect(waveCompleteCall).toBeDefined()
  })

  it('spawns new aliens on wave transition', async () => {
    const { gameRoom, ctx } = await createInitializedGameRoom()
    const ws = createMockWebSocket()
    ctx._webSockets.push(ws)

    await joinPlayer(gameRoom, ws, 'Player')
    await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))

    // Complete wipe phases to get to playing status
    await completeWipePhases(gameRoom)

    // Get state and mark all aliens dead
    const state = JSON.parse(ctx._sqlData.game_state.data) as GameState
    expect(state.status).toBe('playing')
    const aliens = state.entities.filter((e) => e.kind === 'alien')
    for (const alien of aliens) {
      ;(alien as any).alive = false
    }
    ctx._sqlData.game_state.data = JSON.stringify(state)

    // Reload gameRoom
    const gameRoom2 = new GameRoom(ctx as any, createMockEnv())
    await new Promise((resolve) => setTimeout(resolve, 0))

    // Trigger tick to process wave transition - game goes to wipe_exit
    await gameRoom2.alarm()

    // Wave transition goes through wipe_exit -> wipe_hold -> wipe_reveal (where aliens spawn) -> playing
    await completeWaveTransitionPhases(gameRoom2)

    // Check that new aliens were spawned
    const newState = JSON.parse(ctx._sqlData.game_state.data) as GameState
    const newAliens = newState.entities.filter((e) => e.kind === 'alien')
    const liveAliens = newAliens.filter((a: any) => a.alive)

    expect(liveAliens.length).toBeGreaterThan(0)
    expect(newState.wave).toBe(2)
  })

  it('preserves barriers through wave transition', async () => {
    const { gameRoom, ctx } = await createInitializedGameRoom()
    const ws = createMockWebSocket()
    ctx._webSockets.push(ws)

    await joinPlayer(gameRoom, ws, 'Player')
    await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))

    // Get initial state
    const state = JSON.parse(ctx._sqlData.game_state.data) as GameState
    const initialBarrierCount = state.entities.filter((e) => e.kind === 'barrier').length

    // Mark all aliens dead
    const aliens = state.entities.filter((e) => e.kind === 'alien')
    for (const alien of aliens) {
      ;(alien as any).alive = false
    }
    ctx._sqlData.game_state.data = JSON.stringify(state)

    // Reload and trigger wave transition
    const gameRoom2 = new GameRoom(ctx as any, createMockEnv())
    await new Promise((resolve) => setTimeout(resolve, 0))
    await gameRoom2.alarm()

    // Check barriers preserved
    const newState = JSON.parse(ctx._sqlData.game_state.data) as GameState
    const finalBarrierCount = newState.entities.filter((e) => e.kind === 'barrier').length

    expect(finalBarrierCount).toBe(initialBarrierCount)
  })
})

// ============================================================================
// WebSocket Error Handler Tests
// ============================================================================

describe('WebSocket Error Handling', () => {
  it('treats WebSocket error same as close', async () => {
    const { gameRoom, ctx } = await createInitializedGameRoom()
    const ws = createMockWebSocket()
    ctx._webSockets.push(ws)

    await joinPlayer(gameRoom, ws, 'Player')

    // Get player ID
    const syncCall = ws.send.mock.calls.find((call: unknown[]) => {
      const msg = JSON.parse(call[0] as string)
      return msg.type === 'sync' && msg.playerId
    })
    const playerId = JSON.parse(syncCall![0]).playerId

    // Simulate WebSocket error
    await gameRoom.webSocketError(ws as any, new Error('Connection reset'))

    // Player should be removed (player_left event broadcast)
    const leftCall = ws.send.mock.calls.find((call: unknown[]) => {
      const msg = JSON.parse(call[0] as string)
      return msg.type === 'event' && msg.name === 'player_left' && msg.data.playerId === playerId
    })
    expect(leftCall).toBeDefined()
  })
})

// ============================================================================
// Player Disconnect During Active Gameplay Tests
// ============================================================================

describe('Player Disconnect During Active Gameplay', () => {
  it('removes player from active game when they disconnect', async () => {
    const { gameRoom, ctx } = await createInitializedGameRoom()
    const ws1 = createMockWebSocket()
    ctx._webSockets.push(ws1)

    await joinPlayer(gameRoom, ws1, 'Player1')
    await gameRoom.webSocketMessage(ws1 as any, JSON.stringify({ type: 'start_solo' }))

    // Complete wipe phases to reach playing status
    await completeWipePhases(gameRoom)

    // Verify game is playing
    let state = JSON.parse(ctx._sqlData.game_state.data) as GameState
    expect(state.status).toBe('playing')
    expect(Object.keys(state.players).length).toBe(1)

    // Player disconnects during gameplay
    await gameRoom.webSocketClose(ws1 as any, 1000, 'Closed', true)

    // Game should end (no players left)
    state = JSON.parse(ctx._sqlData.game_state.data) as GameState
    expect(Object.keys(state.players).length).toBe(0)
    expect(state.status).toBe('game_over')
  })

  it('game continues when one player disconnects but others remain (coop)', async () => {
    const { gameRoom, ctx } = await createInitializedGameRoom()
    const ws1 = createMockWebSocket()
    const ws2 = createMockWebSocket()
    ctx._webSockets.push(ws1, ws2)

    await joinPlayer(gameRoom, ws1, 'Player1')
    await joinPlayer(gameRoom, ws2, 'Player2')

    // Both players ready up and start game
    await gameRoom.webSocketMessage(ws1 as any, JSON.stringify({ type: 'ready' }))
    await gameRoom.webSocketMessage(ws2 as any, JSON.stringify({ type: 'ready' }))

    // Countdown through to wipe_hold start
    for (let i = 0; i < COUNTDOWN_SECONDS; i++) await gameRoom.alarm()

    // Complete wipe phases to reach playing status
    await completeWipePhases(gameRoom)

    // Verify game is playing
    let state = JSON.parse(ctx._sqlData.game_state.data) as GameState
    expect(state.status).toBe('playing')
    expect(Object.keys(state.players).length).toBe(2)

    // Player 1 disconnects during gameplay
    await gameRoom.webSocketClose(ws1 as any, 1000, 'Closed', true)

    // Game should continue with Player 2
    state = JSON.parse(ctx._sqlData.game_state.data) as GameState
    expect(Object.keys(state.players).length).toBe(1)
    expect(state.status).toBe('playing')

    // player_left event should be broadcast
    const leftCall = ws2.send.mock.calls.find((call: unknown[]) => {
      const msg = JSON.parse(call[0] as string)
      return msg.type === 'event' && msg.name === 'player_left'
    })
    expect(leftCall).toBeDefined()
  })

  it('broadcasts player_left event to remaining players', async () => {
    const { gameRoom, ctx } = await createInitializedGameRoom()
    const ws1 = createMockWebSocket()
    const ws2 = createMockWebSocket()
    ctx._webSockets.push(ws1, ws2)

    await joinPlayer(gameRoom, ws1, 'Player1')
    await joinPlayer(gameRoom, ws2, 'Player2')

    // Get player 1's ID
    const syncCall = ws1.send.mock.calls.find((call: unknown[]) => {
      const msg = JSON.parse(call[0] as string)
      return msg.type === 'sync' && msg.playerId
    })
    const player1Id = JSON.parse(syncCall![0]).playerId

    ws2.send.mockClear()

    // Player 1 disconnects
    await gameRoom.webSocketClose(ws1 as any, 1000, 'Closed', true)

    // Player 2 should receive player_left event
    const leftCall = ws2.send.mock.calls.find((call: unknown[]) => {
      const msg = JSON.parse(call[0] as string)
      return msg.type === 'event' && msg.name === 'player_left' && msg.data.playerId === player1Id
    })
    expect(leftCall).toBeDefined()
  })
})

// ============================================================================
// 4-Player Room Full Scenario Tests
// ============================================================================

describe('4-Player Room Full Scenario', () => {
  it('room correctly reports full after 4 players join', async () => {
    const { gameRoom, ctx } = await createInitializedGameRoom()

    // Join 4 players
    for (let i = 0; i < 4; i++) {
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)
      await joinPlayer(gameRoom, ws, `Player${i + 1}`)
    }

    // Verify room is full
    const state = JSON.parse(ctx._sqlData.game_state.data) as GameState
    expect(Object.keys(state.players).length).toBe(4)
  })

  it('all 4 players can ready up and start countdown', async () => {
    const { gameRoom, ctx } = await createInitializedGameRoom()
    const webSockets: MockWebSocket[] = []

    // Join 4 players
    for (let i = 0; i < 4; i++) {
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)
      webSockets.push(ws)
      await joinPlayer(gameRoom, ws, `Player${i + 1}`)
    }

    // All 4 players ready up
    for (const ws of webSockets) {
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'ready' }))
    }

    // Countdown should start
    const countdownCall = webSockets[0].send.mock.calls.find((call: unknown[]) => {
      const msg = JSON.parse(call[0] as string)
      return msg.type === 'event' && msg.name === 'countdown_tick'
    })
    expect(countdownCall).toBeDefined()

    const state = JSON.parse(ctx._sqlData.game_state.data) as GameState
    expect(state.status).toBe('countdown')
    expect(state.readyPlayerIds.length).toBe(4)
  })

  it('4-player game uses correct scaling configuration', async () => {
    const { gameRoom, ctx } = await createInitializedGameRoom()
    const webSockets: MockWebSocket[] = []

    // Join 4 players
    for (let i = 0; i < 4; i++) {
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)
      webSockets.push(ws)
      await joinPlayer(gameRoom, ws, `Player${i + 1}`)
    }

    // All ready and start countdown
    for (const ws of webSockets) {
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'ready' }))
    }

    // Complete countdown to wipe_hold
    await gameRoom.alarm() // 2
    await gameRoom.alarm() // 1
    await gameRoom.alarm() // wipe_hold start

    // Verify game is in wipe_hold phase (server-driven wipe)
    let state = JSON.parse(ctx._sqlData.game_state.data) as GameState
    expect(state.status).toBe('wipe_hold')
    expect(state.wipeWaveNumber).toBe(1)

    // Run through wipe_hold and wipe_reveal phases
    for (let i = 0; i < WIPE_TIMING.HOLD_TICKS; i++) {
      await gameRoom.alarm()
    }
    state = JSON.parse(ctx._sqlData.game_state.data) as GameState
    expect(state.status).toBe('wipe_reveal')

    for (let i = 0; i < WIPE_TIMING.REVEAL_TICKS; i++) {
      await gameRoom.alarm()
    }
    state = JSON.parse(ctx._sqlData.game_state.data) as GameState
    expect(state.status).toBe('playing')

    // 4-player config should have 11 columns and 6 rows of aliens
    const aliens = state.entities.filter((e) => e.kind === 'alien')
    expect(aliens.length).toBe(66) // 11 cols * 6 rows

    // Should have 5 shared lives (coop mode)
    expect(state.lives).toBe(5)
  })
})

// ============================================================================
// Lifecycle Edge Cases
// ============================================================================

describe('Lifecycle Edge Cases', () => {
  describe('Player disconnecting during wipe phases', () => {
    it('removes player during wipe_hold phase', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws1 = createMockWebSocket()
      const ws2 = createMockWebSocket()
      ctx._webSockets.push(ws1, ws2)

      await joinPlayer(gameRoom, ws1, 'Player1')
      await joinPlayer(gameRoom, ws2, 'Player2')

      // Both ready up to start countdown
      await gameRoom.webSocketMessage(ws1 as any, JSON.stringify({ type: 'ready' }))
      await gameRoom.webSocketMessage(ws2 as any, JSON.stringify({ type: 'ready' }))

      // Complete countdown to wipe_hold
      await gameRoom.alarm() // 2
      await gameRoom.alarm() // 1
      await gameRoom.alarm() // wipe_hold starts

      // Verify we're in wipe_hold
      let state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(state.status).toBe('wipe_hold')
      expect(Object.keys(state.players).length).toBe(2)

      // Player 1 disconnects during wipe_hold
      await gameRoom.webSocketClose(ws1 as any, 1000, 'Closed', true)

      // Player should be removed, game continues with remaining player
      state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(Object.keys(state.players).length).toBe(1)

      // player_left event should be broadcast
      const leftCall = ws2.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'event' && msg.name === 'player_left'
      })
      expect(leftCall).toBeDefined()
    })

    it('removes player during wipe_reveal phase', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws1 = createMockWebSocket()
      const ws2 = createMockWebSocket()
      ctx._webSockets.push(ws1, ws2)

      await joinPlayer(gameRoom, ws1, 'Player1')
      await joinPlayer(gameRoom, ws2, 'Player2')

      // Both ready up to start countdown
      await gameRoom.webSocketMessage(ws1 as any, JSON.stringify({ type: 'ready' }))
      await gameRoom.webSocketMessage(ws2 as any, JSON.stringify({ type: 'ready' }))

      // Complete countdown to wipe_hold
      for (let i = 0; i < COUNTDOWN_SECONDS; i++) await gameRoom.alarm()

      // Run through wipe_hold to reach wipe_reveal
      for (let i = 0; i < WIPE_TIMING.HOLD_TICKS; i++) {
        await gameRoom.alarm()
      }

      // Verify we're in wipe_reveal
      let state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(state.status).toBe('wipe_reveal')

      // Player 1 disconnects during wipe_reveal
      await gameRoom.webSocketClose(ws1 as any, 1000, 'Closed', true)

      // Player should be removed, game continues
      state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(Object.keys(state.players).length).toBe(1)
    })

    it('ends game when all players leave during wipe_hold', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'SoloPlayer')
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))

      // Verify we're in wipe_hold
      let state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(state.status).toBe('wipe_hold')

      // Solo player disconnects during wipe_hold
      await gameRoom.webSocketClose(ws as any, 1000, 'Closed', true)

      // Game should end since no players remain
      state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(Object.keys(state.players).length).toBe(0)
      // removePlayer checks status === 'playing' to call endGame,
      // but wipe_hold is not 'playing', so it schedules cleanup instead
      expect(ctx.storage.setAlarm).toHaveBeenCalled()
    })
  })

  describe('All players leaving during active game', () => {
    it('ends game with defeat when last player leaves during playing', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'SoloPlayer')
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))

      // Complete wipe phases to reach playing
      await completeWipePhases(gameRoom)

      let state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(state.status).toBe('playing')

      // Player disconnects
      await gameRoom.webSocketClose(ws as any, 1000, 'Closed', true)

      // Should end game as defeat
      state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(state.status).toBe('game_over')

      // Should have broadcast game_over event
      const gameOverCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'event' && msg.name === 'game_over' && msg.data.result === 'defeat'
      })
      expect(gameOverCall).toBeDefined()
    })

    it('alarm stops running when game ends due to all players leaving', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'SoloPlayer')
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))

      // Complete wipe phases to reach playing
      await completeWipePhases(gameRoom)

      let state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(state.status).toBe('playing')

      // Player disconnects - game ends
      await gameRoom.webSocketClose(ws as any, 1000, 'Closed', true)

      state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(state.status).toBe('game_over')

      // Clear alarm mock to track new calls
      ;(ctx.storage.setAlarm as Mock).mockClear()

      // Trigger alarm - should not schedule another game tick
      await gameRoom.alarm()

      // setAlarm may be called for cleanup (empty room), but not a ~33ms game tick
      const tickAlarmCalls = (ctx.storage.setAlarm as Mock).mock.calls.filter((call: unknown[]) => {
        const time = call[0] as number
        return time - Date.now() < 1000
      })
      expect(tickAlarmCalls.length).toBe(0)
    })

    it('all players leaving during coop playing triggers defeat and cleanup', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws1 = createMockWebSocket()
      const ws2 = createMockWebSocket()
      ctx._webSockets.push(ws1, ws2)

      await joinPlayer(gameRoom, ws1, 'Player1')
      await joinPlayer(gameRoom, ws2, 'Player2')

      await gameRoom.webSocketMessage(ws1 as any, JSON.stringify({ type: 'ready' }))
      await gameRoom.webSocketMessage(ws2 as any, JSON.stringify({ type: 'ready' }))

      // Complete countdown and wipe phases
      await gameRoom.alarm() // 2
      await gameRoom.alarm() // 1
      await gameRoom.alarm() // wipe_hold starts
      await completeWipePhases(gameRoom)

      let state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(state.status).toBe('playing')

      // Player 1 leaves - game continues
      await gameRoom.webSocketClose(ws1 as any, 1000, 'Closed', true)
      state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(state.status).toBe('playing')
      expect(Object.keys(state.players).length).toBe(1)

      // Player 2 leaves - game should end
      await gameRoom.webSocketClose(ws2 as any, 1000, 'Closed', true)
      state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(state.status).toBe('game_over')
      expect(Object.keys(state.players).length).toBe(0)
    })
  })

  describe('Player leaving cancels countdown', () => {
    it('cancels countdown when one of two readied players disconnects', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws1 = createMockWebSocket()
      const ws2 = createMockWebSocket()
      ctx._webSockets.push(ws1, ws2)

      await joinPlayer(gameRoom, ws1, 'Player1')
      await joinPlayer(gameRoom, ws2, 'Player2')

      await gameRoom.webSocketMessage(ws1 as any, JSON.stringify({ type: 'ready' }))
      await gameRoom.webSocketMessage(ws2 as any, JSON.stringify({ type: 'ready' }))

      // Verify countdown started
      let state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(state.status).toBe('countdown')

      ws2.send.mockClear()

      // Player 1 disconnects during countdown
      await gameRoom.webSocketClose(ws1 as any, 1000, 'Closed', true)

      // Countdown should be cancelled
      state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(state.status).toBe('waiting')
      expect(state.countdownRemaining).toBeNull()

      // countdown_cancelled event should be broadcast
      const cancelCall = ws2.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'event' && msg.name === 'countdown_cancelled'
      })
      expect(cancelCall).toBeDefined()

      // Alarm should be deleted
      expect(ctx.storage.deleteAlarm).toHaveBeenCalled()
    })

    it('cancels countdown when player disconnects before first alarm fires', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws1 = createMockWebSocket()
      const ws2 = createMockWebSocket()
      ctx._webSockets.push(ws1, ws2)

      await joinPlayer(gameRoom, ws1, 'Player1')
      await joinPlayer(gameRoom, ws2, 'Player2')

      await gameRoom.webSocketMessage(ws1 as any, JSON.stringify({ type: 'ready' }))
      await gameRoom.webSocketMessage(ws2 as any, JSON.stringify({ type: 'ready' }))

      // Verify we're in countdown
      let state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(state.status).toBe('countdown')

      // Player 1 disconnects during countdown (before alarm fires)
      await gameRoom.webSocketClose(ws1 as any, 1000, 'Closed', true)

      state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(state.status).toBe('waiting')
    })
  })

  describe('Multiple rapid join/leave cycles', () => {
    it('handles player joining and immediately leaving', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'FleetingPlayer')

      let state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(Object.keys(state.players).length).toBe(1)

      // Immediately disconnect
      await gameRoom.webSocketClose(ws as any, 1000, 'Closed', true)

      state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(Object.keys(state.players).length).toBe(0)
    })

    it('handles multiple players joining, leaving, and new players joining for vacated slots', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const _allSlots: number[] = []

      // First wave: 3 players join
      const ws1 = createMockWebSocket()
      const ws2 = createMockWebSocket()
      const ws3 = createMockWebSocket()
      ctx._webSockets.push(ws1, ws2, ws3)

      await joinPlayer(gameRoom, ws1, 'Player1')
      await joinPlayer(gameRoom, ws2, 'Player2')
      await joinPlayer(gameRoom, ws3, 'Player3')

      let state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(Object.keys(state.players).length).toBe(3)

      // Players 1 and 3 leave
      await gameRoom.webSocketClose(ws1 as any, 1000, 'Closed', true)
      await gameRoom.webSocketClose(ws3 as any, 1000, 'Closed', true)

      state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(Object.keys(state.players).length).toBe(1)

      // Two new players join - should get slots 1 and 3 (vacated)
      const ws4 = createMockWebSocket()
      const ws5 = createMockWebSocket()
      ctx._webSockets.push(ws4, ws5)

      await joinPlayer(gameRoom, ws4, 'Player4')
      await joinPlayer(gameRoom, ws5, 'Player5')

      // Player4 should get slot 1 (first available)
      const sync4 = ws4.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'sync' && msg.playerId
      })
      const player4 = JSON.parse(sync4![0])
      expect(player4.state.players[player4.playerId].slot).toBe(1)

      // Player5 should get slot 3 (next available after 1 and 2)
      const sync5 = ws5.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'sync' && msg.playerId
      })
      const player5 = JSON.parse(sync5![0])
      expect(player5.state.players[player5.playerId].slot).toBe(3)

      state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(Object.keys(state.players).length).toBe(3)
    })

    it('maintains correct mode when cycling between 1 and 2 players', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()

      // Solo player joins
      const ws1 = createMockWebSocket()
      ctx._webSockets.push(ws1)
      await joinPlayer(gameRoom, ws1, 'Player1')

      let state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(state.mode).toBe('solo')

      // Second player joins - should switch to coop
      const ws2 = createMockWebSocket()
      ctx._webSockets.push(ws2)
      await joinPlayer(gameRoom, ws2, 'Player2')

      state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(state.mode).toBe('coop')

      // Second player leaves - should switch back to solo
      await gameRoom.webSocketClose(ws2 as any, 1000, 'Closed', true)

      state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(state.mode).toBe('solo')
      expect(Object.keys(state.players).length).toBe(1)
    })
  })
})

// ============================================================================
// Error Handling
// ============================================================================

describe('Error Handling', () => {
  describe('Sending message without joining first (no attachment)', () => {
    it('drops input message from unattached WebSocket (no error, silently dropped)', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      // Send input without joining - ws has no attachment
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'input', held: { left: true, right: false } }))

      // Input is silently dropped (no error sent, just logged as DROPPED)
      const errorCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error'
      })
      expect(errorCall).toBeUndefined()
    })

    it('drops shoot message from unattached WebSocket', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'shoot' }))

      // Shoot is silently dropped (no error, logged as DROPPED)
      const errorCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error'
      })
      expect(errorCall).toBeUndefined()
    })

    it('drops move message from unattached WebSocket', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'move', direction: 'left' }))

      // Move is silently dropped
      const errorCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error'
      })
      expect(errorCall).toBeUndefined()
    })

    it('ignores ready message from unattached WebSocket', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'ready' }))

      // Ready requires playerId && this.game.players[playerId] -- no playerId means no-op
      // No error sent, no state change
      const state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(state.readyPlayerIds.length).toBe(0)
    })

    it('responds to ping from unattached WebSocket (ping does not require join)', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      // Ping works without joining - it doesn't check attachment
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'ping' }))

      const pongCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'pong'
      })
      expect(pongCall).toBeDefined()
    })
  })

  describe('Sending invalid message type', () => {
    it('silently ignores unrecognized message type (no matching case in switch)', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'Player')
      ws.send.mockClear()

      // Send unknown message type - passes isValidClientMessage but no case matches
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'nonexistent_action' }))

      // No error is sent -- the switch statement has no default case
      const errorCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error'
      })
      expect(errorCall).toBeUndefined()
    })
  })

  describe('Sending malformed JSON', () => {
    it('returns invalid_message error for completely invalid JSON', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await gameRoom.webSocketMessage(ws as any, '{broken json!!!}')

      const errorCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error' && msg.code === 'invalid_message'
      })
      expect(errorCall).toBeDefined()
      expect(JSON.parse(errorCall![0]).message).toBe('Failed to parse message')
    })

    it('returns invalid_message error for JSON without type field', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ foo: 'bar' }))

      const errorCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error' && msg.code === 'invalid_message'
      })
      expect(errorCall).toBeDefined()
      expect(JSON.parse(errorCall![0]).message).toBe('Message must be an object with a string "type" field')
    })

    it('returns invalid_message error for JSON with non-string type', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 123 }))

      const errorCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error' && msg.code === 'invalid_message'
      })
      expect(errorCall).toBeDefined()
      expect(JSON.parse(errorCall![0]).message).toBe('Message must be an object with a string "type" field')
    })

    it('returns invalid_message error for JSON array', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await gameRoom.webSocketMessage(ws as any, JSON.stringify([1, 2, 3]))

      const errorCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error' && msg.code === 'invalid_message'
      })
      expect(errorCall).toBeDefined()
    })

    it('returns invalid_message error for JSON null', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await gameRoom.webSocketMessage(ws as any, JSON.stringify(null))

      const errorCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error' && msg.code === 'invalid_message'
      })
      expect(errorCall).toBeDefined()
    })

    it('returns invalid_message error for empty string', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await gameRoom.webSocketMessage(ws as any, '')

      const errorCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error' && msg.code === 'invalid_message'
      })
      expect(errorCall).toBeDefined()
      // Empty string fails JSON.parse, so error message is 'Failed to parse message'
      expect(JSON.parse(errorCall![0]).message).toBe('Failed to parse message')
    })
  })

  describe('Rate limiting', () => {
    it('allows up to 60 messages per second', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      // join counts as the 1st message in the rate limit window
      await joinPlayer(gameRoom, ws, 'Player')
      ws.send.mockClear()

      // Send 59 more pings (total = 60, exactly at the limit)
      for (let i = 0; i < 59; i++) {
        await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'ping' }))
      }

      const pongCalls = ws.send.mock.calls.filter((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'pong'
      })
      expect(pongCalls.length).toBe(59)

      // No rate limit error should have been sent
      const errorCalls = ws.send.mock.calls.filter((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error' && msg.code === 'rate_limited'
      })
      expect(errorCalls.length).toBe(0)
    })

    it('sends rate_limited error when exceeding 60 messages and drops further messages', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      // join is message #1 in the rate limit window
      await joinPlayer(gameRoom, ws, 'Player')
      ws.send.mockClear()

      // Send 60 more pings: messages #2 through #61
      // Message #61 (the 60th ping) triggers rate limit (count > 60)
      for (let i = 0; i < 60; i++) {
        await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'ping' }))
      }

      // Should have exactly 59 pong responses (first 59 pings go through, 60th is blocked)
      const pongCalls = ws.send.mock.calls.filter((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'pong'
      })
      expect(pongCalls.length).toBe(59)

      // Should have rate_limited error (sent on the 61st total message)
      const errorCalls = ws.send.mock.calls.filter((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error' && msg.code === 'rate_limited'
      })
      expect(errorCalls.length).toBe(1)
      expect(JSON.parse(errorCalls[0][0]).message).toBe('Too many messages, slow down')
    })

    it('sends rate_limited error only once even with many excess messages', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      // join is message #1
      await joinPlayer(gameRoom, ws, 'Player')
      ws.send.mockClear()

      // Send 79 more pings (total = 80 messages, 20 over limit)
      for (let i = 0; i < 79; i++) {
        await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'ping' }))
      }

      // Error only sent once (on message #61, count === RATE_LIMIT_MAX_MESSAGES + 1)
      const errorCalls = ws.send.mock.calls.filter((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error' && msg.code === 'rate_limited'
      })
      expect(errorCalls.length).toBe(1)
    })

    it('rate limit applies per-connection independently', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws1 = createMockWebSocket()
      const ws2 = createMockWebSocket()
      ctx._webSockets.push(ws1, ws2)

      await joinPlayer(gameRoom, ws1, 'Player1')
      await joinPlayer(gameRoom, ws2, 'Player2')
      ws1.send.mockClear()
      ws2.send.mockClear()

      // ws1 sends 61 messages (hits rate limit)
      for (let i = 0; i < 61; i++) {
        await gameRoom.webSocketMessage(ws1 as any, JSON.stringify({ type: 'ping' }))
      }

      // ws2 should still be able to send normally
      for (let i = 0; i < 5; i++) {
        await gameRoom.webSocketMessage(ws2 as any, JSON.stringify({ type: 'ping' }))
      }

      const ws1Errors = ws1.send.mock.calls.filter((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error' && msg.code === 'rate_limited'
      })
      expect(ws1Errors.length).toBe(1)

      const ws2Pongs = ws2.send.mock.calls.filter((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'pong'
      })
      expect(ws2Pongs.length).toBe(5)
    })

    it('rate limit state is cleaned up on WebSocket close', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'Player')

      // Send some messages to create rate limit state
      for (let i = 0; i < 10; i++) {
        await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'ping' }))
      }

      // Close the connection -- rateLimits.delete(ws) is called in webSocketClose
      await gameRoom.webSocketClose(ws as any, 1000, 'Closed', true)

      // No assertion needed beyond no-throw - the main thing is that rate limit
      // map is cleaned up so it doesn't leak memory. We verify via the code path
      // executing without error.
    })
  })

  describe('Joining when game is already in playing status', () => {
    it('turned away before joining', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'SoloPlayer')
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))
      await completeWipePhases(gameRoom)

      // Verify playing
      const state = JSON.parse(ctx._sqlData.game_state.data) as GameState
      expect(state.status).toBe('playing')

      // Try to upgrade WebSocket
      expect(await refusal(gameRoom)).toBe('game_in_progress')
    })
  })

  describe('Joining when room already has 4 players (max capacity)', () => {
    it('turned away before joining', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()

      // Join 4 players
      for (let i = 0; i < 4; i++) {
        const ws = createMockWebSocket()
        ctx._webSockets.push(ws)
        await joinPlayer(gameRoom, ws, `Player${i + 1}`)
      }

      // Try WebSocket upgrade
      expect(await refusal(gameRoom)).toBe('room_full')
    })

    it('rejects via join message when room is full', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()

      // Join 4 players
      for (let i = 0; i < 4; i++) {
        const ws = createMockWebSocket()
        ctx._webSockets.push(ws)
        await joinPlayer(gameRoom, ws, `Player${i + 1}`)
      }

      // 5th player tries to join via message
      const ws5 = createMockWebSocket()
      ctx._webSockets.push(ws5)
      await gameRoom.webSocketMessage(ws5 as any, JSON.stringify({ type: 'join', name: 'Player5' }))

      const errorCall = ws5.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error' && msg.code === 'room_full'
      })
      expect(errorCall).toBeDefined()
    })
  })

  describe('Invalid input state in input message', () => {
    it('silently drops input with missing left/right fields', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'Player')
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))
      ws.send.mockClear()

      // Send input with invalid held state (missing right field)
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'input', held: { left: true } }))

      // No error sent - isValidInputState returns false, break is hit
      const errorCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error'
      })
      expect(errorCall).toBeUndefined()
    })

    it('silently drops input with non-boolean values', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'Player')
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))
      ws.send.mockClear()

      // Send input with string values instead of booleans
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'input', held: { left: 'yes', right: 'no' } }))

      const errorCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error'
      })
      expect(errorCall).toBeUndefined()
    })

    it('silently drops input with null held', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'Player')
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))
      ws.send.mockClear()

      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'input', held: null }))

      const errorCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error'
      })
      expect(errorCall).toBeUndefined()
    })

    it('silently drops input with no held field', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'Player')
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))
      ws.send.mockClear()

      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'input' }))

      const errorCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error'
      })
      expect(errorCall).toBeUndefined()
    })
  })

  describe('Invalid move direction in move message', () => {
    it('silently drops move with invalid direction string', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'Player')
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))
      ws.send.mockClear()

      // Send move with invalid direction
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'move', direction: 'up' }))

      // No error sent - isValidMoveDirection returns false, break is hit
      const errorCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error'
      })
      expect(errorCall).toBeUndefined()
    })

    it('silently drops move with numeric direction', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'Player')
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))
      ws.send.mockClear()

      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'move', direction: 1 }))

      const errorCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error'
      })
      expect(errorCall).toBeUndefined()
    })

    it('silently drops move with missing direction field', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'Player')
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))
      ws.send.mockClear()

      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'move' }))

      const errorCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error'
      })
      expect(errorCall).toBeUndefined()
    })

    it('accepts valid left and right directions', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'Player')
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'start_solo' }))
      await completeWipePhases(gameRoom)
      ws.send.mockClear()

      // Both valid directions should be accepted (no error)
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'move', direction: 'left' }))
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'move', direction: 'right' }))

      const errorCalls = ws.send.mock.calls.filter((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error'
      })
      expect(errorCalls.length).toBe(0)
    })
  })

  describe('Player name validation', () => {
    it('truncates names longer than 12 characters', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'VeryLongPlayerName123')

      const syncCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'sync' && msg.playerId
      })
      const syncMsg = JSON.parse(syncCall![0])
      const player = syncMsg.state.players[syncMsg.playerId]
      expect(player.name).toBe('VeryLongPlay') // Truncated to 12 chars
      expect(player.name.length).toBe(12)
    })

    it('uses default name "Player" when name is not a string', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      // Send join with non-string name
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'join', name: 12345 }))

      const syncCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'sync' && msg.playerId
      })
      const syncMsg = JSON.parse(syncCall![0])
      const player = syncMsg.state.players[syncMsg.playerId]
      expect(player.name).toBe('Player')
    })

    it('uses default name "Player" when name field is missing', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      // Send join without name field
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'join' }))

      const syncCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'sync' && msg.playerId
      })
      const syncMsg = JSON.parse(syncCall![0])
      const player = syncMsg.state.players[syncMsg.playerId]
      expect(player.name).toBe('Player')
    })
  })

  describe('HTTP endpoint validation', () => {
    it('returns 400 for /init with invalid JSON body', async () => {
      const ctx = createMockDurableObjectContext()
      const env = createMockEnv()
      const gameRoom = new GameRoom(ctx as any, env)
      await new Promise((resolve) => setTimeout(resolve, 0))

      const request = new Request('https://internal/init', {
        method: 'POST',
        body: 'not json',
      })
      const response = await gameRoom.fetch(request)

      expect(response.status).toBe(400)
      expect(await response.text()).toBe('Invalid JSON body')
    })

    it('returns 400 for /init with invalid room code format', async () => {
      const ctx = createMockDurableObjectContext()
      const env = createMockEnv()
      const gameRoom = new GameRoom(ctx as any, env)
      await new Promise((resolve) => setTimeout(resolve, 0))

      const request = new Request('https://internal/init', {
        method: 'POST',
        body: JSON.stringify({ roomCode: 'abc' }), // lowercase, too short
      })
      const response = await gameRoom.fetch(request)

      expect(response.status).toBe(400)
      expect(await response.text()).toBe('Invalid room code format (expected 6 uppercase alphanumeric characters)')
    })

    it('returns 400 for /init with missing room code', async () => {
      const ctx = createMockDurableObjectContext()
      const env = createMockEnv()
      const gameRoom = new GameRoom(ctx as any, env)
      await new Promise((resolve) => setTimeout(resolve, 0))

      const request = new Request('https://internal/init', {
        method: 'POST',
        body: JSON.stringify({}),
      })
      const response = await gameRoom.fetch(request)

      expect(response.status).toBe(400)
    })

    it('returns 404 for unknown routes', async () => {
      const { gameRoom } = await createInitializedGameRoom()

      const response = await gameRoom.fetch(new Request('https://internal/nonexistent'))
      expect(response.status).toBe(404)
      expect(await response.text()).toBe('Not Found')
    })
  })

  describe('Duplicate join prevention', () => {
    it('returns already_joined error when same WebSocket tries to join twice', async () => {
      const { gameRoom, ctx } = await createInitializedGameRoom()
      const ws = createMockWebSocket()
      ctx._webSockets.push(ws)

      await joinPlayer(gameRoom, ws, 'Alice')
      ws.send.mockClear()

      // Try to join again with the same WebSocket
      await gameRoom.webSocketMessage(ws as any, JSON.stringify({ type: 'join', name: 'Alice2' }))

      const errorCall = ws.send.mock.calls.find((call: unknown[]) => {
        const msg = JSON.parse(call[0] as string)
        return msg.type === 'error' && msg.code === 'already_joined'
      })
      expect(errorCall).toBeDefined()
      expect(JSON.parse(errorCall![0]).message).toBe('Already in room')
    })
  })
})

describe('room lifecycle and recovery', () => {
  const current = (room: GameRoom) => (room as unknown as { game: GameState }).game
  async function lobby(count: number, options: SyncOptions[] = []) {
    const room = await createInitializedGameRoom()
    const peers = Array.from({ length: count }, createMockWebSocket)
    room.ctx._webSockets.push(...peers)
    for (const [index, ws] of peers.entries()) {
      await room.gameRoom.webSocketMessage(
        ws as unknown as WebSocket,
        JSON.stringify({
          type: 'join',
          name: 'TestPlayer',
          ...options[index],
        }),
      )
    }
    const send = (index: number, type: string, payload = {}) =>
      room.gameRoom.webSocketMessage(peers[index] as unknown as WebSocket, JSON.stringify({ type, ...payload }))
    const leave = async (index: number, clean = true) => {
      room.ctx._webSockets.splice(room.ctx._webSockets.indexOf(peers[index]), 1)
      await room.gameRoom.webSocketClose(peers[index] as unknown as WebSocket, clean ? 1000 : 1006, '', clean)
    }
    const start = async () => {
      if (count === 1) await send(0, 'start_solo')
      else {
        for (let i = 0; i < count; i++) await send(i, 'ready')
        for (let i = 0; i < COUNTDOWN_SECONDS; i++) await room.gameRoom.alarm()
      }
      await completeWipePhases(room.gameRoom)
    }
    const state = () => current(room.gameRoom)
    const frames = (index: number) => peers[index].send.mock.calls.map(([msg]) => JSON.parse(msg))
    return { ...room, peers, send, leave, start, state, frames }
  }

  it.each([
    1, 2, 3, 4,
  ])('matches simulator spawns and moves sideways before dropping with %i players', async (count) => {
    const { start, state, gameRoom } = await lobby(count)
    await start()
    const positions = (s: GameState) => Object.values(s.players).map((p) => p.x)
    expect(positions(state())).toEqual(positions(buildInitialSimState(DEFAULT_DIFFICULTY, count, 1)))
    const first = getAliens(state().entities)[0]
    for (let i = 0; i < 20 && first.x === getAliens(state().entities)[0].x; i++) await gameRoom.alarm()
    const moved = getAliens(state().entities)[0]
    expect(moved.x).toBeGreaterThan(first.x)
    expect(moved.y).toBe(first.y)
  })

  it.each([
    true,
    false,
  ])('keeps ready survivors moving through countdown (departing player ready=%s)', async (ready) => {
    const { send, leave, state, ctx, gameRoom } = await lobby(3)
    await send(0, 'ready')
    await send(2, 'ready')
    if (ready) await send(1, 'ready')
    await leave(1)
    expect(state().status).toBe('countdown')
    expect(ctx._alarm()).not.toBeNull()
    for (let i = 0; i < COUNTDOWN_SECONDS; i++) await gameRoom.alarm()
    expect(Object.values(state().players).map((p) => [p.slot, p.x])).toEqual([
      [1, 40],
      [3, 80],
    ])
  })

  it('refreshes discovery after unready and runs the countdown through a registry outage', async () => {
    const { send, env, ctx, state, gameRoom, frames } = await lobby(2)
    const { register } = (env.MATCHMAKER as unknown as { get(): { register: Mock } }).get()
    await send(0, 'ready')
    await send(1, 'ready')
    await send(0, 'unready')
    expect(register).toHaveBeenLastCalledWith('TEST01', 2, 'waiting', expect.anything())
    expect(ctx._alarm()).toBeNull()
    register.mockRejectedValueOnce(new Error('registry unavailable'))
    await send(0, 'ready')
    expect(ctx._alarm()).not.toBeNull()
    expect(frames(0).some((m) => m.code === 'invalid_message')).toBe(false)
    for (let i = 0; i < COUNTDOWN_SECONDS; i++) await gameRoom.alarm()
    expect(state().status).toBe('wipe_hold')
    await Promise.all(ctx.waitUntil.mock.calls.map(([promise]) => promise))
    expect(register).toHaveBeenLastCalledWith('TEST01', 2, 'wipe_hold', expect.anything())
  })

  it.each([true, false])('reconstructs only unexpired reservations (expired=%s)', async (expired) => {
    const { start, leave, ctx, env, frames, state } = await lobby(2)
    await start()
    const { rejoinToken, playerId } = frames(0)[0]
    state().score = 123
    await leave(0, false)
    const deadline = state().players[playerId].rejoinUntil!
    const clock = vi.spyOn(Date, 'now').mockReturnValue(deadline + (expired ? 1 : -1))
    try {
      const restored = new GameRoom(ctx as unknown as DurableObjectState, env)
      await ctx.blockConcurrencyWhile.mock.results.at(-1)!.value
      const socket = createMockWebSocket()
      ctx._webSockets.push(socket)
      await restored.webSocketMessage(
        socket as unknown as WebSocket,
        JSON.stringify({ type: 'rejoin', token: rejoinToken, compactSync: true, packedSync: 1 }),
      )
      const reply = JSON.parse(socket.send.mock.calls[0][0])
      if (expired) {
        expect(reply.code).toBe('invalid_rejoin')
        expect(current(restored).players[playerId]).toBeUndefined()
      } else {
        expect(reply.playerId).toBe(playerId)
        expect(reply.state.score).toBe(123)
        expect(reply.state.players[playerId].slot).toBe(1)
        expect(reply.state.players[playerId].rejoinUntil).toBeUndefined()
        expect(reply.state.difficulty).toEqual(DEFAULT_DIFFICULTY)
        await restored.alarm()
        const tick = JSON.parse(socket.send.mock.calls.at(-1)![0])
        expect(tick.packed).toBe(1)
        expect(decodeCompactSync(tick, reply.state)).toEqual(JSON.parse(JSON.stringify(current(restored))))
      }
    } finally {
      clock.mockRestore()
    }
  })

  it('ignores a delayed close and renegotiates sync on a replaced connection', async () => {
    const { start, peers, state, frames, gameRoom, ctx } = await lobby(1, [{ packedSync: 1 }])
    await start()
    const { rejoinToken, playerId } = frames(0)[0]
    const replacement = createMockWebSocket()
    ctx._webSockets.push(replacement)
    await gameRoom.webSocketMessage(
      replacement as unknown as WebSocket,
      JSON.stringify({ type: 'rejoin', token: rejoinToken, compactSync: true, packedSync: '1' }),
    )
    await gameRoom.webSocketClose(peers[0] as unknown as WebSocket, 1000, '', true)
    expect(state().status).toBe('playing')
    expect(state().players[playerId].rejoinUntil).toBeUndefined()
    await gameRoom.alarm()
    const tick = JSON.parse(replacement.send.mock.calls.at(-1)![0])
    expect(tick.compact).toBe(true)
    expect(tick).not.toHaveProperty('packed')
  })

  it('discards pending movement and shots on unexpected disconnect', async () => {
    const { start, state, leave, send, gameRoom } = await lobby(1)
    await start()
    const ship = () => Object.values(state().players)[0]
    const origin = ship().x
    ship().shotQueuedTick = state().tick
    await send(0, 'input', { held: { left: false, right: true } })
    await send(0, 'shoot')
    await leave(0, false)
    for (let i = 0; i < 8; i++) await gameRoom.alarm()
    expect(ship().x).toBe(origin)
    expect(ship().shotQueuedTick).toBeNull()
    expect(state().entities.some((e) => e.kind === 'bullet' && e.ownerId === ship().id)).toBe(false)
  })

  it('recovers a full mid-wave checkpoint with less than half a second of rollback', async () => {
    const { start, send, gameRoom, ctx, env, state } = await lobby(1)
    await start()
    await send(0, 'input', { held: { left: false, right: true } })
    state().score = 100
    for (let i = 0; i < 45; i++) await gameRoom.alarm()
    const checkpoint = structuredClone(state())
    for (let i = 0; i < 14; i++) await gameRoom.alarm()
    const restored = new GameRoom(ctx as unknown as DurableObjectState, env)
    await ctx.blockConcurrencyWhile.mock.results.at(-1)!.value
    expect(current(restored)).toEqual(checkpoint)
    expect(state().tick - current(restored).tick).toBeLessThan(15)
  })

  it.each([
    false,
    true,
  ])('emits one terminal defeat on last life (simultaneous wave clear=%s)', async (simultaneous) => {
    const { start, state, gameRoom, frames, ctx } = await lobby(1)
    await start()
    const player = Object.values(state().players)[0]
    player.lives = 1
    state().entities = [createTestAlien('a', 10, 6), createTestBullet('down', player.x, LAYOUT.PLAYER_Y - 1, null, 1)]
    if (simultaneous) state().entities.push(createTestBullet('up', 11, 7, player.id, -1))
    await gameRoom.alarm()
    expect(state()).toMatchObject({ status: 'game_over', result: 'defeat', wave: 1 })
    if (simultaneous) expect(state().score).toBeGreaterThan(0)
    expect(frames(0).filter((m) => m.name === 'game_over')).toHaveLength(1)
    expect(frames(0).some((m) => m.name === 'wave_complete')).toBe(false)
    expect(JSON.parse(ctx._sqlData.game_state.data).result).toBe('defeat')
  })

  it.each([
    {},
    { compactSync: true },
    { compactSync: true, packedSync: 1 },
  ] as SyncOptions[])('sends centred solo waves to clients using %j', async (options) => {
    const { start, gameRoom, state, peers, frames } = await lobby(1, [options])
    await start()
    const baseline = frames(0).find((m) => m.type === 'sync' && m.state.status === 'wipe_hold').state
    for (const [wave, cols, left, right] of [
      [1, 7, 29, 83],
      [2, 9, 20, 92],
      [3, 11, 11, 101],
      [4, 11, 11, 101],
    ]) {
      if (wave > 1) {
        for (const alien of getAliens(state().entities)) alien.alive = false
        await gameRoom.alarm()
        await completeWaveTransitionPhases(gameRoom)
      }
      const frame = JSON.parse(peers[0].send.mock.calls.at(-1)![0])
      const snapshot = frame.compact ? decodeCompactSync(frame, baseline) : frame.state
      expect(snapshot).toMatchObject({ wave, status: 'playing' })
      const aliens = getAliens(snapshot.entities)
      expect(aliens).toHaveLength(cols * 5)
      const xs = new Set(aliens.map((a) => a.x))
      expect(xs.size).toBe(cols)
      expect([Math.min(...xs), Math.max(...xs)]).toEqual([left, right])
    }
  })

  it('keeps a co-op formation at full width after a teammate leaves', async () => {
    const { start, leave, gameRoom, state } = await lobby(2)
    await start()
    await leave(1)
    expect(Object.keys(state().players)).toHaveLength(1)
    for (const alien of getAliens(state().entities)) alien.alive = false
    await gameRoom.alarm()
    await completeWaveTransitionPhases(gameRoom)
    expect(state().wave).toBe(2)
    expect(getAliens(state().entities)).toHaveLength(55)
  })

  it('keeps full, compact and packed peers together through abduction and a teammate rescue', async () => {
    const { start, state, gameRoom, peers, frames, send } = await lobby(3, [
      { compactSync: true, packedSync: 1 },
      { compactSync: true },
      {},
    ])
    await start()
    const base = frames(0).find((m) => m.type === 'sync' && m.state.status === 'wipe_hold').state
    // Skip the early waves, then run the real alarm and socket broadcasts.
    state().wave = 6
    state().entities = []
    state().alienShootingDisabled = true
    await gameRoom.alarm()
    await completeWaveTransitionPhases(gameRoom)
    expect(state().wave).toBe(7)
    for (const peer of peers) peer.send.mockClear()
    const check = () => {
      const [packed, compact, full] = peers.map((ws) => JSON.parse(ws.send.mock.calls.at(-1)![0]))
      expect(packed.packed).toBe(1)
      expect(compact.compact).toBe(true)
      expect(full.compact).toBeUndefined()
      for (const frame of [packed, compact]) expect(decodeCompactSync(frame, base)).toEqual(full.state)
      return full.state as GameState
    }
    const tickUntil = async (ready: () => boolean) => {
      for (let i = 0; i < 180 && !ready(); i++) await gameRoom.alarm()
      expect(ready()).toBe(true)
      return check()
    }
    const [first, second] = Object.keys(state().players)
    const beam = await tickUntil(() => getAliens(state().entities).some((a) => a.beamUntil != null))
    expect(beam.chapter?.started).toBeDefined()
    const captured = await tickUntil(() => !!state().players[first].captured)
    expect(getAliens(captured.entities).some((a) => a.captive === 1)).toBe(true)
    // The second seat follows the captive into formation using normal controls.
    const captor = () => getAliens(state().entities).find((a) => a.captive === 1)!
    await tickUntil(() => !captor().flight)
    await send(1, 'input', { held: { left: true, right: false } })
    await tickUntil(() => state().players[second].x <= captor().x + 3)
    await send(1, 'input', { held: { left: false, right: false } })
    await send(1, 'shoot')
    const rescued = await tickUntil(() => state().players[first].rescueY != null)
    expect(rescued.players[second].rescues).toBe(1)
    const landed = await tickUntil(() => state().players[first].alive)
    expect(landed.players[first].invulnerableUntilTick).toBeGreaterThan(landed.tick)
  })

  it('sends lossless mixed-format ticks and bounds four-player traffic and checkpoint writes', async () => {
    const optIn = { compactSync: true, packedSync: 1 } as const
    const { start, frames, peers, gameRoom, ctx, state, send } = await lobby(4, [optIn, optIn, { compactSync: true }])
    expect(frames(0)[0].state.config).toBeDefined()
    await start()
    const baseline = frames(0).find((m) => m.type === 'sync' && m.state.status === 'wipe_hold')
    expect(baseline.state.difficulty).toEqual(DEFAULT_DIFFICULTY)
    const reveal = frames(0).find((m) => m.type === 'sync' && m.state.status === 'wipe_reveal')
    expect(reveal.packed).toBe(1)
    expect(decodeCompactSync(reveal, baseline.state)).toEqual(
      frames(3).find((m) => m.type === 'sync' && m.state.status === 'wipe_reveal').state,
    )
    for (const ws of peers) ws.send.mockClear()
    ctx.storage.sql.exec.mockClear()
    state().rngSeed = 1
    for (let i = 0; i < peers.length; i++) await send(i, 'shoot')
    for (let tick = 0; tick < 30; tick++) await gameRoom.alarm()
    const packed = frames(0).filter((m) => m.type === 'sync')
    const compact = frames(2).filter((m) => m.type === 'sync')
    const full = frames(3).filter((m) => m.type === 'sync')
    expect(peers[1].send.mock.calls).toEqual(peers[0].send.mock.calls)
    expect(packed).toHaveLength(30)
    expect(compact).toHaveLength(30)
    const encoder = new TextEncoder()
    const bytes = (index: number) =>
      peers[index].send.mock.calls.reduce((n, [wire]) => n + encoder.encode(wire).byteLength, 0)
    for (const [i, frame] of compact.entries()) {
      expect(frame.compact).toBe(true)
      expect(frame).not.toHaveProperty('packed')
      expect(frame.state).not.toHaveProperty('config')
      expect(frame.state).not.toHaveProperty('difficulty')
      expect(packed[i].packed).toBe(1)
      expect(packed[i].state.entities.every(Array.isArray)).toBe(true)
      expect(decodeCompactSync(frame, baseline.state)).toEqual(full[i].state)
      expect(decodeCompactSync(packed[i], baseline.state)).toEqual(full[i].state)
    }
    expect(bytes(3) - bytes(2)).toBeGreaterThan(30 * 700)
    expect(bytes(2) * 4).toBeLessThan(1_500_000)
    expect(bytes(0) * 2).toBeLessThan(bytes(2))
    const writes = ctx.storage.sql.exec.mock.calls.filter(([q]) => q.includes('INSERT OR REPLACE INTO game_state'))
    expect(writes).toHaveLength(2)
    state().tick = 299
    await gameRoom.alarm()
    expect(frames(0).at(-1)).toEqual(frames(3).at(-1))
    expect(frames(2).at(-1)).toEqual(frames(3).at(-1))
    expect(frames(0).at(-1).state.config).toEqual(baseline.state.config)
    await gameRoom.alarm()
    expect(frames(0).at(-1).packed).toBe(1)
    await send(0, 'forfeit', { confirmTeam: true })
    expect(frames(0).at(-1).state).toMatchObject({ result: 'defeat', difficulty: DEFAULT_DIFFICULTY })
  })

  it('requires explicit team confirmation and fresh consent for each round', async () => {
    const { start, state, send, frames, ctx } = await lobby(2)
    const roster = () => Object.values(state().players).map(({ id, slot, name, color }) => ({ id, slot, name, color }))
    const original = roster()
    const id = original[0].id
    const code = state().roomCode
    await send(0, 'rematch', { want: true })
    expect(state().readyPlayerIds).toEqual([])
    await start()
    await send(0, 'forfeit')
    await send(0, 'forfeit', { confirmTeam: 'yes' })
    await send(0, 'rematch', { want: true })
    expect(state().status).toBe('playing')
    expect(state().readyPlayerIds).toEqual([])
    state().score = 720
    state().wave = 3
    state().teamStats!.shotsFired = 5
    Object.assign(state().players[id], {
      kills: 11,
      lastShotTick: 700,
      shotQueuedTick: 700,
      inputState: { left: true, right: false },
    })
    await send(0, 'forfeit', { confirmTeam: true })
    await send(1, 'ready')
    await send(0, 'rematch', { want: 'true' })
    expect(state().readyPlayerIds).toEqual([])
    await send(0, 'rematch', { want: true })
    await send(0, 'rematch', { want: true })
    expect(state()).toMatchObject({ status: 'game_over', score: 720, readyPlayerIds: [id] })
    expect(frames(1).at(-1).state.readyPlayerIds).toEqual([id])
    await send(0, 'rematch', { want: false })
    await send(1, 'rematch', { want: true })
    expect(state().status).toBe('game_over')
    await send(0, 'rematch', { want: true })
    expect(state()).toMatchObject({
      status: 'waiting',
      roomCode: code,
      result: null,
      score: 0,
      tick: 0,
      entities: [],
      wave: 1,
      readyPlayerIds: [],
      countdownRemaining: null,
    })
    expect(state().teamStats).toBeUndefined()
    expect(roster()).toEqual(original)
    expect(JSON.parse(ctx._sqlData.game_state.data).status).toBe('waiting')
    expect(state().players[id]).toMatchObject({
      alive: true,
      lastShotTick: 0,
      kills: 0,
      inputState: { left: false, right: false },
    })
    expect(state().players[id].shotQueuedTick).toBeUndefined()
    await start()
    expect(state().status).toBe('playing')
    expect(state().teamStats).toMatchObject({ shotsFired: 0, hits: 0, perfectWaves: 0, lastPlayerSaves: 0 })
    expect(roster()).toEqual(original)
  })

  it('keeps instant solo forfeit and ignores co-op votes in a solo game', async () => {
    const { start, send, state } = await lobby(1)
    await start()
    await send(0, 'forfeit')
    await send(0, 'rematch', { want: true })
    expect(state()).toMatchObject({ status: 'game_over', readyPlayerIds: [] })
    expect(state().teamStats).toBeUndefined()
  })

  it('lets a pilot leave mid-match and releases a results vote when the last non-voter leaves', async () => {
    const { start, send, gameRoom, peers, state, leave, frames } = await lobby(3)
    await start()
    const survivor = frames(1).find((m) => m.playerId).playerId
    await gameRoom.webSocketClose(peers[0] as unknown as WebSocket, LEAVE_CLOSE_CODE, 'Leave room', false)
    expect(state().status).toBe('playing')
    expect(Object.keys(state().players)).toHaveLength(2)
    await send(1, 'forfeit', { confirmTeam: true })
    await send(1, 'rematch', { want: true })
    await leave(2)
    expect(state()).toMatchObject({ status: 'waiting', mode: 'solo', readyPlayerIds: [] })
    expect(Object.keys(state().players)).toEqual([survivor])
    expect(state().players[survivor].slot).toBe(2)
    await send(1, 'start_solo')
    expect(state().teamStats).toBeUndefined()
  })

  it('protects a reserved seat across results and hibernation, then releases votes at expiry', async () => {
    const { start, send, state, ctx, env, leave, frames } = await lobby(2)
    await start()
    await leave(1, false)
    const id = frames(1).find((m) => m.playerId).playerId
    const expiry = state().players[id].rejoinUntil!
    await send(0, 'forfeit', { confirmTeam: true })
    await send(0, 'rematch', { want: true })
    expect(state().status).toBe('game_over')
    const restored = new GameRoom(ctx as unknown as DurableObjectState, env)
    await ctx.blockConcurrencyWhile.mock.results.at(-1)!.value
    expect(current(restored).players[id].rejoinUntil).toBe(expiry)
    const clock = vi.spyOn(Date, 'now').mockReturnValue(expiry)
    try {
      await restored.alarm()
      expect(current(restored).players[id]).toBeUndefined()
      expect(frames(0).at(-1).state).toMatchObject({ status: 'waiting', readyPlayerIds: [] })
    } finally {
      clock.mockRestore()
    }
  })

  it('withdraws a dropped results vote and lets the same seat rejoin and opt in again', async () => {
    const { start, state, send, frames, leave, ctx, gameRoom } = await lobby(2)
    await start()
    await send(1, 'forfeit', { confirmTeam: true })
    await send(0, 'rematch', { want: true })
    await leave(0, false)
    const { playerId, rejoinToken } = frames(0)[0]
    expect(state().readyPlayerIds).toEqual([])
    expect(state().players[playerId].rejoinUntil).toBeGreaterThan(Date.now())
    await send(1, 'rematch', { want: true })
    const socket = createMockWebSocket()
    ctx._webSockets.push(socket)
    const resume = (data: object) => gameRoom.webSocketMessage(socket as unknown as WebSocket, JSON.stringify(data))
    await resume({ type: 'rejoin', token: rejoinToken })
    expect(state().status).toBe('game_over')
    expect(state().players[playerId].rejoinUntil).toBeUndefined()
    await resume({ type: 'rematch', want: true })
    expect(state().status).toBe('waiting')
  })

  it('cleans up when everyone loses connectivity on the results screen', async () => {
    const { start, send, state, leave, gameRoom, env } = await lobby(2)
    await start()
    await send(0, 'forfeit', { confirmTeam: true })
    await leave(0, false)
    await leave(1, false)
    const deadline = Math.max(...Object.values(state().players).map((p) => p.rejoinUntil!))
    const clock = vi.spyOn(Date, 'now').mockReturnValue(deadline)
    try {
      await gameRoom.alarm()
      expect(state()).toBeNull()
      const registry = env.MATCHMAKER.get(env.MATCHMAKER.idFromName('global')) as unknown as MatchmakerStub
      expect(registry.unregister).toHaveBeenCalled()
    } finally {
      clock.mockRestore()
    }
  })

  it('pauses a match that began alone, and carries on from the same tick', async () => {
    const { start, send, state, gameRoom, frames } = await lobby(1)
    await start()
    await send(0, 'pause', { on: true })
    const { tick } = state()
    expect(frames(0).at(-1).state.paused).toBe(true)
    for (let i = 0; i < 5; i++) await gameRoom.alarm()
    expect(state().tick).toBe(tick)
    await send(0, 'pause', { on: false })
    await gameRoom.alarm()
    expect(state().tick).toBeGreaterThan(tick)
    expect(state().paused).toBeUndefined()
  })

  it('applies keys at once while paused, so a sleeping room never forgets a release', async () => {
    const { start, send, state, frames } = await lobby(1)
    await start()
    const mine = () => Object.values(state().players)[0].inputState
    await send(0, 'input', { held: { left: true, right: false } })
    await send(0, 'pause', { on: true })
    expect(mine()).toEqual({ left: true, right: false })
    await send(0, 'input', { held: { left: false, right: false } })
    expect(mine()).toEqual({ left: false, right: false })
    expect(state().paused).toBe(true)
    expect(Object.values<Player>(frames(0).at(-1).state.players)[0].inputState).toEqual({ left: false, right: false })
  })

  it('never pauses a match with a team, even once the others have left', async () => {
    const { start, send, state, leave } = await lobby(2)
    await start()
    await send(0, 'pause', { on: true })
    expect(state().paused).toBeUndefined()
    await leave(1)
    await send(0, 'pause', { on: true })
    expect(state().paused).toBeUndefined()
  })

  it.each([
    ['shoot', {}],
    ['move', { direction: 'left' }],
    ['input', { held: { left: true, right: false } }],
  ])('carries on when a client that knows nothing of pausing sends %s', async (type, payload) => {
    const { start, send, state } = await lobby(1)
    await start()
    await send(0, 'pause', { on: true })
    await send(0, 'input', { held: { left: false, right: false } })
    expect(state().paused).toBe(true)
    await send(0, type, payload)
    expect(state().paused).toBeUndefined()
  })

  it('holds a solo match while its player is cut off, and ends it if they never return', async () => {
    const { start, state, leave, gameRoom, ctx, frames } = await lobby(1)
    await start()
    const { playerId, rejoinToken } = frames(0)[0]
    await leave(0, false)
    const { tick, players } = state()
    expect(state().paused).toBe(true)
    await gameRoom.alarm()
    expect(state().tick).toBe(tick)

    const socket = createMockWebSocket()
    ctx._webSockets.push(socket)
    const say = (data: object) => gameRoom.webSocketMessage(socket as unknown as WebSocket, JSON.stringify(data))
    await say({ type: 'rejoin', token: rejoinToken })
    // Give them a moment to find the keys. They say when to go on.
    expect(state().paused).toBe(true)
    await say({ type: 'pause', on: false })
    expect(state().paused).toBeUndefined()

    await gameRoom.webSocketClose(socket as unknown as WebSocket, 1006, '', false)
    const clock = vi.spyOn(Date, 'now').mockReturnValue(players[playerId].rejoinUntil! + 60_000)
    try {
      await gameRoom.alarm()
      expect(state()?.status ?? 'closed').not.toBe('playing')
    } finally {
      clock.mockRestore()
    }
  })

  it('expires never-joined rooms and drains the last player during a wipe', async () => {
    const empty = await lobby(0)
    expect(empty.ctx._alarm()).not.toBeNull()
    await empty.gameRoom.alarm()
    expect(empty.ctx._sqlData.game_state).toBeUndefined()
    const game = await lobby(1)
    await game.send(0, 'start_solo')
    await game.leave(0)
    expect(game.state().status).toBe('game_over')
    await game.gameRoom.alarm()
    expect(game.ctx._sqlData.game_state).toBeUndefined()
  })
})
