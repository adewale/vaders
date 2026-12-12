// shared/state-defaults.ts
// Single source of truth for all GameState default values
//
// When adding new fields to GameState:
// 1. Add the field to the GameState interface in types.ts
// 2. Add the default value to GAME_STATE_DEFAULTS below
// 3. Run tests - the type-level check will fail if coverage is incomplete
// 4. Never add field initialization to startGame(), nextWave(), or other methods

import { DEFAULT_CONFIG, DEFAULT_DIFFICULTY, type GameState, type GameStatus } from './types'

// ─── Status Registry ─────────────────────────────────────────────────────────
// Single source of truth for all GameStatus values.

/**
 * All possible GameStatus values as a runtime-accessible array.
 * When adding a new status:
 * 1. Add to GameStatus type in types.ts
 * 2. Add to this array (TypeScript errors below if the two don't match)
 * 3. Add it to STATUS_RENDER_MAP below (also type-checked)
 * 4. TUI: add a case to the `switch (state.status)` in client/src/App.tsx
 *    (and to GameScreen.tsx if it is a wipe phase), then add its expected
 *    screen to EXPECTED_SCREEN in client/src/App.render-check.tsx (type-checked)
 * 5. Web: check the `state.status` branches in web/src/App.tsx
 */
export const ALL_GAME_STATUSES = [
  'waiting',
  'countdown',
  'wipe_exit',
  'wipe_hold',
  'wipe_reveal',
  'playing',
  'game_over',
] as const satisfies readonly GameStatus[]

// Type-level assertion: ALL_GAME_STATUSES must contain exactly all GameStatus values
// If this line has a type error, the array is out of sync with the type.
// The array keeps its literal element types (`satisfies`, not a
// `readonly GameStatus[]` annotation): with the annotation the element type is
// always GameStatus, and this check passed even with a status missing.
type StatusArrayType = (typeof ALL_GAME_STATUSES)[number]
type StatusesMatch = StatusArrayType extends GameStatus ? (GameStatus extends StatusArrayType ? true : never) : never
const _typeCheckStatuses: StatusesMatch = true

/**
 * Groups statuses by which component should render them.
 * Used for documentation and test assertions.
 */
export const STATUS_RENDER_MAP = {
  lobby: ['waiting'] as const,
  game: ['countdown', 'wipe_exit', 'wipe_hold', 'wipe_reveal', 'playing'] as const,
  gameOver: ['game_over'] as const,
} as const

// Type-level assertion: STATUS_RENDER_MAP must cover all statuses
type AllMappedStatuses =
  | (typeof STATUS_RENDER_MAP.lobby)[number]
  | (typeof STATUS_RENDER_MAP.game)[number]
  | (typeof STATUS_RENDER_MAP.gameOver)[number]
type MappedStatusesMatch = AllMappedStatuses extends GameStatus
  ? GameStatus extends AllMappedStatuses
    ? true
    : never
  : never
const _typeCheckMappedStatuses: MappedStatusesMatch = true

/**
 * Default values for all GameState fields.
 * This is the ONLY place where GameState defaults should be defined.
 */
export const GAME_STATE_DEFAULTS: Omit<GameState, 'roomCode'> = {
  mode: 'solo',
  status: 'waiting',
  result: null,
  tick: 0,
  rngSeed: 0, // Will be overwritten with Date.now() at creation
  countdownRemaining: null,
  players: {},
  readyPlayerIds: [],
  entities: [],
  wave: 1,
  maxLives: 3,
  lives: 3,
  score: 0,
  alienDirection: 1,
  wipeTicksRemaining: null,
  wipeWaveNumber: null,
  alienShootingDisabled: false, // Set to true to disable alien shooting for debugging
  nextEntityId: 1,
  difficulty: DEFAULT_DIFFICULTY,
  config: DEFAULT_CONFIG,
}

// Type-level assertion: GAME_STATE_DEFAULTS must have all GameState fields except roomCode
// If this line has a type error, GAME_STATE_DEFAULTS is missing fields from GameState
type GameStateWithoutRoomCode = Omit<GameState, 'roomCode'>
type DefaultsHaveAllFields = typeof GAME_STATE_DEFAULTS extends GameStateWithoutRoomCode ? true : never
type StateHasAllDefaults = GameStateWithoutRoomCode extends typeof GAME_STATE_DEFAULTS ? true : never
const _typeCheckDefaults: DefaultsHaveAllFields = true
const _typeCheckState: StateHasAllDefaults = true

/**
 * Creates a fresh GameState with all defaults applied.
 * This is the ONLY function that should create initial state.
 */
export function createDefaultGameState(roomCode: string): GameState {
  return {
    ...GAME_STATE_DEFAULTS,
    roomCode,
    rngSeed: Date.now(),
    // Deep clone objects to avoid shared references
    players: {},
    readyPlayerIds: [],
    entities: [],
    difficulty: structuredClone(DEFAULT_DIFFICULTY),
    config: { ...DEFAULT_CONFIG },
  }
}

/**
 * Migrates/repairs a persisted GameState by merging with current defaults.
 * Any fields missing from persistedState will be filled from GAME_STATE_DEFAULTS.
 * Existing values in persistedState are preserved.
 */
export function migrateGameState(persistedState: Partial<GameState> & { roomCode: string }): GameState {
  const migrated: GameState = {
    ...GAME_STATE_DEFAULTS,
    ...persistedState,
    // Old persisted states predate the difficulty snapshot — default them to
    // the shipped config (clone so no room shares the module constant).
    difficulty: persistedState.difficulty ?? structuredClone(DEFAULT_DIFFICULTY),
    // Ensure config doesn't lose new fields
    config: {
      ...DEFAULT_CONFIG,
      ...(persistedState.config ?? {}),
    },
  }

  // nextEntityId used to live in Durable Object instance state, so older
  // persisted states don't carry it. Derive a non-colliding default from any
  // existing `e_<n>` entity ids so rehydrated rooms never reuse an id.
  if (persistedState.nextEntityId === undefined) {
    let maxEntityId = 0
    for (const entity of persistedState.entities ?? []) {
      const match = /^e_(\d+)$/.exec(entity.id)
      if (match) maxEntityId = Math.max(maxEntityId, Number(match[1]))
    }
    migrated.nextEntityId = maxEntityId + 1
  }

  return migrated
}

/**
 * Validates that a GameState has all required fields with correct types.
 * Returns a list of issues found, or empty array if valid.
 * Used in tests to catch missing fields.
 */
export function validateGameState(state: unknown): string[] {
  const issues: string[] = []

  if (typeof state !== 'object' || state === null) {
    return ['State is not an object']
  }

  const s = state as Record<string, unknown>

  // Check all required fields exist and are not undefined
  const requiredFields: (keyof GameState)[] = [
    'roomCode',
    'mode',
    'status',
    'result',
    'tick',
    'rngSeed',
    'countdownRemaining',
    'players',
    'readyPlayerIds',
    'entities',
    'wave',
    'maxLives',
    'lives',
    'score',
    'alienDirection',
    'wipeTicksRemaining',
    'wipeWaveNumber',
    'alienShootingDisabled',
    'nextEntityId',
    'difficulty',
    'config',
  ]

  for (const field of requiredFields) {
    if (!(field in s)) {
      issues.push(`Missing field: ${field}`)
    } else if (s[field] === undefined) {
      issues.push(`Field is undefined: ${field}`)
    }
  }

  return issues
}
