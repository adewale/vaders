# Server Architecture

This document describes the architecture of the Vaders multiplayer server, built on Cloudflare Workers with Durable Objects.

## Overview

The server is a serverless real-time multiplayer backend consisting of:

- **Worker** - HTTP router handling room creation, matchmaking, and WebSocket upgrades
- **GameRoom** - Durable Object running the game loop for each room
- **Matchmaker** - Durable Object managing room registry and discovery

```
┌─────────────────────────────────────────────────────────────────┐
│                    Cloudflare Worker                            │
│  ┌───────────────────────────────────────────────────────────┐  │
│  │                    HTTP Router                            │  │
│  │  POST /room      → Create room                            │  │
│  │  GET  /matchmake → Find/create open room                  │  │
│  │  GET  /room/:code/ws → WebSocket upgrade                  │  │
│  └───────────────────────────────────────────────────────────┘  │
│                              │                                  │
│         ┌────────────────────┼────────────────────┐             │
│         ▼                    ▼                    ▼             │
│  ┌─────────────┐      ┌─────────────┐      ┌─────────────┐      │
│  │  GameRoom   │      │  GameRoom   │      │ Matchmaker  │      │
│  │   ABC123    │      │   XYZ789    │      │  (singleton)│      │
│  │             │      │             │      │             │      │
│  │ - WebSockets│      │ - WebSockets│      │ - Registry  │      │
│  │ - Game loop │      │ - Game loop │      │ - Open rooms│      │
│  │ - SQLite    │      │ - SQLite    │      │             │      │
│  └─────────────┘      └─────────────┘      └─────────────┘      │
└─────────────────────────────────────────────────────────────────┘
```

---

## Entry Point (`worker/src/index.ts`)

The main Worker handles HTTP routing:

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/room` | POST | Creates a new room with 6-char code |
| `/room/:code/ws` | GET | WebSocket upgrade for game clients |
| `/matchmake` | GET | Finds an open room or creates one |
| `/room/:code` | GET | Room info (player count, status) |
| `/health` | GET | Health check |

### Room Code Generation

- 6-character codes from charset `0-9A-Z` (36^6 = 2.1 billion combinations)
- Uniqueness verified against Matchmaker before returning
- Max 10 generation attempts; returns error on failure

```typescript
// Room creation flow:
// 1. Generate unique 6-char code
// 2. Call GameRoom.fetch('/init') to initialize
// 3. Register room with Matchmaker
// 4. Return roomCode to client
```

---

## Durable Objects

### GameRoom (`worker/src/GameRoom.ts`)

The core game server. Each room is a separate Durable Object instance.

#### Key Features

| Feature | Implementation |
|---------|----------------|
| **Hibernatable WebSockets** | DO sleeps between messages/alarms; connections stay open |
| **SQLite Storage** | Persists game state across hibernation |
| **Timer with an alarm watchdog** | A timer in memory paces a running match. An alarm restarts it after an eviction |
| **WebSocket Attachments** | Stores `playerId` with each WebSocket (survives hibernation) |

#### State Structure

```typescript
// SQLite schema
{
  id: 1,
  data: JSON.stringify(GameState),
  next_entity_id: number
}

// GameState
{
  roomCode: string,
  mode: 'solo' | 'coop',
  status: GameStatus,  // 'waiting' | 'countdown' | 'wipe_exit' | 'wipe_hold' | 'wipe_reveal' | 'playing' | 'game_over'
  tick: number,
  rngSeed: number,
  countdownRemaining: number | null,
  players: { [playerId]: Player },
  readyPlayerIds: string[], // Lobby readiness or co-op rematch votes on results
  teamStats?: TeamStats,  // Only for games that started as co-op
  entities: Entity[],  // aliens, bullets, barriers, UFO
  wave: number,
  lives: number,
  score: number,
  alienDirection: 1 | -1,
  wipeTicksRemaining: number | null,   // Countdown for current wipe phase
  wipeWaveNumber: number | null,       // Wave number to display during wipe
  alienShootingDisabled: boolean,      // Debug flag to disable alien shooting
  config: GameConfig
}
```

#### WebSocket Message Handlers

| Message | Description |
|---------|-------------|
| `join` | Player joins room, assigned slot (1-4), receives full state |
| `start_solo` | Start solo game (1 player only) |
| `ready` / `unready` | Toggle readiness for multiplayer countdown |
| `input` | Continuous key state `{ left: bool, right: bool }` |
| `move` | Discrete movement for terminals without key release |
| `shoot` | Fire player bullet (respects cooldown) |
| `forfeit` | End active play or a wipe. Co-op requires `confirmTeam: true`. |
| `pause` | Stop or resume a solo match. The match also pauses when the only player's connection drops. Moving or shooting resumes it. |
| `rematch` | Set or withdraw a co-op replay vote while viewing results. |
| `ping` | Liveness check, server responds with `pong` |

#### Room Lifecycle

```
Created (POST /room)
    │
    ▼
┌─────────┐    players join    ┌───────────┐
│ waiting │ ◄────────────────► │ countdown │
└─────────┘    all ready       └───────────┘
    │                               │
    │ start_solo                    │ 1s countdown
    │                               │
    ▼                               ▼
┌───────────┐                 ┌───────────┐
│ wipe_hold │ ◄───────────────┤ wipe_hold │
└─────┬─────┘                 └───────────┘
      │ hold complete (45 ticks)
      ▼
┌──────────────┐
│ wipe_reveal  │  aliens created with entering=true
└──────┬───────┘
       │ reveal complete (45 ticks)
       ▼
┌─────────┐    wave complete    ┌───────────┐
│ playing │ ──────────────────► │ wipe_exit │
└─────────┘                     └─────┬─────┘
    │                                 │ exit complete (45 ticks)
    │                                 ▼
    │                           ┌───────────┐
    │                           │ wipe_hold │ ─── (loops back to wipe_reveal)
    │                           └───────────┘
    │
    │ all aliens dead OR players dead OR forfeit
    ▼
┌───────────┐   room empty       ┌─────────┐
│ game_over │ ─────────────────► │ cleanup │
└───────────┘                    └─────────┘
    │  co-op roster agrees
    └──────────────────────────► waiting
```

Co-op results reuse `readyPlayerIds` for replay votes. Each remaining player must opt in.
Returning to the lobby preserves the room, session tokens, names and slot colours.
The team readies up again with a fresh score, lives, controls and empty votes.
Solo replay keeps its existing one-click path.

An explicit leave (WebSocket code 4001) releases one seat immediately. During a
match or co-op results, a lost connection or heartbeat timeout (4000) reserves
the seat for 80 seconds and clears any results vote. Both clients display the
remaining time using `rejoinUntil` in UTC milliseconds. Rejoining clears the
timer. Leaving or expiry removes the seat and rechecks the remaining votes.
Co-op `teamStats` persist through a disconnect and track shots, hits, perfect
waves and last-player saves separately from score and lives.

### Matchmaker (`worker/src/Matchmaker.ts`)

In-memory room registry for matchmaking.

```typescript
// Data structure
{
  rooms: {
    [roomCode]: {
      playerCount: number,
      status: string,
      updatedAt: timestamp,          // refreshes on every /register
      lastStatusChangeAt: timestamp  // refreshes ONLY on status transitions
    }
  },
  openRooms: Set<roomCode>  // status='waiting' && 0 < playerCount < 4
}
```

| Endpoint | Purpose |
|----------|---------|
| `POST /register` | Room registers/updates status |
| `POST /unregister` | Room cleanup on timeout |
| `GET /find` | Find open room for matchmaking |
| `GET /info/:code` | Get specific room info |

**Two-tier stale cleanup** — the matchmaker prunes rooms for either of two reasons:

1. **Update-stale** — no `/register` in 5 minutes (the original timeout). Indicates the `GameRoom` DO is gone.
2. **Progress-stale** (added in 1.1.1) — still in `waiting` after 10 minutes of no status transitions, even if `updatedAt` is fresh. Signature of a phantom-trapped room where new victims cycle through without ever readying. Prune keeps both `updatedAt` fresh and `lastStatusChangeAt` frozen at the same time; tracking them separately is what makes the distinction observable. Emits `mm_prune_stale_by_progress`.

See the **Phantom-player defence** section below for the full rationale.

---

## Game Loop

The game runs at **30Hz** (33ms tick interval) on a timer in memory. Each tick
is booked against the previous deadline, so slow work never stretches the pace.

Alarms must not pace the loop. Each `setAlarm()` is a storage write, and
outgoing messages wait for it. On 22 December 2026 the live server measured
12.5 ticks a second that way, while localhost ran at full speed. An alarm still
fires every five seconds as a watchdog. It restarts the timer if the room was
evicted.

```
timer fires every 33ms
    │
    ▼
┌────────────────────────────────┐
│  1. Process input queue        │  ← input, move, shoot actions
├────────────────────────────────┤
│  2. Run TICK via game reducer  │  ← pure function: state → state
│     (or wipeTickReducer        │     (wipe phases have their own
│      during wipe phases)       │      tick reducer)
├────────────────────────────────┤
│  3. Broadcast events           │  ← alien_killed, player_died, etc.
├────────────────────────────────┤
│  4. Handle wipe transitions    │  ← create aliens on wipe_hold→wipe_reveal
├────────────────────────────────┤
│  5. Check end conditions       │  ← wave complete? game over?
├────────────────────────────────┤
│  6. Registry heartbeat         │  ← update matchmaker every ~60s
├────────────────────────────────┤
│  7. Broadcast full state       │  ← all clients get GameState
├────────────────────────────────┤
│  8. Checkpoint every 15 ticks  │  ← after sending: a write delays messages
├────────────────────────────────┤
│  9. Schedule next tick         │  ← previous deadline + 33ms
└────────────────────────────────┘
```

---

## Game Reducer (`worker/src/game/reducer.ts`)

A pure state machine that computes the next game state.

### Quick Reference

```
                    ┌──────────────┐
                    │  GameAction  │
                    └──────┬───────┘
                           │
                           ▼
┌──────────────────────────────────────────────────────────────┐
│                   gameReducer(state, action)                  │
│  ┌────────────────────────────────────────────────────────┐  │
│  │  STATE MACHINE: canTransition(status, action) ?        │  │
│  │                                                        │  │
│  │  waiting ──────┬── START_SOLO ────────▶ wipe_hold      │  │
│  │                └── START_COUNTDOWN ───▶ countdown      │  │
│  │  countdown ──── COUNTDOWN_TICK ───────▶ wipe_hold      │  │
│  │  wipe_exit ──── TICK ─────────────────▶ wipe_hold      │  │
│  │  wipe_hold ──── TICK ─────────────────▶ wipe_reveal    │  │
│  │  wipe_reveal ── TICK ─────────────────▶ playing        │  │
│  │  playing ────── TICK ─────────────────▶ playing/over   │  │
│  │  game_over ──── (terminal)                              │  │
│  └────────────────────────────────────────────────────────┘  │
│                           │                                   │
│                           ▼                                   │
│  TICK (playing) ──▶ tickReducer() @ 30Hz                     │
│    1. Move players (apply inputState)                        │
│    2. Move bullets (player: up, alien: down)                 │
│    3. Collision detection (bullets vs entities)              │
│    4. Move aliens (periodic, reverse at walls)               │
│    5. Alien shooting (seeded RNG)                            │
│    6. UFO logic (spawn/move)                                 │
│    7. End conditions (wave complete / game over)             │
│                                                               │
│  TICK (wipe_*) ──▶ wipeTickReducer() @ 30Hz                 │
│    1. Increment tick, decrement wipeTicksRemaining           │
│    2. Transition to next wipe phase when timer expires       │
│                           │                                   │
│                           ▼                                   │
│              ReducerResult { state, events[], persist }       │
└──────────────────────────────────────────────────────────────┘
```

### TICK Action (Main Loop)

Each tick performs these steps in order:

1. **Player Movement**
   - Apply `inputState` (left/right) to alive players
   - Check respawn timers for dead players

2. **Bullet Movement**
   - Player bullets: move up at `baseBulletSpeed`
   - Alien bullets: move down at 80% speed (4 out of 5 ticks)

3. **Collision Detection**
   ```
   Player bullets vs aliens  → score points, destroy alien
   Player bullets vs UFO     → bonus points
   Alien bullets vs players  → lose life, respawn or game over
   All bullets vs barriers   → damage barrier segment
   ```

4. **Alien Movement** (every N ticks based on speed)
   - Move horizontally in formation
   - Reverse direction and drop when hitting boundary

5. **Alien Shooting**
   - Find bottom alien in each column
   - Use seeded RNG to determine if alien fires

6. **UFO Spawning**
   - ~0.5% chance per tick (~every 6-7 seconds)
   - Random direction and point value

7. **End Conditions**
   - Wave complete: all aliens dead → spawn next wave
   - Game over: aliens reach bottom OR all players out of lives

### State Machine Transitions

```
Action              │ From         │ To
────────────────────┼──────────────┼──────────────────
START_SOLO          │ waiting      │ wipe_hold
START_COUNTDOWN     │ waiting      │ countdown
COUNTDOWN_TICK      │ countdown    │ countdown/wipe_hold
COUNTDOWN_CANCEL    │ countdown    │ waiting
TICK                │ wipe_exit    │ wipe_exit/wipe_hold
TICK                │ wipe_hold    │ wipe_hold/wipe_reveal
TICK                │ wipe_reveal  │ wipe_reveal/playing
TICK                │ playing      │ playing/game_over
```

### Reducer Architecture Diagram

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                            GAME REDUCER ARCHITECTURE                         │
└─────────────────────────────────────────────────────────────────────────────┘

                              ┌─────────────────┐
                              │   GameAction    │
                              │                 │
                              │ • TICK          │
                              │ • PLAYER_JOIN   │
                              │ • PLAYER_LEAVE  │
                              │ • PLAYER_INPUT  │
                              │ • PLAYER_MOVE   │
                              │ • PLAYER_SHOOT  │
                              │ • PLAYER_READY  │
                              │ • PLAYER_UNREADY│
                              │ • START_SOLO    │
                              │ • START_COUNTDOWN│
                              │ • COUNTDOWN_TICK│
                              │ • COUNTDOWN_CANCEL│
                              └────────┬────────┘
                                       │
                                       ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                              gameReducer()                                    │
│  ┌────────────────────────────────────────────────────────────────────────┐  │
│  │                    STATE MACHINE GUARD                                  │  │
│  │         canTransition(state.status, action.type) ?                     │  │
│  │                                                                         │  │
│  │   waiting ──────┬── PLAYER_JOIN/LEAVE/READY/UNREADY ──▶ waiting        │  │
│  │                 ├── START_SOLO ────────────────────────▶ wipe_hold     │  │
│  │                 └── START_COUNTDOWN ──────────────────▶ countdown      │  │
│  │                                                                         │  │
│  │   countdown ──┬─ COUNTDOWN_TICK ──────▶ countdown/wipe_hold            │  │
│  │               └─ COUNTDOWN_CANCEL/PLAYER_LEAVE ───▶ waiting            │  │
│  │                                                                         │  │
│  │   wipe_exit ──── TICK/PLAYER_INPUT/PLAYER_LEAVE ──▶ wipe_exit          │  │
│  │   wipe_hold ──── TICK/PLAYER_INPUT/PLAYER_LEAVE ──▶ wipe_hold          │  │
│  │   wipe_reveal ── TICK/PLAYER_INPUT/PLAYER_LEAVE ──▶ wipe_reveal        │  │
│  │                  (wipe phases transition via wipeTickReducer timer)     │  │
│  │                                                                         │  │
│  │   playing ───┬─ TICK ────────────────────────────▶ playing/game_over   │  │
│  │              └─ PLAYER_INPUT/MOVE/SHOOT/LEAVE ───▶ playing             │  │
│  │                                                                         │  │
│  │   game_over ─── (terminal state, no transitions)                       │  │
│  └────────────────────────────────────────────────────────────────────────┘  │
│                                       │                                       │
│                                       ▼                                       │
│  ┌────────────────────────────────────────────────────────────────────────┐  │
│  │                         ACTION DISPATCH                                 │  │
│  │                                                                         │  │
│  │   TICK (playing) ───▶ tickReducer()          (main game loop)          │  │
│  │   TICK (wipe_*) ────▶ wipeTickReducer()     (wipe phase timing)       │  │
│  │   PLAYER_JOIN ──────▶ playerJoinReducer()                              │  │
│  │   PLAYER_LEAVE ─────▶ playerLeaveReducer()                             │  │
│  │   PLAYER_INPUT ─────▶ inputReducer()         (held keys state)         │  │
│  │   PLAYER_MOVE ──────▶ moveReducer()          (discrete step)           │  │
│  │   PLAYER_SHOOT ─────▶ shootReducer()                                   │  │
│  │   PLAYER_READY ─────▶ readyReducer()                                   │  │
│  │   PLAYER_UNREADY ───▶ unreadyReducer()                                 │  │
│  │   START_SOLO ───────▶ startSoloReducer()                               │  │
│  │   START_COUNTDOWN ──▶ startCountdownReducer()                          │  │
│  │   COUNTDOWN_TICK ───▶ countdownTickReducer()                           │  │
│  │   COUNTDOWN_CANCEL ─▶ countdownCancelReducer()                         │  │
│  └────────────────────────────────────────────────────────────────────────┘  │
│                                       │                                       │
│                                       ▼                                       │
│                            ┌─────────────────┐                                │
│                            │  ReducerResult  │                                │
│                            │                 │                                │
│                            │ • state         │                                │
│                            │ • events[]      │                                │
│                            │ • persist       │                                │
│                            │ • scheduleAlarm?│                                │
│                            └─────────────────┘                                │
└──────────────────────────────────────────────────────────────────────────────┘


┌──────────────────────────────────────────────────────────────────────────────┐
│                           tickReducer() DETAIL                                │
│                         (called every 33ms / ~30Hz)                           │
└──────────────────────────────────────────────────────────────────────────────┘

     ┌─────────────┐
     │ GameState   │
     └──────┬──────┘
            │
            ▼
┌───────────────────────┐
│ 1. Move Players       │  Apply held input (left/right) via applyPlayerInput()
│    (continuous)       │
└───────────┬───────────┘
            │
            ▼
┌───────────────────────┐
│ 2. Move Bullets       │  Player bullets: y -= 1 (up)
│                       │  Alien bullets:  y += 1 (down)
└───────────┬───────────┘
            │
            ▼
┌───────────────────────┐
│ 3. Move Aliens        │  Every N ticks (alienMoveIntervalTicks):
│    (periodic)         │  • Move horizontally (alienDirection)
│                       │  • Reverse + descend at edges
└───────────┬───────────┘
            │
            ▼
┌───────────────────────┐
│ 4. Move UFO           │  If UFO exists: x += direction
│                       │  Random spawn chance per tick
└───────────┬───────────┘
            │
            ▼
┌───────────────────────┐
│ 5. Collision Detection│
│   ┌─────────────────┐ │
│   │ Player bullets  │ │──▶ checkAlienHit() ──▶ alien killed, score++
│   │ vs Aliens       │ │
│   └─────────────────┘ │
│   ┌─────────────────┐ │
│   │ Player bullets  │ │──▶ checkUfoHit() ──▶ UFO killed, bonus score
│   │ vs UFO          │ │
│   └─────────────────┘ │
│   ┌─────────────────┐ │
│   │ Player bullets  │ │──▶ checkBarrierSegmentHit() ──▶ segment.health--
│   │ vs Barriers     │ │
│   └─────────────────┘ │
│   ┌─────────────────┐ │
│   │ Alien bullets   │ │──▶ checkPlayerHit() ──▶ player dies, respawn timer
│   │ vs Players      │ │
│   └─────────────────┘ │
│   ┌─────────────────┐ │
│   │ Alien bullets   │ │──▶ checkBarrierSegmentHit() ──▶ segment.health--
│   │ vs Barriers     │ │
│   └─────────────────┘ │
│   ┌─────────────────┐ │
│   │ Aliens vs       │ │──▶ Contact destroys segments
│   │ Barriers        │ │
│   └─────────────────┘ │
└───────────┬───────────┘
            │
            ▼
┌───────────────────────┐
│ 6. Alien Shooting     │  Probability-based (alienShootProbability)
│                       │  Paused when all players respawning
└───────────┬───────────┘
            │
            ▼
┌───────────────────────┐
│ 7. Cleanup            │  Remove: off-screen bullets,
│                       │          dead aliens, dead UFOs
└───────────┬───────────┘
            │
            ▼
┌───────────────────────┐
│ 8. End Conditions     │
│   ┌─────────────────┐ │
│   │ All aliens dead │ │──▶ wave++, start wipe sequence (wipe_exit)
│   └─────────────────┘ │
│   ┌─────────────────┐ │
│   │ Aliens reach    │ │──▶ status = 'game_over' (invasion)
│   │ GAME_OVER_Y     │ │
│   └─────────────────┘ │
│   ┌─────────────────┐ │
│   │ Lives == 0      │ │──▶ status = 'game_over'
│   └─────────────────┘ │
└───────────┬───────────┘
            │
            ▼
     ┌─────────────┐
     │ReducerResult│
     └─────────────┘
```

### Wipe Phase Timing

Wave transitions use a three-phase wipe animation controlled server-side:

```
wipe_exit   (45 ticks / 1.5s) → iris closing animation
wipe_hold   (45 ticks / 1.5s) → black screen with wave title
wipe_reveal (45 ticks / 1.5s) → iris opening, aliens enter with entering=true
```

During wipe phases, the `wipeTickReducer` counts down `wipeTicksRemaining` and
transitions between phases. Aliens are created at the `wipe_hold → wipe_reveal`
boundary and marked `entering=true` (prevents alien shooting). When `wipe_reveal`
completes, `entering` is set to `false` and status becomes `playing`.

For game start (solo or countdown), the `wipe_exit` phase is skipped — the game
goes directly to `wipe_hold`.

---

## WebSocket Protocol

### Client → Server

```typescript
{ type: 'join', name: string, compactSync?: true, packedSync?: 1 }
{ type: 'rejoin', token: string, compactSync?: true, packedSync?: 1 }
{ type: 'ready' }
{ type: 'unready' }
{ type: 'start_solo' }
{ type: 'forfeit', confirmTeam?: true }
{ type: 'pause', on: boolean }
{ type: 'rematch', want: boolean }
{ type: 'input', held: { left: boolean, right: boolean } }
{ type: 'move', direction: 'left' | 'right' }
{ type: 'shoot' }
{ type: 'ping' }
```

### Server → Client

```typescript
// Full state sync
{ type: 'sync', state: GameState, playerId?: string, rejoinToken?: string, config?: GameConfig }

// Optional tick formats defined in shared/protocol.ts
{ type: 'sync', compact: true, state: CompactSync['state'] }
{ type: 'sync', compact: true, packed: 1, state: PackedSync['state'] }

// Game events
{ type: 'event', name: string, data: any }
// Event names: player_joined, player_left, player_ready, player_unready,
//              player_died, player_respawned, countdown_tick, countdown_cancelled,
//              game_start, alien_killed, score_awarded, wave_complete,
//              game_over, invasion, ufo_spawn

// Errors
{ type: 'error', code: string, message: string }

// Ping response
{ type: 'pong', serverTime?: number }
```

---

## Scaling by Player Count

The default `ship-v7` starts solo matches with seven centred columns and adds
one column on each side in waves 2 and 3. Co-op matches retain full width,
even if a teammate leaves. Each tick, the lowest surviving alien in each
occupied column has a chance to fire. The table gives the base chance. The
wave then multiplies it, as described below.

| Players | Lives | Alien speed | Grid size | Fire multiplier | Fire chance per tick |
|---------|-------|-------------|-----------|-----------------|----------------------|
| 1 (solo) | 3 | 1.0x | 7x5 → 9x5 → 11x5 | 0.5x | 0.8% |
| 2 | 4 each | 1.25x | 11x5 | 1.6x | 2.6% |
| 3 | 5 each | 1.5x | 11x5 | 2.4x | 3.8% |
| 4 | 5 each | 1.75x | 11x6 | 2.5x | 4.0% |

### Difficulty by Wave

The `arc` of the difficulty config shapes each chapter of eight waves.

| Wave | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |
|------|---|---|---|---|---|---|---|---|
| Fire, first chapter | 0.12x | 0.25x | 0.45x | 0.8x | 0.9x | bonus | 0.8x | 1.5x |
| Fire, later chapters | 0.7x | 0.85x | 0.9x | 0.8x | 0.9x | bonus | 0.8x | 1.5x |
| Rush, first chapter | 0 | 0 | 0 | 0.4 | 0.55 | 0 | 1.0 | 0.6 |
| Rush, later chapters | 0 | 0.3 | 0.4 | 0.4 | 0.55 | 0 | 1.0 | 0.6 |

- **Rush** is how much speed the last alien adds to the march, where 1.0 is the
  solo base speed. It grows with the square of the fleet destroyed, and fire
  rises with it. The browser speeds up its music by the same measure. The
  terminal's music comes from an external player and keeps one tempo, so the
  terminal plays a beat on every step of the fleet instead.
- **Later chapters** each add 35% fire, 20% rush, 10% attack pace, more
  flagship armour and a rank of escorts, for up to three chapters. Only two
  extra ranks fit.
- **Crew size** adds armour to the flagship and shortens the time between
  raids and flagship volleys by 25% of the solo pace per teammate. A raid picks
  one target, so without this a bigger crew would share the same few attacks.
- **Shelters** are rebuilt after each flagship.

A match keeps the difficulty it started with. Saved matches from before
`ship-v5` have no `arc` and play by their original rules.

### Player Spawn Positions

```
1 player:  ────────────P1────────────  (50%)
2 players: ────P1────────────P2────── (33%, 67%)
3 players: ──P1──────P2──────P3────── (25%, 50%, 75%)
4 players: ─P1───P2───P3───P4──────── (20%, 40%, 60%, 80%)
```

### Scaling Calculations

```typescript
// Alien movement interval (lower = faster)
alienMoveIntervalTicks = Math.max(1, Math.floor(baseInterval / (speedMultiplier + rush)))

// Fire chance per occupied column per tick
alienShootProbability = difficulty.base.alienShootRate * shootMult * waveFire * (1 + 0.8 * rush)
```

---

## State Synchronization

Every active tick carries the complete ordered list of entities and current player state. The server selects a format for each WebSocket using the capabilities on its join or rejoin message. It encodes each requested format once per broadcast. Old and new clients can share a room.

| Capability | Tick format |
|---|---|
| None | Full game state |
| `compactSync: true` | Omit the unchanged config and difficulty |
| `packedSync: 1` | Compact state with versioned entity tuples, including barrier segments |

Both clients advertise both capabilities. The [shared codec](../shared/sync.ts) keeps an entity as a plain object if its shape differs from the [v1 tuple definition](../shared/protocol.ts). Future changes to tuple order or meaning require a new negotiated version.

Join, rejoin, game start, game over and every 300th game tick use the full format. A new socket starts without cached settings and waits for a full snapshot before decoding compact updates. Each later tick can be decoded using those settings alone, even if a prior tick was missed.

The clients read the reconstructed state for prediction and interpolation. The server remains authoritative for movement, collisions, timing and score.

---

## Persistence & Recovery

### When State is Persisted

```typescript
// Persisted (important transitions)
join, leave, ready, unready,          → persist = true (reducer)
start_solo, start_countdown,          → persist = true (reducer)
countdown_tick (at 0), countdown_cancel, → persist = true (reducer)
wipe phase transitions,               → persist = true (reducer)
game_start, game_over, next_wave,     → persist = true (GameRoom shell)
forfeit                               → persist = true (GameRoom shell)

// The room also checkpoints every 15 ticks during active play.
// Input, move and shoot rely on the next checkpoint or lifecycle save.
```

### Cold Start Recovery

After a DO rehydration (hibernation wake or full eviction) the persisted
`GameState` is restored from SQL AND reconciled against the live WebSocket
set — any `state.players` entry whose WS did not survive is pruned. Without
this, phantom players trap future matchmakers in the room (see **Phantom-
player defence** below).

```typescript
// On DO rehydration (after hibernation or eviction)
blockConcurrencyWhile(async () => {
  const saved = await ctx.storage.sql.exec('SELECT * FROM game_state');
  if (saved) {
    this.game = migrateGameState(JSON.parse(saved.data));
    this.nextEntityId = saved.next_entity_id;

    // Phantom-player reconciliation (Option A, 1.1.1).
    const live = new Set<string>()
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as WebSocketAttachment | null
      if (a?.playerId) live.add(a.playerId)
    }
    const phantoms = Object.keys(this.game.players).filter(id => !live.has(id))
    if (phantoms.length > 0) {
      for (const id of phantoms) delete this.game.players[id]
      this.game.readyPlayerIds = this.game.readyPlayerIds.filter(id => id in this.game.players)
      if (this.game.status === 'countdown' &&
          Object.keys(this.game.players).length < 2) {
        this.game.status = 'waiting'
        this.game.countdownRemaining = null
      }
      this.persistState()
      void this.updateRoomRegistry()
      logEvent('reconcile_prune_phantoms', { /* … */ })
    }
  }
});
```

### Phantom-player defence (1.1.1)

The `GameRoom` DO persists per-player state in SQL but the WebSocket set is
recreated on wake from `ctx.getWebSockets()`. If a WS died without a clean
close (force-killed tab, killed process, lid-closed laptop on Wi-Fi), its
player record in SQL outlives the socket. That entry is a "phantom": it
counts toward `playerCount` and blocks countdown (ready threshold = "all
players ready"), but nobody can ready it. Every subsequent matchmaker that
lands in the poisoned room sees "0/N ready" and waits forever.

Three orthogonal mitigations ship together:

| Layer | Where | Catches |
|---|---|---|
| **A. Reconcile on wake** | `GameRoom` constructor | Phantoms born across DO eviction |
| **B. Heartbeat reap** | `GameRoom.tick()` + `Player.lastActiveTick` | Phantoms born while a single DO lifetime persists |
| **C. Progress-stale prune** | `Matchmaker.fetch('/find')` + `RoomInfo.lastStatusChangeAt` | Phantom-poisoned rooms that escape A+B — safety net |

**Heartbeat threshold**: 2400 ticks (~80 s at 30 Hz) — roughly 2 × the client
`PING_INTERVAL + PONG_TIMEOUT`, so two missed pings are tolerated before
treating a player as gone. Reaping runs only during active statuses; lobby
idleness is legitimate.

**Progress-stale threshold**: 10 minutes without a status transition. A
phantom-trapped room's `updatedAt` stays fresh (new victims refresh it on
join), but `lastStatusChangeAt` freezes at the moment the room entered
`waiting`. The asymmetry is the signal.

Full postmortem: `Lessons_learned.md` §20. Regression guards live in
`worker/src/state-machine.pbt.test.ts` (A + B) and
`worker/src/Matchmaker.test.ts` (C).

---

## Concurrency Model

### Actor Pattern

Each `GameRoom` is a single-threaded actor:
- All WebSocket messages processed sequentially
- All state mutations happen in order
- No race conditions possible

### Input Queuing

```
webSocketMessage() → inputQueue.push(action)
                            │
                            ▼
tick()             → process inputQueue in FIFO order
                            │
                            ▼
                   → clear queue
```

### Alarm Scheduling

```typescript
// Only one alarm pending at a time: countdown, watchdog or cleanup
setAlarm(now + 5s) → wakes DO, even after an eviction
                   → calls alarm()
                   → restarts the tick timer if it has died
                   → reschedules if still playing
```

---

## File Structure

```
worker/
├── src/
│   ├── index.ts                       # HTTP router
│   ├── GameRoom.ts                    # Game Durable Object (~700 lines)
│   ├── GameRoom.test.ts               # GameRoom unit tests
│   ├── Matchmaker.ts                  # Room registry DO (~100 lines)
│   ├── Matchmaker.test.ts             # Matchmaker unit tests
│   ├── integration.test.ts            # Integration tests
│   ├── test-utils.ts                  # Shared test utilities
│   ├── mocks/
│   │   └── cloudflare-workers.ts      # Cloudflare API mocks for tests
│   └── game/
│       ├── reducer.ts                 # Pure game logic (~740 lines)
│       ├── scaling.ts                 # Player count scaling
│       ├── reducer.test.ts            # Reducer unit tests
│       ├── scaling.test.ts            # Scaling unit tests
│       └── alien-shooting-proof.test.ts  # Alien shooting verification tests
├── wrangler.jsonc                     # DO bindings config
├── tsconfig.json
├── package.json
└── vitest.config.ts
```

---

## Key Design Patterns

| Pattern | Implementation |
|---------|----------------|
| **Actor Model** | Single DO instance per room; sequential processing |
| **Hibernation-First** | Alarms over intervals; attachments survive sleep |
| **Pure Reducer** | Game logic is a pure function: `(state, action) → state` |
| **Input Queuing** | Messages queued, processed atomically each tick |
| **Seeded RNG** | Deterministic alien behavior from tick + seed |
| **Snapshot sync** | Complete entity lists with opt-in packing and periodic full refreshes |
| **Server-Controlled Wipe** | Wave transitions timed server-side (wipe_exit → wipe_hold → wipe_reveal) |
| **Wide Events** | One context-rich JSON log per request |
