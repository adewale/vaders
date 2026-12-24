// shared/types.ts
// All game types, interfaces, and constants for Vaders

// ─── Coordinate System ────────────────────────────────────────────────────────
// All entity positions are TOP-LEFT origin:
// - x: 0 = left edge, increases rightward
// - y: 0 = top edge, increases downward
// - Entity sprites render from their (x, y) position rightward/downward
// Screen is 120×36 cells (columns × rows)

interface Position {
  x: number // Top-left x coordinate
  y: number // Top-left y coordinate
}

// ─── Layout Constants ─────────────────────────────────────────────────────────

// Application close code for a stale connection that the client will retry.
export const RECONNECT_CLOSE_CODE = 4000
// Explicit menu exit releases the seat even if the close handshake is interrupted.
export const LEAVE_CLOSE_CODE = 4001
// The server turned a player away and has already said why.
export const REFUSED_CLOSE_CODE = 4002

/** Standard game dimensions - fixed size for all players */
export const STANDARD_WIDTH = 120
export const STANDARD_HEIGHT = 36

/** Layout constants for the 120×36 game grid */
export const LAYOUT = {
  PLAYER_Y: 31, // Y position for player ships (5 rows from bottom)
  PLAYER_MIN_X: 3, // Left boundary for player movement (center-based: left edge = 3-3 = 0)
  PLAYER_MAX_X: 116, // Right boundary (center-based: right edge = 116+3 = 119 = last column). Mirrors PLAYER_MIN_X.
  PLAYER_WIDTH: 7, // Width of player sprite (2-line braille sprite)
  PLAYER_HEIGHT: 2, // Height of player sprite
  BULLET_SPAWN_OFFSET: 2, // Bullet spawns this far above player
  BARRIER_Y: 25, // Y position for barrier row
  ALIEN_START_Y: 3, // Initial Y position for top alien row
  ALIEN_COL_SPACING: 9, // Horizontal spacing between alien columns (7-char sprites + 2 gap)
  ALIEN_ROW_SPACING: 3, // Vertical spacing between alien rows (for 2-line sprites)
  ALIEN_MIN_X: 2, // Left boundary for alien movement
  ALIEN_MAX_X: 112, // Right boundary for alien movement (120 - 7 - 1)
  ALIEN_WIDTH: 7, // Width of alien sprite
  ALIEN_HEIGHT: 2, // Height of alien sprite
  GAME_OVER_Y: 28, // If aliens reach this Y, game over
  COLLISION_H: 4, // Horizontal collision threshold (for 7-wide sprites)
  COLLISION_V: 2, // Vertical collision threshold (for 2-tall sprites)
} as const

// ─── Hitbox Constants ────────────────────────────────────────────────────────
// These match the visual sprite sizes for accurate collision detection

export const HITBOX = {
  PLAYER_HALF_WIDTH: 2, // The hull, 5 of the drawing's 7 columns. Wing tips are safe.
  PLAYER_NOSE_HALF_WIDTH: 1, // Only these columns are filled in the top row
  ALIEN_WIDTH: 7, // Left-edge based, full sprite width
  ALIEN_HEIGHT: 2, // Full sprite height (used in alien-barrier collision)
  UFO_WIDTH: 7, // Left-edge based, full sprite width
  BARRIER_SEGMENT_WIDTH: 3, // Each segment is 3 braille chars wide
  BARRIER_SEGMENT_HEIGHT: 2, // Each segment is 2 rows tall
} as const

/** What can take a ship. */
export type HitCause = 'shot' | 'volley' | 'dive' | 'hunter' | 'splitter' | 'beam' | 'captive'

/** How a match ended. */
export type Ending = 'lives' | 'invaded' | 'forfeit' | 'abandoned' | 'error'

// ─── Player ───────────────────────────────────────────────────────────────────

export type PlayerSlot = 1 | 2 | 3 | 4
export type PlayerColor = 'cyan' | 'orange' | 'magenta' | 'lime'

export const PLAYER_COLORS: Record<PlayerSlot, PlayerColor> = {
  1: 'cyan',
  2: 'orange',
  3: 'magenta',
  4: 'lime',
}

export interface Player {
  id: string
  name: string
  x: number // Horizontal position CENTER of sprite (y is always LAYOUT.PLAYER_Y)
  slot: PlayerSlot
  color: PlayerColor
  lastShotTick: number // Tick of last shot (for cooldown)
  // Input buffering: tick a shot was pressed during the end of the cooldown,
  // fired by the tick reducer when the cooldown ends (see SHOT_BUFFER_TICKS in
  // worker/src/game/reducer.ts). Optional so older persisted states load.
  shotQueuedTick?: number | null
  rejoinUntil?: number // UTC epoch ms, only while the disconnected seat is reserved
  alive: boolean
  lives: number // CANONICAL per-player life counter: decremented on death in
  // the reducer, controls respawn (player respawns if lives > 0).
  // Game ends when ALL players have lives <= 0 and are dead.
  // Default: 3. See also GameState.lives (display-only).
  respawnAtTick: number | null // Tick to respawn after death
  invulnerableUntilTick: number | null // Tick until which player is invulnerable (after respawn)
  kills: number
  // Abduction suspends control without taking a life. A rescued ship returns
  // to PLAYER_Y before becoming vulnerable or accepting input.
  captured?: boolean
  rescueY?: number
  shots?: number
  hits?: number
  rescues?: number
  interceptions?: number
  savedWave?: number
  // What took each ship, for the results. Also names the last one.
  losses?: Partial<Record<HitCause, number>>
  lastHit?: HitCause
  // Heartbeat: tick of the last inbound message from this player's WS.
  // Refreshed on every webSocketMessage. Server reaps players whose
  // lastActiveTick is > IDLE_STALE_TICKS behind the current tick during
  // playing/wipe_* phases — protection against phantoms born while a
  // single DO instance is alive (Option B; Option A covers phantoms born
  // across eviction). `null` means "unknown" (e.g. migrated from a
  // pre-heartbeat persisted state) and is lazily initialised on first
  // observation.
  lastActiveTick?: number | null

  // Input state (server-authoritative, updated from client input messages)
  inputState: {
    left: boolean
    right: boolean
  }
}

// ─── Enemies ──────────────────────────────────────────────────────────────────

export type ClassicAlienType = 'squid' | 'crab' | 'octopus'

// ─── Alien Registry ──────────────────────────────────────────────────────────

export const ALIEN_REGISTRY = {
  squid: { points: 30, sprite: '╔═╗', color: 'red' },
  crab: { points: 20, sprite: '/°\\', color: 'orange' },
  octopus: { points: 10, sprite: '{ö}', color: 'green' },
} as const

const FORMATION_ROWS: ClassicAlienType[] = ['squid', 'crab', 'crab', 'octopus', 'octopus']

// ─── Unified Entity Types (discriminated union on 'kind') ─────────────────────

// The classic type remains a valid fallback for older clients. Special
// enemies keep the same 7x2 hitbox, including each section of the flagship.
export type AlienRole =
  | 'diver'
  | 'hunter'
  | 'escort'
  | 'weaver'
  | 'splitter'
  | 'shard'
  | 'commander'
  | 'captor'
  | 'wing'
  | 'core'

export interface Flight {
  phase: 'warning' | 'dive' | 'return'
  start: number
  homeX: number
  homeY: number
  fromX: number
  fromY: number
  target: PlayerSlot
  aim: number
  bend: number
}

export interface AlienEntity {
  role?: AlienRole
  flight?: Flight
  hp?: number
  maxHp?: number // Armour at launch, when it can exceed one pip per hit
  hitTick?: number // Last non-lethal armour hit
  beamUntil?: number
  captive?: PlayerSlot
  captiveUntil?: number
  kind: 'alien'
  id: string
  x: number // LEFT EDGE of sprite (unlike Player which uses CENTER)
  y: number
  type: ClassicAlienType
  alive: boolean
  row: number
  col: number
  points: number
  entering: boolean // True during wipe_reveal phase, prevents shooting
}

export interface BulletEntity {
  kind: 'bullet'
  id: string
  x: number // CENTER of bullet (spawns from center of player/alien)
  y: number
  ownerId: string | null // null = alien bullet
  dy: -1 | 1 // -1 = up (player), 1 = down (alien)
}

export interface BarrierSegment {
  offsetX: number
  offsetY: number
  health: 0 | 1 | 2 | 3 | 4 // 4=full → 3 → 2 → 1 → 0=destroyed
  // Visual: █(4) → ▓(3) → ▒(2) → ░(1) → gone(0)
}

export interface BarrierEntity {
  kind: 'barrier'
  id: string
  x: number // LEFT EDGE of barrier (unlike Player which uses CENTER)
  segments: BarrierSegment[]
}

export interface UFOEntity {
  kind: 'ufo'
  id: string
  x: number // LEFT EDGE of sprite (unlike Player which uses CENTER)
  y: number // Always 1 (top row)
  direction: 1 | -1 // 1 = right, -1 = left
  alive: boolean
  points: number // 50-300 (mystery score)
}

// Unified entity type for all game objects
export type Entity = AlienEntity | BulletEntity | BarrierEntity | UFOEntity

// ─── Entity Filter Helpers ────────────────────────────────────────────────────

export function getAliens(entities: Entity[]): AlienEntity[] {
  return entities.filter((e): e is AlienEntity => e.kind === 'alien')
}

export function getBullets(entities: Entity[]): BulletEntity[] {
  return entities.filter((e): e is BulletEntity => e.kind === 'bullet')
}

export function getBarriers(entities: Entity[]): BarrierEntity[] {
  return entities.filter((e): e is BarrierEntity => e.kind === 'barrier')
}

export function getUFOs(entities: Entity[]): UFOEntity[] {
  return entities.filter((e): e is UFOEntity => e.kind === 'ufo')
}

// ─── Movement Utilities ──────────────────────────────────────────────────────

/**
 * Constrain a player's X position within movement boundaries.
 * Centralizes boundary checking that was previously duplicated across files.
 *
 * @param currentX - Current X position
 * @param direction - Movement direction ('left' or 'right')
 * @param speed - Movement speed in cells
 * @returns New X position constrained to [PLAYER_MIN_X, PLAYER_MAX_X]
 */
export function constrainPlayerX(currentX: number, direction: 'left' | 'right', speed: number): number {
  if (direction === 'left') {
    return Math.max(LAYOUT.PLAYER_MIN_X, currentX - speed)
  }
  return Math.min(LAYOUT.PLAYER_MAX_X, currentX + speed)
}

/**
 * Apply held input to player position (for continuous movement).
 * Player moves while keys are held, stops immediately when released.
 *
 * @param currentX - Current X position
 * @param input - Input state with left/right booleans
 * @param speed - Movement speed in cells
 * @returns New X position
 */
export function applyPlayerInput(currentX: number, input: { left: boolean; right: boolean }, speed: number): number {
  let x = currentX
  if (input.left) {
    x = Math.max(LAYOUT.PLAYER_MIN_X, x - speed)
  }
  if (input.right) {
    x = Math.min(LAYOUT.PLAYER_MAX_X, x + speed)
  }
  return x
}

// ─── Collision Utilities ─────────────────────────────────────────────────────
// These functions fix X bounds to match visual rendering while preserving
// Y tolerance for bullet movement (bullets move before collision detection)

/**
 * Check if a bullet hits a player.
 * Player.x is the CENTER of a 7-wide drawing. A near miss must look like one,
 * so the wing tips don't count, and the shoulders count only once the shot
 * has passed the empty corner above them.
 */
export function checkPlayerHit(bX: number, bY: number, pX: number, pY: number): boolean {
  const across = Math.abs(Math.floor(bX) - pX)
  if (across > HITBOX.PLAYER_HALF_WIDTH) return false
  const top = across > HITBOX.PLAYER_NOSE_HALF_WIDTH ? pY : pY - 1
  return bY >= top && bY < pY + LAYOUT.COLLISION_V
}

/**
 * Check if a bullet hits an alien.
 * Alien.x is LEFT EDGE of sprite (width 7), so visual span is [x, x+7).
 * Y uses tolerance (COLLISION_V=2) to account for bullet movement.
 */
export function checkAlienHit(bX: number, bY: number, aX: number, aY: number): boolean {
  return bX >= aX && bX < aX + HITBOX.ALIEN_WIDTH && Math.abs(bY - aY) < LAYOUT.COLLISION_V // Keep Y tolerance for bullet movement
}

/**
 * Check if a bullet hits a UFO.
 * UFO.x is LEFT EDGE of sprite (width 7), so visual span is [x, x+7).
 * Y uses tolerance (COLLISION_V=2) to account for bullet movement.
 */
export function checkUfoHit(bX: number, bY: number, uX: number, uY: number): boolean {
  return bX >= uX && bX < uX + HITBOX.UFO_WIDTH && Math.abs(bY - uY) < LAYOUT.COLLISION_V // Keep Y tolerance for bullet movement
}

/**
 * Check if a bullet hits a barrier segment.
 * Segment position already includes the 2x multiplier for visual position.
 * Uses point collision (< 1 tolerance) for precise barrier hits.
 */
export function checkBarrierSegmentHit(bX: number, bY: number, segX: number, segY: number): boolean {
  return (
    bX >= segX && bX < segX + HITBOX.BARRIER_SEGMENT_WIDTH && bY >= segY && bY < segY + HITBOX.BARRIER_SEGMENT_HEIGHT
  )
}

// ─── Game Constants ──────────────────────────────────────────────────────────

/** Alien horizontal move step size in cells per move interval */
export const ALIEN_MOVE_STEP = 2

/** Alien vertical drop step size when hitting a wall (cells) */
export const ALIEN_DROP_STEP = 1

/** UFO spawn probability per tick (~0.5% = roughly every 6-7 seconds at 30Hz) */
export const UFO_SPAWN_PROBABILITY = 0.005

/** Alien bullet speed ratio: alien bullets skip 1 out of every N ticks */
export const ALIEN_BULLET_SKIP_INTERVAL = 5

/** Number of segments per row in barrier shape */
export const BARRIER_SHAPE_COLS = 5

/** Countdown duration in seconds before coop game starts */
export const COUNTDOWN_SECONDS = 1

/**
 * Input buffering for shots: a press that arrives within this many ticks of
 * the cooldown ending is queued and fires the moment the cooldown ends,
 * instead of being dropped. Used by the reducer and by the client shot gate.
 */
export const SHOT_BUFFER_TICKS = 4

// ─── Game Config ──────────────────────────────────────────────────────────────

export interface GameConfig {
  width: number // Default: 120
  height: number // Default: 36
  maxPlayers: number // Default: 4
  tickIntervalMs: number // Default: 33 (~30Hz tick rate)

  // Tick-based timing (game loop)
  // NOTE: alien speed/shoot scaling now reads DifficultyConfig.base (snapshotted
  // into GameState.difficulty at game start), not these two fields. They are
  // kept for backward compat of persisted configs and as documentation of the
  // shipped base rates (DEFAULT_DIFFICULTY.base mirrors them).
  baseAlienMoveIntervalTicks: number // Ticks between alien moves
  baseBulletSpeed: number // Cells per tick
  baseAlienShootRate: number // Probability per tick (see DifficultyConfig)
  playerCooldownTicks: number // Ticks between shots
  playerMoveSpeed: number // Cells per tick when holding move key
  respawnDelayTicks: number // Ticks until respawn (30 = 1s at 30Hz)
  invulnerabilityTicks: number // Ticks of invulnerability after respawn (15 = 0.5s at 30Hz)
}

export const DEFAULT_CONFIG: GameConfig = {
  width: STANDARD_WIDTH, // 120 (standard size)
  height: STANDARD_HEIGHT, // 36 (standard size)
  maxPlayers: 4,
  tickIntervalMs: 33, // ~30Hz server tick

  // Tick-based timing
  baseAlienMoveIntervalTicks: 18, // Move every 18 ticks (20% slower than 15)
  baseBulletSpeed: 1, // 1 cell per tick (player bullets)
  baseAlienShootRate: 0.016, // 20% slower shooting (was 0.02)
  playerCooldownTicks: 6, // ~200ms between shots
  playerMoveSpeed: 1, // 1 cell per tick when holding key (Space Invaders style)
  respawnDelayTicks: 30, // 1 second at 30Hz
  invulnerabilityTicks: 15, // 0.5 seconds at 30Hz
}

/** Return type of getScaledConfig() - player-count-scaled game parameters */
export interface ScaledConfig {
  alienMoveIntervalTicks: number // Ticks between alien moves (scaled from base)
  alienShootProbability: number // Per occupied column per tick (0.016 to 0.028 by default)
  alienCols: number // Effective columns for this wave
  alienRows: number // Grid rows (5-6 based on player count)
  lives: number // Starting lives per player (3 solo, 5 coop with DEFAULT_DIFFICULTY)
  barriers: number // Number of barriers placed at game start
  flagshipHull: number // Multiplies the hits each flagship section takes
  attackPace: number // Divides the ticks between raids and flagship volleys
  escortRows: number // Rows of escorts below the flagship
}

// ─── Difficulty Config ────────────────────────────────────────────────────────

/** Encounters in a chapter, from First Contact to The Flagship. */
export const CHAPTER_WAVES = 8

/** Complete difficulty tuning surface. One document = one named config. */
export interface DifficultyConfig {
  name: string // e.g. "ship-v1", "flatter-multi-A"
  base: {
    alienShootRate: number // probability per tick
    alienMoveIntervalTicks: number // ticks between alien moves
  }
  perPlayerCount: Record<
    1 | 2 | 3 | 4,
    {
      speedMult: number
      shootMult: number
      cols: number
      rows: number
      lives: number // starting lives for each player before livesMode scaling
      barriers: number
    }
  >
  livesMode: 'shared' | 'per-player' // per-player multiplies lives by count
  waveRamp: {
    soloStartCols?: number // Add a column on each side per wave up to the solo grid width
    speedPctPerWave: number // 0 = current behavior
    shootPctPerWave: number // 0 = current behavior
    maxWaveForRamp: number // ramp caps here (classic SI capped at wave 8)
  }
  /** Shape of the eight-wave chapter. Absent in configs before ship-v5. */
  arc?: DifficultyArc
}

/**
 * Tension across a chapter, and how much of it each later chapter adds.
 * "Rush" is how much an encounter quickens as its fleet is destroyed:
 * 0 keeps a steady march, 1 adds the full solo speed for the last alien.
 */
export interface DifficultyArc {
  opening: number[] // Fire multipliers for a match's first waves, whose fleets never quicken
  fire: number[] // Fire multiplier for each of the eight encounters
  rush: number[] // Peak rush for each of the eight encounters
  rushFire: number // Extra fire per unit of current rush
  chapterFire: number // Extra fire per completed chapter, as a fraction
  chapterRush: number // Extra rush per completed chapter, as a fraction
  maxChapters: number // Completed chapters after which the growth stops
  flagshipHull: number // Hull multiplier for a solo first flagship
  flagshipHullPerPlayer: number // Added to that multiplier per teammate
  flagshipHullPerChapter: number // The same for each completed chapter
  flagshipEscortsPerChapter?: number // Extra escort rows for each completed chapter. Absent in ship-v5
  attackPacePerPlayer: number // More frequent raids and volleys per teammate, as a fraction
  attackPacePerChapter: number // The same for each completed chapter
  repairShelters: boolean // Rebuild every shelter after a flagship
}

/**
 * ship-v6 keeps the first three waves calm, then builds to the flagship with
 * a rest at the bonus round. Later chapters grow mostly through aimed attacks,
 * which a player can read, and less through random fire.
 *
 * Solo fire is far lighter than one player's share of a crew's. A lone ship
 * has nobody to draw shots away or to fight on while it respawns.
 * Measured with the simulator: specs/difficulty-tuning-spec.md §8.
 */
export const DEFAULT_DIFFICULTY: DifficultyConfig = {
  name: 'ship-v6',
  base: {
    alienShootRate: 0.016, // matches DEFAULT_CONFIG.baseAlienShootRate
    alienMoveIntervalTicks: 18, // matches DEFAULT_CONFIG.baseAlienMoveIntervalTicks
  },
  perPlayerCount: {
    1: { speedMult: 1.0, shootMult: 0.4, cols: 11, rows: 5, lives: 3, barriers: 3 },
    2: { speedMult: 1.25, shootMult: 1.1, cols: 11, rows: 5, lives: 4, barriers: 4 },
    3: { speedMult: 1.5, shootMult: 1.5, cols: 11, rows: 5, lives: 5, barriers: 4 },
    4: { speedMult: 1.75, shootMult: 1.7, cols: 11, rows: 6, lives: 5, barriers: 4 },
  },
  livesMode: 'shared',
  waveRamp: {
    soloStartCols: 7,
    speedPctPerWave: 0,
    shootPctPerWave: 0,
    maxWaveForRamp: 8,
  },
  arc: {
    opening: [0.12, 0.25, 0.45], // a calm first three waves
    fire: [0.7, 0.85, 0.9, 0.8, 0.9, 1, 1, 1.5],
    rush: [0, 0.3, 0.4, 0.4, 0.55, 0, 1, 0.6], // the last aliens hurry from wave 4
    rushFire: 0.8,
    chapterFire: 1,
    chapterRush: 0.3,
    maxChapters: 3,
    flagshipHull: 1.8, // 11 hits for the core, 5 for each wing
    flagshipHullPerPlayer: 1,
    flagshipHullPerChapter: 1.6,
    flagshipEscortsPerChapter: 1,
    attackPacePerPlayer: 0.25,
    attackPacePerChapter: 0.5,
    repairShelters: true,
  },
}

/**
 * Structurally validate an untrusted value (e.g. JSON.parse of the
 * DIFFICULTY_CONFIG env var) as a DifficultyConfig. Returns a list of
 * issues; empty array means valid. Mirrors validateGameState's shape.
 */
export function validateDifficultyConfig(value: unknown): string[] {
  const issues: string[] = []

  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return ['Config is not an object']
  }
  const c = value as Record<string, unknown>

  if (typeof c.name !== 'string' || c.name.length === 0) {
    issues.push('name must be a non-empty string')
  }

  const isFinitePositive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0
  const isFiniteNonNegative = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0
  const isWholeNumber = (n: unknown) => isFiniteNonNegative(n) && Number.isSafeInteger(n)

  const base = c.base as Record<string, unknown> | undefined
  if (typeof base !== 'object' || base === null) {
    issues.push('base must be an object')
  } else {
    if (!isFiniteNonNegative(base.alienShootRate)) issues.push('base.alienShootRate must be a finite number >= 0')
    if (!isFinitePositive(base.alienMoveIntervalTicks))
      issues.push('base.alienMoveIntervalTicks must be a finite number > 0')
  }

  const perPlayerCount = c.perPlayerCount as Record<string, unknown> | undefined
  if (typeof perPlayerCount !== 'object' || perPlayerCount === null) {
    issues.push('perPlayerCount must be an object')
  } else {
    for (const count of [1, 2, 3, 4] as const) {
      const entry = perPlayerCount[count] as Record<string, unknown> | undefined
      if (typeof entry !== 'object' || entry === null) {
        issues.push(`perPlayerCount.${count} is missing`)
        continue
      }
      if (!isFinitePositive(entry.speedMult))
        issues.push(`perPlayerCount.${count}.speedMult must be a finite number > 0`)
      if (!isFinitePositive(entry.shootMult))
        issues.push(`perPlayerCount.${count}.shootMult must be a finite number > 0`)
      if (!isFinitePositive(entry.cols)) issues.push(`perPlayerCount.${count}.cols must be a finite number > 0`)
      if (!isFinitePositive(entry.rows)) issues.push(`perPlayerCount.${count}.rows must be a finite number > 0`)
      if (!isFinitePositive(entry.lives)) issues.push(`perPlayerCount.${count}.lives must be a finite number > 0`)
      if (!isFiniteNonNegative(entry.barriers))
        issues.push(`perPlayerCount.${count}.barriers must be a finite number >= 0`)
    }
  }

  if (c.livesMode !== 'shared' && c.livesMode !== 'per-player') {
    issues.push("livesMode must be 'shared' or 'per-player'")
  }

  const waveRamp = c.waveRamp as Record<string, unknown> | undefined
  if (typeof waveRamp !== 'object' || waveRamp === null) {
    issues.push('waveRamp must be an object')
  } else {
    if (!isFiniteNonNegative(waveRamp.speedPctPerWave))
      issues.push('waveRamp.speedPctPerWave must be a finite number >= 0')
    if (!isFiniteNonNegative(waveRamp.shootPctPerWave))
      issues.push('waveRamp.shootPctPerWave must be a finite number >= 0')
    if (!isFinitePositive(waveRamp.maxWaveForRamp)) issues.push('waveRamp.maxWaveForRamp must be a finite number > 0')
  }

  if (c.arc !== undefined) {
    const arc = c.arc as Record<string, unknown> | null
    if (typeof arc !== 'object' || arc === null) {
      issues.push('arc must be an object')
    } else {
      if (!Array.isArray(arc.opening) || !arc.opening.every(isFiniteNonNegative))
        issues.push('arc.opening must list finite numbers >= 0')
      for (const key of ['fire', 'rush'] as const) {
        const values = arc[key]
        if (!Array.isArray(values) || values.length !== CHAPTER_WAVES || !values.every(isFiniteNonNegative))
          issues.push(`arc.${key} must list ${CHAPTER_WAVES} finite numbers >= 0`)
      }
      for (const key of [
        'rushFire',
        'chapterFire',
        'chapterRush',
        'flagshipHullPerPlayer',
        'flagshipHullPerChapter',
        'attackPacePerPlayer',
        'attackPacePerChapter',
      ] as const) {
        if (!isFiniteNonNegative(arc[key])) issues.push(`arc.${key} must be a finite number >= 0`)
      }
      if (!isWholeNumber(arc.maxChapters)) issues.push('arc.maxChapters must be an integer >= 0')
      if (arc.flagshipEscortsPerChapter !== undefined && !isWholeNumber(arc.flagshipEscortsPerChapter))
        issues.push('arc.flagshipEscortsPerChapter must be an integer >= 0')
      if (!isFinitePositive(arc.flagshipHull)) issues.push('arc.flagshipHull must be a finite number > 0')
      if (typeof arc.repairShelters !== 'boolean') issues.push('arc.repairShelters must be a boolean')
    }
  }

  if (issues.length) return issues

  const config = value as DifficultyConfig
  const { alienShootRate, alienMoveIntervalTicks } = config.base
  const { maxWaveForRamp, shootPctPerWave, speedPctPerWave, soloStartCols } = config.waveRamp
  if (
    soloStartCols !== undefined &&
    (!Number.isSafeInteger(soloStartCols) || soloStartCols < 1 || soloStartCols > config.perPlayerCount[1].cols)
  ) {
    issues.push('waveRamp.soloStartCols must be an integer between 1 and the solo grid width')
  }
  // The most the arc can ever multiply fire by: the last chapter's last alien.
  const { arc } = config
  const growth = (perChapter: number) => 1 + perChapter * (arc?.maxChapters ?? 0)
  const arcFire = arc
    ? Math.max(...arc.opening, ...arc.fire) *
      growth(arc.chapterFire) *
      (1 + arc.rushFire * Math.max(...arc.rush) * growth(arc.chapterRush))
    : 1
  if (alienShootRate > 1) issues.push('base.alienShootRate must be at most 1')
  if (!Number.isSafeInteger(alienMoveIntervalTicks)) issues.push('base.alienMoveIntervalTicks must be an integer')
  if (!Number.isSafeInteger(maxWaveForRamp)) issues.push('waveRamp.maxWaveForRamp must be an integer')
  for (const count of [1, 2, 3, 4] as const) {
    const entry = config.perPlayerCount[count]
    const path = `perPlayerCount.${count}`
    for (const key of ['rows', 'cols', 'lives', 'barriers'] as const) {
      if (!Number.isSafeInteger(entry[key])) issues.push(`${path}.${key} must be an integer`)
    }
    const left = formationStartX(entry.cols, STANDARD_WIDTH)
    const right = left + (entry.cols - 1) * LAYOUT.ALIEN_COL_SPACING
    if (left - ALIEN_MOVE_STEP <= LAYOUT.ALIEN_MIN_X || right + ALIEN_MOVE_STEP >= LAYOUT.ALIEN_MAX_X) {
      issues.push(`${path}.cols leaves no room to move`)
    }
    const bottom = LAYOUT.ALIEN_START_Y + (entry.rows - 1) * LAYOUT.ALIEN_ROW_SPACING
    if (bottom + LAYOUT.ALIEN_HEIGHT > LAYOUT.BARRIER_Y) issues.push(`${path}.rows overlaps the barriers`)
    if (entry.barriers * BARRIER_SHAPE_COLS * HITBOX.BARRIER_SEGMENT_WIDTH > STANDARD_WIDTH) {
      issues.push(`${path}.barriers exceeds screen width`)
    }
    const ramp = maxWaveForRamp - 1
    const chance = alienShootRate * (entry.shootMult * (1 + shootPctPerWave * ramp)) * arcFire
    if (!Number.isFinite(chance) || chance > 1) issues.push(`${path} shot probability exceeds 1`)
    if (
      !Number.isFinite(entry.speedMult * (1 + speedPctPerWave * ramp)) ||
      !Number.isFinite(alienMoveIntervalTicks / entry.speedMult)
    )
      issues.push(`${path} invalid move interval`)
  }
  return issues
}

function formationStartX(cols: number, width: number): number {
  const gridWidth = (cols - 1) * LAYOUT.ALIEN_COL_SPACING + LAYOUT.ALIEN_WIDTH
  return Math.floor((width - gridWidth) / 2)
}

/** Event names that can be emitted during gameplay (matches ServerEvent.name) */
export type GameEvent =
  | 'player_joined'
  | 'player_left'
  | 'player_ready'
  | 'player_unready'
  | 'player_died'
  | 'player_respawned'
  | 'countdown_tick'
  | 'countdown_cancelled'
  | 'game_start'
  | 'alien_killed'
  | 'score_awarded'
  | 'wave_complete'
  | 'game_over'
  | 'invasion'
  | 'ufo_spawn'

// ─── Game State ───────────────────────────────────────────────────────────────

export type GameStatus = 'waiting' | 'countdown' | 'wipe_exit' | 'wipe_hold' | 'wipe_reveal' | 'playing' | 'game_over'

export interface TeamStats {
  shotsFired: number
  hits: number
  perfectWaves: number
  lastPlayerSaves: number
  deathsThisWave: number
  departureThisWave: boolean
  lastAward: { wave: number; kind: 'perfect' | 'save' } | null
}

export interface ChapterNotice {
  text: string
  kind: 'rescue' | 'intercept' | 'save' | 'capture' | 'warning'
  until: number
}

export interface FlagshipSalvo {
  at: number
  outer: boolean
  fan: boolean
}

export interface GameState {
  chapter?: {
    started: number // First playing tick of this encounter
    notice?: ChapterNotice
    disruptedUntil?: number
    salvo?: FlagshipSalvo
  }
  // Present while a fleet that quickens is in play (see fleetRush).
  march?: {
    fleet: number // Aliens in the formation at the start of the wave
    at?: number // Tick of the last formation step
  }
  roomCode: string // 6-char base36 (0-9, A-Z) user-visible room code
  mode: 'solo' | 'coop'
  teamStats?: TeamStats // Set for matches that started in co-op, even if a player later leaves.
  status: GameStatus
  result: 'victory' | 'defeat' | null
  ending?: Ending // Set with game_over
  paused?: boolean // Solo only: no tick runs until the player returns
  tick: number
  rngSeed: number // Seeded RNG state for determinism

  // Countdown state (only valid when status === 'countdown')
  countdownRemaining: number | null // 3, 2, 1, or null

  players: Record<string, Player>
  readyPlayerIds: string[] // Lobby readiness or, during co-op results only, rematch votes

  // All game entities in a single array with discriminated union
  entities: Entity[]

  wave: number
  maxLives: number // Maximum lives per player (3 solo, 5 co-op). Set at game
  // start from ScaledConfig.lives. Never changes during gameplay.
  // Used by client to render empty heart indicators.
  lives: number // Display/initial value only (3 solo, 5 co-op). Set at game
  // start from ScaledConfig.lives and on invasion (set to 0).
  // NOT decremented on player death — the reducer decrements
  // Player.lives instead. Used by GameRoom.endGame() to
  // distinguish victory vs defeat. TODO: consider removing this
  // in favor of deriving from Player.lives to avoid ambiguity.
  score: number
  alienDirection: 1 | -1

  // Wipe state: server-controlled transition timing
  wipeTicksRemaining: number | null // Countdown for current wipe phase
  wipeWaveNumber: number | null // Wave number to display during wipe

  // Debug flag: completely disable alien shooting
  alienShootingDisabled: boolean

  // Monotonic counter for `e_<n>` entity IDs. Lives in GameState (not Durable
  // Object instance state) so the reducer alone can spawn entities — required
  // for reducer-only simulation. See specs/difficulty-tuning-spec.md §3.4.
  nextEntityId: number

  // Difficulty document snapshot, set at game start (env override or
  // DEFAULT_DIFFICULTY). The reducer reads THIS — never a module constant —
  // so a running game is self-describing and simulations can vary the
  // config per run. See specs/difficulty-tuning-spec.md §2.3.
  difficulty: DifficultyConfig

  config: GameConfig
}

// ─── Wipe Timing Constants ────────────────────────────────────────────────────
// Server-side wipe phase durations at 30Hz tick rate
// These are the canonical values - client should derive from these

export const WIPE_TIMING = {
  /** Ticks for iris closing (1.5 seconds at 30Hz) */
  EXIT_TICKS: 45,
  /** Ticks for black screen with wave title (1.5 seconds at 30Hz) */
  HOLD_TICKS: 45,
  /** Ticks for iris opening + aliens entering (1.5 seconds at 30Hz) */
  REVEAL_TICKS: 45,
} as const

// ─── Barrier Factory ──────────────────────────────────────────────────────────

/** Canonical barrier shape - arch with gap in center bottom */
const BARRIER_SHAPE = [
  [1, 1, 1, 1, 1], // Top row: solid
  [1, 1, 0, 1, 1], // Bottom row: gap in center (arch)
] as const

/**
 * Create barrier segments from the canonical shape.
 * Each segment starts with health=4.
 */
export function createBarrierSegments(): BarrierSegment[] {
  const segments: BarrierSegment[] = []
  for (let row = 0; row < BARRIER_SHAPE.length; row++) {
    for (let col = 0; col < BARRIER_SHAPE[row].length; col++) {
      if (BARRIER_SHAPE[row][col]) {
        segments.push({ offsetX: col, offsetY: row, health: 4 })
      }
    }
  }
  return segments
}

// ─── Alien Formation Factory ──────────────────────────────────────────────────

/**
 * Create an alien formation grid.
 * This is the canonical formation creation logic - use this everywhere.
 *
 * @param cols - Number of columns
 * @param rows - Number of rows
 * @param screenWidth - Screen width for centering (default: STANDARD_WIDTH)
 * @param idGenerator - Function to generate unique IDs (default: counter-based)
 * @returns Array of AlienEntity objects
 */
export function createAlienFormation(
  cols: number,
  rows: number,
  screenWidth: number = STANDARD_WIDTH,
  idGenerator?: () => string,
): AlienEntity[] {
  const aliens: AlienEntity[] = []
  const startX = formationStartX(cols, screenWidth)

  let idCounter = 0
  const generateId = idGenerator || (() => `alien-${idCounter++}`)

  for (let row = 0; row < rows; row++) {
    const type = FORMATION_ROWS[row] || 'octopus'
    for (let col = 0; col < cols; col++) {
      aliens.push({
        kind: 'alien',
        id: generateId(),
        type,
        row,
        col,
        x: startX + col * LAYOUT.ALIEN_COL_SPACING,
        y: LAYOUT.ALIEN_START_Y + row * LAYOUT.ALIEN_ROW_SPACING,
        alive: true,
        points: ALIEN_REGISTRY[type].points,
        entering: false,
      })
    }
  }
  return aliens
}

// ─── Seeded RNG ───────────────────────────────────────────────────────────────

/**
 * Seeded random number generator (mulberry32)
 * Mutates state.rngSeed and returns value in [0, 1)
 */
export function seededRandom(state: GameState): number {
  state.rngSeed += 0x6d2b79f5
  let t = state.rngSeed
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  state.rngSeed = t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

// Re-export protocol types for convenience (single import source)
export * from './protocol'
