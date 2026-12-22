// The pace of a running match, with real scheduling and fake time.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { GameState } from '../../shared/types'
import { GameRoom, type Env } from './GameRoom'

const STORAGE_WRITE_MS = 45 // Measured on the live server.

let saved: { data: string; next_entity_id: number } | undefined
let alarm: number | null
let alarmWrites: number
let calls: string[]
let room: GameRoom

const game = () => (room as unknown as { game: GameState }).game
const socket = {
  attachment: null as unknown,
  send: (data: string) => void (data.includes('"sync"') && calls.push('send')),
  close() {},
  serializeAttachment: (a: unknown) => void (socket.attachment = a),
  deserializeAttachment: () => socket.attachment,
}
const ctx = {
  storage: {
    sql: {
      exec(query: string, ...params: unknown[]) {
        if (query.includes('INTO game_state')) {
          saved = { data: params[0] as string, next_entity_id: params[1] as number }
          calls.push('save')
        }
        return { toArray: () => (query.startsWith('SELECT data') && saved ? [saved] : []) }
      },
    },
    async setAlarm(time: number) {
      alarmWrites++
      await new Promise((done) => setTimeout(done, STORAGE_WRITE_MS))
      alarm = time
    },
    getAlarm: async () => alarm,
    deleteAlarm: async () => void (alarm = null),
  },
  blockConcurrencyWhile: (fn: () => Promise<unknown>) => fn(),
  getWebSockets: () => [socket],
  setWebSocketAutoResponse() {},
  getWebSocketAutoResponseTimestamp: () => null,
  waitUntil() {},
}
const matchmaker = { register: async () => ({ ok: true }), unregister: async () => {} }
const env = { MATCHMAKER: { idFromName: () => 'm', get: () => matchmaker } } as unknown as Env

/** Let time pass, delivering the alarm when it is due. */
async function pass(ms: number) {
  for (let t = 0; t < ms; t++) {
    await vi.advanceTimersByTimeAsync(1)
    if (alarm !== null && alarm <= Date.now()) {
      alarm = null
      void room.alarm()
    }
  }
}

/** Time passes while the room handles a request. */
async function during(work: Promise<unknown>) {
  await pass(100)
  await work
}

beforeEach(async () => {
  vi.restoreAllMocks() // Give the room its real timer back.
  vi.useFakeTimers()
  vi.spyOn(console, 'log').mockImplementation(() => {})
  saved = undefined
  alarm = null
  alarmWrites = 0
  calls = []
  socket.attachment = null
  room = new GameRoom(ctx as never, env)
  await during(room.fetch(new Request('https://internal/init', { method: 'POST', body: '{"roomCode":"LOOP01"}' })))
  await during(room.webSocketMessage(socket as never, '{"type":"join","name":"T"}'))
  await during(room.webSocketMessage(socket as never, '{"type":"start_solo"}'))
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('keeps 30 ticks a second however slow storage is', async () => {
  const from = game().tick
  await pass(9900)
  expect(game().tick - from).toBeGreaterThanOrEqual(299)
  expect(game().tick - from).toBeLessThanOrEqual(301)
  expect(alarmWrites).toBeLessThan(5)
})

it('sends each tick before saving it, so the save cannot delay it', async () => {
  calls = []
  await pass(1000)
  expect(calls).toContain('save')
  for (const [i, call] of calls.entries()) if (call === 'save') expect(calls[i - 1]).toBe('send')
})

it('restarts an evicted match from the watchdog', async () => {
  await pass(1000)
  const before = game().tick
  vi.clearAllTimers()
  await pass(6000)
  expect(game().tick - before).toBeGreaterThan(20)
})

it('resumes a match at once when a message wakes the room', async () => {
  await pass(1000)
  const before = game().tick
  vi.clearAllTimers()
  room = new GameRoom(ctx as never, env)
  await pass(500)
  // The save can be up to 14 ticks old.
  expect(game().tick).toBeGreaterThan(before - 15 + 13)
})

it('carries on after a stall without rushing through the missed ticks', async () => {
  const before = game().tick
  vi.setSystemTime(Date.now() + 900)
  await pass(330)
  expect(game().tick - before).toBeLessThanOrEqual(12)
})

it('stops when the match ends, and logs the pace it kept', async () => {
  await pass(5000)
  const log = vi.mocked(console.log)
  log.mockClear()
  await room.webSocketMessage(socket as never, '{"type":"forfeit"}')
  const ended = game().tick
  await pass(1000)
  expect(game().tick).toBe(ended)
  const over = log.mock.calls.map(([line]) => JSON.parse(line)).find((e) => e.event === 'game_over')
  expect(over.ticksPerSecond).toBeGreaterThan(29.5)
  expect(over.ticksPerSecond).toBeLessThan(31)
})
