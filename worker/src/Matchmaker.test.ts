// worker/src/Matchmaker.test.ts
// Unit tests for the Matchmaker Durable Object

import { describe, it, expect, vi } from 'vitest'
import { Matchmaker, MAX_TRACKED_ROOMS } from './Matchmaker'

// ============================================================================
// Mock DurableObjectState
// ============================================================================

function createMockState() {
  const storage = new Map<string, unknown>()

  return {
    storage: {
      get: vi.fn(async <T>(key: string): Promise<T | undefined> => {
        return storage.get(key) as T | undefined
      }),
      put: vi.fn(async (key: string, value: unknown): Promise<void> => {
        storage.set(key, value)
      }),
      delete: vi.fn(async (key: string): Promise<boolean> => {
        return storage.delete(key)
      }),
      list: vi.fn(async () => storage),
    },
    blockConcurrencyWhile: vi.fn(async <T>(fn: () => Promise<T>): Promise<T> => {
      return fn()
    }),
    // Get raw storage for assertions
    _storage: storage,
  }
}

// Helper to create a Matchmaker instance
async function createMatchmaker(
  initialRooms?: Record<string, { playerCount: number; status: string; updatedAt: number }>,
) {
  const mockState = createMockState()

  // Pre-populate storage if initial rooms provided
  if (initialRooms) {
    mockState._storage.set('rooms', initialRooms)
  }

  const matchmaker = new Matchmaker(mockState as any)

  // Wait for blockConcurrencyWhile to complete
  await new Promise((resolve) => setTimeout(resolve, 0))

  return { matchmaker, mockState }
}

// Helper to make requests
function createRequest(method: string, path: string, body?: object): Request {
  const url = `https://internal${path}`
  const options: RequestInit = { method }

  if (body) {
    options.body = JSON.stringify(body)
    options.headers = { 'Content-Type': 'application/json' }
  }

  return new Request(url, options)
}

// Type for find response
interface FindResponse {
  roomCode: string | null
}

// Type for info response
interface InfoResponse {
  roomCode: string
  playerCount: number
  status: string
  updatedAt: number
}

// ============================================================================
// Room Registration Tests (POST /register)
// ============================================================================

describe('POST /register', () => {
  it('adds new room to registry', async () => {
    const { matchmaker, mockState } = await createMatchmaker()

    const request = createRequest('POST', '/register', {
      roomCode: 'ABC123',
      playerCount: 1,
      status: 'waiting',
    })

    const response = await matchmaker.fetch(request)

    expect(response.status).toBe(200)
    expect(await response.text()).toBe('OK')

    // Verify storage was updated
    expect(mockState.storage.put).toHaveBeenCalled()
    const storedRooms = mockState._storage.get('rooms') as Record<string, unknown>
    expect(storedRooms.ABC123).toBeDefined()
    expect(storedRooms.ABC123).toMatchObject({
      playerCount: 1,
      status: 'waiting',
    })
  })

  it('updates existing room info', async () => {
    const { matchmaker, mockState } = await createMatchmaker({
      ABC123: { playerCount: 1, status: 'waiting', updatedAt: Date.now() - 1000 },
    })

    const request = createRequest('POST', '/register', {
      roomCode: 'ABC123',
      playerCount: 2,
      status: 'waiting',
    })

    await matchmaker.fetch(request)

    const storedRooms = mockState._storage.get('rooms') as Record<string, any>
    expect(storedRooms.ABC123.playerCount).toBe(2)
  })

  it('adds to openRooms when status=waiting and playerCount<4', async () => {
    const { matchmaker } = await createMatchmaker()

    await matchmaker.fetch(
      createRequest('POST', '/register', {
        roomCode: 'OPEN01',
        playerCount: 2,
        status: 'waiting',
      }),
    )

    // Verify by finding the room
    const findResponse = await matchmaker.fetch(createRequest('GET', '/find'))
    const findResult = (await findResponse.json()) as FindResponse as FindResponse

    expect(findResult.roomCode).toBe('OPEN01')
  })

  it('removes from openRooms when status is not waiting', async () => {
    const { matchmaker } = await createMatchmaker({
      PLAY01: { playerCount: 2, status: 'waiting', updatedAt: Date.now() },
    })

    // First verify it's findable
    let findResponse = await matchmaker.fetch(createRequest('GET', '/find'))
    let findResult = (await findResponse.json()) as FindResponse as FindResponse
    expect(findResult.roomCode).toBe('PLAY01')

    // Update to playing status
    await matchmaker.fetch(
      createRequest('POST', '/register', {
        roomCode: 'PLAY01',
        playerCount: 2,
        status: 'playing',
      }),
    )

    // Should no longer be findable
    findResponse = await matchmaker.fetch(createRequest('GET', '/find'))
    findResult = (await findResponse.json()) as FindResponse
    expect(findResult.roomCode).toBeNull()
  })

  it('removes from openRooms when playerCount>=4', async () => {
    const { matchmaker } = await createMatchmaker({
      FULL01: { playerCount: 2, status: 'waiting', updatedAt: Date.now() },
    })

    // Update to full room
    await matchmaker.fetch(
      createRequest('POST', '/register', {
        roomCode: 'FULL01',
        playerCount: 4,
        status: 'waiting',
      }),
    )

    // Should no longer be findable
    const findResponse = await matchmaker.fetch(createRequest('GET', '/find'))
    const findResult = (await findResponse.json()) as FindResponse as FindResponse
    expect(findResult.roomCode).toBeNull()
  })
})

// ============================================================================
// Room Unregistration Tests (POST /unregister)
// ============================================================================

describe('POST /unregister', () => {
  it('removes room from registry', async () => {
    const { matchmaker, mockState } = await createMatchmaker({
      DEL001: { playerCount: 1, status: 'waiting', updatedAt: Date.now() },
    })

    await matchmaker.fetch(
      createRequest('POST', '/unregister', {
        roomCode: 'DEL001',
      }),
    )

    const storedRooms = mockState._storage.get('rooms') as Record<string, unknown>
    expect(storedRooms.DEL001).toBeUndefined()
  })

  it('removes from openRooms', async () => {
    const { matchmaker } = await createMatchmaker({
      DEL002: { playerCount: 1, status: 'waiting', updatedAt: Date.now() },
    })

    // Verify it's findable first
    let findResponse = await matchmaker.fetch(createRequest('GET', '/find'))
    let findResult = (await findResponse.json()) as FindResponse as FindResponse
    expect(findResult.roomCode).toBe('DEL002')

    // Unregister
    await matchmaker.fetch(
      createRequest('POST', '/unregister', {
        roomCode: 'DEL002',
      }),
    )

    // Should no longer be findable
    findResponse = await matchmaker.fetch(createRequest('GET', '/find'))
    findResult = (await findResponse.json()) as FindResponse
    expect(findResult.roomCode).toBeNull()
  })

  it('returns OK even for non-existent room', async () => {
    const { matchmaker } = await createMatchmaker()

    const response = await matchmaker.fetch(
      createRequest('POST', '/unregister', {
        roomCode: 'NOTEXIST',
      }),
    )

    expect(response.status).toBe(200)
    expect(await response.text()).toBe('OK')
  })
})

// ============================================================================
// Find Open Room Tests (GET /find)
// ============================================================================

describe('GET /find', () => {
  it('returns first available open room', async () => {
    const { matchmaker } = await createMatchmaker({
      ROOM01: { playerCount: 1, status: 'waiting', updatedAt: Date.now() },
      ROOM02: { playerCount: 2, status: 'waiting', updatedAt: Date.now() },
    })

    const response = await matchmaker.fetch(createRequest('GET', '/find'))
    const result = (await response.json()) as InfoResponse

    expect(response.status).toBe(200)
    expect(result.roomCode).toBeDefined()
    expect(['ROOM01', 'ROOM02']).toContain(result.roomCode)
  })

  it('returns roomCode: null when no open rooms', async () => {
    const { matchmaker } = await createMatchmaker()

    const response = await matchmaker.fetch(createRequest('GET', '/find'))
    const result = (await response.json()) as InfoResponse

    expect(response.status).toBe(200)
    expect(result.roomCode).toBeNull()
  })

  it('cleans up stale rooms (updatedAt > 5 minutes ago)', async () => {
    const fiveMinutesAgo = Date.now() - 6 * 60 * 1000 // 6 minutes ago

    const { matchmaker, mockState } = await createMatchmaker({
      STALE1: { playerCount: 1, status: 'waiting', updatedAt: fiveMinutesAgo },
      FRESH1: { playerCount: 1, status: 'waiting', updatedAt: Date.now() },
    })

    const response = await matchmaker.fetch(createRequest('GET', '/find'))
    const result = (await response.json()) as InfoResponse

    expect(result.roomCode).toBe('FRESH1')

    // Stale room should be removed from registry
    const storedRooms = mockState._storage.get('rooms') as Record<string, unknown>
    expect(storedRooms.STALE1).toBeUndefined()
  })

  it('returns null if all rooms are stale', async () => {
    const fiveMinutesAgo = Date.now() - 6 * 60 * 1000

    const { matchmaker } = await createMatchmaker({
      STALE1: { playerCount: 1, status: 'waiting', updatedAt: fiveMinutesAgo },
      STALE2: { playerCount: 2, status: 'waiting', updatedAt: fiveMinutesAgo },
    })

    const response = await matchmaker.fetch(createRequest('GET', '/find'))
    const result = (await response.json()) as InfoResponse

    expect(result.roomCode).toBeNull()
  })

  it('skips rooms that are playing', async () => {
    const { matchmaker } = await createMatchmaker({
      PLAYING: { playerCount: 2, status: 'playing', updatedAt: Date.now() },
    })

    const response = await matchmaker.fetch(createRequest('GET', '/find'))
    const result = (await response.json()) as InfoResponse

    expect(result.roomCode).toBeNull()
  })

  it('skips full rooms (4 players)', async () => {
    const { matchmaker } = await createMatchmaker({
      FULL: { playerCount: 4, status: 'waiting', updatedAt: Date.now() },
    })

    const response = await matchmaker.fetch(createRequest('GET', '/find'))
    const result = (await response.json()) as InfoResponse

    expect(result.roomCode).toBeNull()
  })
})

// ============================================================================
// Room Info Tests (GET /info/:roomCode)
// ============================================================================

describe('GET /info/:roomCode', () => {
  it('returns room info for existing room', async () => {
    const updatedAt = Date.now()
    const { matchmaker } = await createMatchmaker({
      INFO01: { playerCount: 2, status: 'waiting', updatedAt },
    })

    const response = await matchmaker.fetch(createRequest('GET', '/info/INFO01'))
    const result = (await response.json()) as InfoResponse

    expect(response.status).toBe(200)
    expect(result.roomCode).toBe('INFO01')
    expect(result.playerCount).toBe(2)
    expect(result.status).toBe('waiting')
    expect(result.updatedAt).toBe(updatedAt)
  })

  it('returns 404 for non-existent room', async () => {
    const { matchmaker } = await createMatchmaker()

    const response = await matchmaker.fetch(createRequest('GET', '/info/NOTFND'))

    expect(response.status).toBe(404)
  })

  it('validates room code format (6 alphanumeric characters)', async () => {
    const { matchmaker } = await createMatchmaker()

    // Invalid format should not match the route
    const response = await matchmaker.fetch(createRequest('GET', '/info/invalid'))

    expect(response.status).toBe(404)
  })
})

// ============================================================================
// Not Found Tests
// ============================================================================

describe('Not Found', () => {
  it('returns 404 for unknown routes', async () => {
    const { matchmaker } = await createMatchmaker()

    const response = await matchmaker.fetch(createRequest('GET', '/unknown'))

    expect(response.status).toBe(404)
  })

  it('returns 404 for wrong HTTP method', async () => {
    const { matchmaker } = await createMatchmaker()

    const response = await matchmaker.fetch(createRequest('PUT', '/register'))

    expect(response.status).toBe(404)
  })
})

// ============================================================================
// State Restoration Tests
// ============================================================================

describe('state restoration', () => {
  it('restores rooms from storage on cold start', async () => {
    const { matchmaker, mockState } = await createMatchmaker({
      RESTORED: { playerCount: 1, status: 'waiting', updatedAt: Date.now() },
    })

    // blockConcurrencyWhile should have been called
    expect(mockState.blockConcurrencyWhile).toHaveBeenCalled()

    // Should be able to find the restored room
    const findResponse = await matchmaker.fetch(createRequest('GET', '/find'))
    const findResult = (await findResponse.json()) as FindResponse as FindResponse
    expect(findResult.roomCode).toBe('RESTORED')
  })

  it('rebuilds openRooms set correctly on restore', async () => {
    const { matchmaker } = await createMatchmaker({
      OPEN: { playerCount: 2, status: 'waiting', updatedAt: Date.now() },
      FULL: { playerCount: 4, status: 'waiting', updatedAt: Date.now() },
      PLAYING: { playerCount: 2, status: 'playing', updatedAt: Date.now() },
    })

    // Only OPEN should be findable
    const findResponse = await matchmaker.fetch(createRequest('GET', '/find'))
    const findResult = (await findResponse.json()) as FindResponse as FindResponse
    expect(findResult.roomCode).toBe('OPEN')
  })
})

// ============================================================================
// Option C: progress-stale prune
// ============================================================================

describe('REGRESSION: /find prunes progress-stale rooms (Option C)', () => {
  // A room stuck in `waiting` with phantoms causes churning player
  // counts to refresh updatedAt without ever making status progress.
  // The original 5-minute STALE_THRESHOLD (based on updatedAt) can't
  // catch this — each victim's join refreshes the timer. Option C
  // tracks lastStatusChangeAt separately, so rooms that stay in
  // waiting for >10 minutes without a status transition get pruned
  // even when their updatedAt is fresh.

  it('prunes a room whose lastStatusChangeAt is >10 min ago, even with fresh updatedAt', async () => {
    const oldEnough = Date.now() - 11 * 60 * 1000 // 11 min ago — past threshold
    const recent = Date.now() - 10 * 1000 // 10s ago — updatedAt stays fresh
    const { matchmaker } = await createMatchmaker({
      STUCK1: {
        playerCount: 2,
        status: 'waiting',
        updatedAt: recent,
        lastStatusChangeAt: oldEnough,
      } as unknown as { playerCount: number; status: string; updatedAt: number },
    })

    const findResponse = await matchmaker.fetch(createRequest('GET', '/find'))
    const result = (await findResponse.json()) as FindResponse
    // The stuck room must NOT be returned — it should have been pruned.
    expect(result.roomCode).toBe(null)

    // The next /info lookup confirms it's been deleted.
    const infoResponse = await matchmaker.fetch(createRequest('GET', '/info/STUCK1'))
    expect(infoResponse.status).toBe(404)
  })

  it('does NOT prune a room with recent lastStatusChangeAt', async () => {
    const recent = Date.now() - 10 * 1000 // 10s ago — well within threshold
    const { matchmaker } = await createMatchmaker({
      FRESH1: {
        playerCount: 1,
        status: 'waiting',
        updatedAt: recent,
        lastStatusChangeAt: recent,
      } as unknown as { playerCount: number; status: string; updatedAt: number },
    })

    const findResponse = await matchmaker.fetch(createRequest('GET', '/find'))
    const result = (await findResponse.json()) as FindResponse
    expect(result.roomCode).toBe('FRESH1')
  })

  it('register without status change preserves lastStatusChangeAt', async () => {
    const { matchmaker, mockState } = await createMatchmaker()

    // Room registers in waiting at t=0.
    await matchmaker.fetch(
      createRequest('POST', '/register', {
        roomCode: 'CHURN1',
        playerCount: 1,
        status: 'waiting',
      }),
    )
    const after1 = mockState._storage.get('rooms') as Record<
      string,
      {
        lastStatusChangeAt: number
      }
    >
    const firstChangeAt = after1.CHURN1.lastStatusChangeAt

    // Small delay so a "refresh" would be observable.
    await new Promise((r) => setTimeout(r, 5))

    // Same status, different playerCount — simulates new victim joining.
    await matchmaker.fetch(
      createRequest('POST', '/register', {
        roomCode: 'CHURN1',
        playerCount: 2,
        status: 'waiting',
      }),
    )
    const after2 = mockState._storage.get('rooms') as Record<
      string,
      {
        lastStatusChangeAt: number
      }
    >
    expect(after2.CHURN1.lastStatusChangeAt).toBe(firstChangeAt)
  })

  it('register WITH status change refreshes lastStatusChangeAt', async () => {
    const { matchmaker, mockState } = await createMatchmaker()

    await matchmaker.fetch(
      createRequest('POST', '/register', {
        roomCode: 'TRANS1',
        playerCount: 1,
        status: 'waiting',
      }),
    )
    const firstChangeAt = (
      mockState._storage.get('rooms') as Record<
        string,
        {
          lastStatusChangeAt: number
        }
      >
    ).TRANS1.lastStatusChangeAt

    await new Promise((r) => setTimeout(r, 5))

    // Real status change — waiting → countdown.
    await matchmaker.fetch(
      createRequest('POST', '/register', {
        roomCode: 'TRANS1',
        playerCount: 2,
        status: 'countdown',
      }),
    )
    const afterChange = (
      mockState._storage.get('rooms') as Record<
        string,
        {
          lastStatusChangeAt: number
        }
      >
    ).TRANS1.lastStatusChangeAt

    expect(afterChange).toBeGreaterThan(firstChangeAt)
  })
})

// ============================================================================
// Concurrent Operations Tests
// ============================================================================

describe('concurrent operations', () => {
  it('handles multiple registrations', async () => {
    const { matchmaker, mockState } = await createMatchmaker()

    await Promise.all([
      matchmaker.fetch(
        createRequest('POST', '/register', {
          roomCode: 'ROOM01',
          playerCount: 1,
          status: 'waiting',
        }),
      ),
      matchmaker.fetch(
        createRequest('POST', '/register', {
          roomCode: 'ROOM02',
          playerCount: 1,
          status: 'waiting',
        }),
      ),
      matchmaker.fetch(
        createRequest('POST', '/register', {
          roomCode: 'ROOM03',
          playerCount: 1,
          status: 'waiting',
        }),
      ),
    ])

    const storedRooms = mockState._storage.get('rooms') as Record<string, unknown>
    expect(Object.keys(storedRooms).length).toBe(3)
  })
})

// ============================================================================
// Registry bounding (storage-ceiling safety)
// ============================================================================

describe('registry bounding', () => {
  const FRESH = () => Date.now()
  const STALE = () => Date.now() - 6 * 60 * 1000 // older than the 5-min stale threshold

  it('sweeps a created-but-never-joined room from the registry once it goes stale', async () => {
    // The big leak path: POST /room registers a room with playerCount 0. If
    // nobody ever joins, it is never in openRooms and the old /find loop (which
    // only iterated openRooms) never pruned it — so it lived in storage forever.
    const { matchmaker, mockState } = await createMatchmaker({
      GHOST1: { playerCount: 0, status: 'waiting', updatedAt: STALE() },
    } as any)

    await matchmaker.fetch(createRequest('GET', '/find'))

    const rooms = (mockState._storage.get('rooms') ?? {}) as Record<string, unknown>
    expect(rooms.GHOST1).toBeUndefined()
    expect(Object.keys(rooms)).toHaveLength(0)
  })

  it('does NOT sweep a recently-updated room (only stale ones are removed)', async () => {
    const { matchmaker, mockState } = await createMatchmaker({
      LIVE01: { playerCount: 0, status: 'waiting', updatedAt: FRESH() },
    } as any)

    await matchmaker.fetch(createRequest('GET', '/find'))

    const rooms = (mockState._storage.get('rooms') ?? {}) as Record<string, unknown>
    expect(rooms.LIVE01).toBeDefined()
  })

  it('drops a game_over room from the registry on register (terminal games are not tracked)', async () => {
    const { matchmaker, mockState } = await createMatchmaker({
      DONE01: { playerCount: 2, status: 'playing', updatedAt: FRESH() },
    } as any)

    const res = await matchmaker.fetch(
      createRequest('POST', '/register', { roomCode: 'DONE01', playerCount: 2, status: 'game_over' }),
    )
    expect(res.status).toBe(200)

    const rooms = (mockState._storage.get('rooms') ?? {}) as Record<string, unknown>
    expect(rooms.DONE01).toBeUndefined()
  })

  it('rejects a NEW room registration when the registry is at capacity', async () => {
    // Structural guard against the single-value storage ceiling: even a burst
    // of room creation cannot grow the registry past MAX_TRACKED_ROOMS.
    const rooms: Record<string, unknown> = {}
    for (let i = 0; i < MAX_TRACKED_ROOMS; i++) {
      const code = `R${i.toString().padStart(5, '0')}`
      // Fresh + playing so the at-capacity sweep cannot free any slot.
      rooms[code] = { playerCount: 1, status: 'playing', updatedAt: FRESH(), lastStatusChangeAt: FRESH() }
    }
    const { matchmaker, mockState } = await createMatchmaker(rooms as any)

    const rejected = await matchmaker.fetch(
      createRequest('POST', '/register', { roomCode: 'NEWBIE', playerCount: 0, status: 'waiting' }),
    )
    expect(rejected.status).toBe(503)
    await matchmaker.find()
    await matchmaker.unregister('ABSENT')
    await matchmaker.register('ABSENT', 0, 'game_over')
    expect(mockState.storage.put).not.toHaveBeenCalled()
    const stored = mockState._storage.get('rooms') as Record<string, unknown>
    expect(stored.NEWBIE).toBeUndefined()
    expect(Object.keys(stored).length).toBe(MAX_TRACKED_ROOMS)

    // An EXISTING room can still update even at capacity (not a new entry).
    const updated = await matchmaker.fetch(
      createRequest('POST', '/register', { roomCode: 'R00000', playerCount: 2, status: 'waiting' }),
    )
    expect(updated.status).toBe(200)
    expect(mockState.storage.put).toHaveBeenCalledTimes(1)
    const bytes = new TextEncoder().encode(JSON.stringify(stored)).length
    expect(bytes).toBeLessThan(96 * 1024) // leave headroom under the 128 KiB KV limit
  })
})
