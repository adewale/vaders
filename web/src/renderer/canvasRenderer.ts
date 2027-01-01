// web/src/renderer/canvasRenderer.ts
// Canvas renderer: converts GameState to draw commands, then paints to canvas 2D context.

import type { AlienEntity, BulletEntity, GameState, Player, PlayerSlot } from '../../../shared/types'
import { FEEL } from '../../../shared/feel'
import { chapterWave, clearTitle, lastStand, waveBrief, waveTitle } from '../../../shared/chapter'
import {
  getAliens,
  getBullets,
  getBarriers,
  getUFOs,
  LAYOUT,
  STANDARD_WIDTH,
  STANDARD_HEIGHT,
  WIPE_TIMING,
  ALIEN_BULLET_SKIP_INTERVAL,
} from '../../../shared/types'
import { PIXEL_ART, SPRITE_SIZE } from '../../../client-core/src/sprites/bitmaps'
import { chapterBitmap, ROLE_COLORS } from '../../../client-core/src/sprites/chapter'
import { COLORS, GRADIENT_COLORS } from '../../../client-core/src/sprites/colors'
import { getUFOColor } from '../../../client-core/src/effects/colorCycling'
import { finalHitFrame } from '../../../client-core/src/animation/finalHit'
import { emitFinalHit } from './finalHit'
import { clearCountdown, displayedWave, waveClearFrame, waveColors } from '../../../client-core/src/animation/waveTheme'
import { StarfieldSystem, starX } from '../../../client-core/src/animation/starfield'
import { armourGlint, chargingSalvo } from '../../../client-core/src/animation/encounters'
import { formationPose, formationY } from '../../../client-core/src/animation/formation'
import { ENABLE_STARFIELD } from '../../../client-core/src/config/featureFlags'
import { ConfettiSystem } from '../../../client-core/src/animation/confetti'
import { detectLocalDamage, motionScale } from '../../../client-core/src/effects/damageFeedback'
// DissolveSystem removed from web renderer — replaced by ExplosionSystem which
// uses smooth radial gradients instead of blocky CELL-sized rects.
import { ExplosionSystem } from './explosions'
import { emitShipIndicators } from './shipIndicators'
import { emitDiveLock, emitAlienSignals, emitRescue, emitTractorBeam, emitLastStand } from './chapterEffects'
import { bulletGlow } from './bulletGlow'
import { emitBarrierSurface } from './barrierSurface'
import { applyBloom, drawScanlines } from './crtEffect'
import { NebulaSystem } from './nebula'
import { ShootingStarSystem } from './shootingStars'
import { getDistantPlanetImage, getDistantPlanetPosition, DISTANT_PLANET_ALPHA } from './distantPlanet'
import { getBitmapImage, getFleetMask } from './spriteAtlas'
import { alienTile, pilotTile, saucerTile } from './fleet'
import { CEL_CHIPS } from './celHudArt'
import {
  type CelActor,
  celActorsReady,
  celAlien,
  celHull,
  celPilot,
  celSaucer,
  drawCelActor,
  drawCelCrew,
  drawCelHalo,
} from './celActors'
import { type ArtStyle, type CelCommand, diveBank, paintCel } from './celScene'
import { getSchemeOverride, getCurrentScheme } from './colorSchemes'
import { FONT_HUD, FONT_DISPLAY, canvasFont, canvasFontBold } from '../typography'

// ─── Constants ────────────────────────────────────────────────────────────────

/** Pixel width of one terminal cell on the canvas */
export const CELL_W = 8

/** Pixel height of one terminal cell on the canvas */
export const CELL_H = 16

// Follow the original stepped delta. Compute the lighting positions once
// from the same bitmap that the atlas uses, in canvas pixels.
const hullPixelW = (SPRITE_SIZE.player.width * CELL_W) / PIXEL_ART.player[0].length
const hullPixelH = (SPRITE_SIZE.player.height * CELL_H) / PIXEL_ART.player.length
const glintWidth = 2
const rimOffsets = [
  PIXEL_ART.player[1].indexOf(1) * hullPixelW,
  (PIXEL_ART.player[1].lastIndexOf(1) + 1) * hullPixelW - glintWidth,
]
const hullTop = PIXEL_ART.player[0].map((_, x) => PIXEL_ART.player.findIndex((row) => row[x]) * hullPixelH)

// ─── Draw Command Types ──────────────────────────────────────────────────────

/**
 * A single stop in a radial gradient: offset in 0..1, hex color with optional
 * alpha (0..1). Used to describe smooth explosions, glows, and nebula highlights
 * without pixellated rects.
 */
export interface GradientStop {
  offset: number // 0..1
  color: string // e.g. '#ffeeaa'
  alpha: number // 0..1
}

export type DrawCommand =
  | CelCommand
  | { type: 'clear'; width: number; height: number; fill: string }
  | {
      type: 'sprite'
      x: number
      y: number
      width: number
      height: number
      pixels: number[][]
      color: string
      celActor?: CelActor
      bank?: number
      halo?: { color: string; width: number }
      /** Everyone flying this exact cell. The hull is shared out between them. */
      crew?: CelActor[]
      fleetTile?: number
      fleetFlash?: number
      gradientColors?: { bright: string; dark: string }
      alpha?: number
      kind?: string
    }
  | {
      type: 'rect'
      x: number
      y: number
      width: number
      height: number
      fill: string
      alpha?: number
      isStar?: boolean
      isParticle?: boolean
      isConfetti?: boolean
      kind?: string
    }
  | {
      type: 'text'
      x: number
      y: number
      text: string
      centered?: boolean
      maxWidth?: number
      color: string
      font?: string
      shadowBlur?: number
      kind?: string
    }
  /**
   * Right- or left-aligned horizontal row of text segments sharing a y and a
   * baseline. The executor uses ctx.measureText to lay segments out at render
   * time, which fixes alignment when per-glyph widths differ from the
   * hand-rolled `fontSize * 0.6`-style estimates that the build step can't
   * know accurately (notably the mixed-font lives HUD: VT323 label +
   * Unicode hearts).
   *
   *  align='right': x is the RIGHT edge of the row; segments are laid out
   *    so the last segment's right edge lands at x and preceding segments
   *    stack to the left.
   *  align='left':  x is the LEFT edge of the row; segments flow rightward.
   *  baseline: forwarded to ctx.textBaseline. 'top' means y is the top edge.
   */
  | {
      type: 'text-row'
      x: number
      y: number
      align: 'left' | 'right'
      baseline?: 'top' | 'alphabetic'
      segments: Array<{ text: string; color: string; font?: string; shadowBlur?: number }>
      kind?: string
    }
  | {
      type: 'image'
      x: number
      y: number
      image: CanvasImageSource
      alpha: number
      kind?: string
      compositeOp?: GlobalCompositeOperation
    }
  /**
   * Smooth filled circle. Used for explosion particles & glows so they don't
   * look like pixellated rectangles. (cx, cy) is the centre in canvas pixels.
   */
  | {
      type: 'circle'
      cx: number
      cy: number
      radius: number
      fill: string
      alpha?: number
      blur?: number
      kind?: string
      compositeOp?: GlobalCompositeOperation
    }
  /**
   * Radial gradient disk — centred at (cx, cy) with the given radius. Stops
   * describe how colour/alpha fades from centre to edge. Ideal for fireball
   * explosions, soft glows, or shockwave blooms.
   */
  | {
      type: 'radial'
      cx: number
      cy: number
      radius: number
      stops: GradientStop[]
      blur?: number
      kind?: string
      compositeOp?: GlobalCompositeOperation
    }

// ─── Build Draw Commands ──────────────────────────────────────────────────────

// Module-level effect systems (stateful across frames)
const starfield = new StarfieldSystem({ width: 120, height: 36, density: 0.015, unicode: false })
const nebula = new NebulaSystem({ width: 120 * 8, height: 36 * 16 })
const shootingStars = new ShootingStarSystem({ width: STANDARD_WIDTH * CELL_W, height: STANDARD_HEIGHT * CELL_H })

/**
 * Minimum tick gap between two score-bump arms. With a 3-tick bump window,
 * a cooldown of 10 ticks (~333ms at 30Hz) caps retriggers to ~3/sec even
 * in rapid chain-kill situations.
 */
const SCORE_BUMP_COOLDOWN_TICKS = 10
/** Ticks remaining to render a score "bump" — SCORE text briefly larger/glowing. */
let scoreBumpTicks = 0
/**
 * Last tick on which the score bump was armed. Used to debounce rapid-fire
 * kills: without this, every `score > prevScore` comparison set
 * `scoreBumpTicks = 3`, so a chain of kills kept the HUD SCORE text popped
 * continuously — visible as an HUD flicker during busy waves. Now the bump
 * only re-arms if >= SCORE_BUMP_COOLDOWN_TICKS have passed since the
 * previous arm.
 */
let lastScoreBumpTick = -SCORE_BUMP_COOLDOWN_TICKS
/** Ticks remaining to render a wave glow burst around WAVE text. */
let waveBurstTicks = 0
/** Ticks remaining to render FIGHT! flash (triggered on wipe_reveal→playing). */
let fightFlashTicks = 0
/** Previous status seen across buildDrawCommands calls (for transition detection). */
let prevGameStatus: string | null = null
/** Total duration of each flash when triggered (for alpha ramp). */
const FLASH_DURATION_TICKS = 15

// ─── Screen Shake & Damage Flash ──────────────────────────────────────────────
// Module-level state so renderer stays synchronous and tests can inspect it.
let shakeTicks = 0
let shakeIntensity = 0
/**
 * Duration originally requested when the shake was armed — kept so the
 * executor can compute a linear decay factor (current / duration) without
 * separately storing progress.
 */
let shakeDuration = 0
let flashTicks = 0
let flashDuration = 0
let flashColor = 'rgba(255, 255, 255, 1)'

/**
 * Reduce-motion preference (set from `prefers-reduced-motion` in App.tsx).
 * When on, screen shake is scaled to zero; the damage flash still plays so
 * the hit stays readable. A preference, so resetEffects() leaves it alone.
 */
let reduceMotion = false

export function setReduceMotion(value: boolean): void {
  reduceMotion = value
}

export function triggerShake(intensity: number, duration = 12): void {
  shakeTicks = duration
  shakeDuration = duration
  shakeIntensity = intensity * motionScale(reduceMotion)
}

/**
 * Deterministic 2D jitter for the screen shake.
 *
 * Originally the executor called `Math.random()` on every rAF frame (~60Hz)
 * while the shake window was open. Because the renderer runs at 60Hz but the
 * server ticks at 30Hz, that re-rolled the displacement twice per tick and
 * read as whole-scene flicker rather than a shake. Using two out-of-phase
 * sines with a linear decay factor driven off (shakeTicks / shakeDuration):
 *
 *   - Stable within a single tick: same inputs → same outputs. Tests can
 *     assert this without mocking Math.random.
 *   - Varies across ticks: the shake still looks alive, not a static offset.
 *   - Bounded: |dx|, |dy| ≤ shakeIntensity * decay ≤ shakeIntensity.
 *   - Decays smoothly to zero by end of the shake window.
 *
 * The frequency multipliers (3.73 and 4.19) are intentionally incommensurate
 * so the (dx, dy) trace traces a lissajous-ish path instead of returning to
 * the same point each tick.
 */
function shakeJitter(tick: number): { dx: number; dy: number } {
  if (shakeTicks <= 0 || shakeIntensity <= 0 || shakeDuration <= 0) {
    return { dx: 0, dy: 0 }
  }
  const decay = shakeTicks / shakeDuration
  const dx = Math.sin(tick * 3.73) * shakeIntensity * decay
  const dy = Math.cos(tick * 4.19) * shakeIntensity * decay
  return { dx, dy }
}

export function triggerFlash(color: string, duration: number): void {
  flashTicks = duration
  flashDuration = duration
  flashColor = color
}

/** The shake that is running. The workshop measures it. */
export function shakeNow(): { ticks: number; intensity: number } {
  return { ticks: shakeTicks, intensity: shakeIntensity }
}

export function _getFlashStateForTests(): { ticks: number; duration: number; color: string } {
  return { ticks: flashTicks, duration: flashDuration, color: flashColor }
}

/** Inspector for the set of already-seen dead alien ids. Used by tests to
 * assert that the in-place replay reset clears match-level accumulators. */
export function _getSeenDeadIdsForTests(): { size: number } {
  return { size: seenDeadAlienIds.size + seenDeadUfoIds.size + seenDeadPlayerIds.size }
}

/** Inspector for the victory-confetti latch. See replay-state-reset tests. */
export function _getConfettiStartedForTests(): boolean {
  return confettiStarted
}

/**
 * Inspector for the score-bump debounce mechanism. Exposes both the
 * currently-armed bump-ticks counter and the tick the bump was last armed.
 * Tests use this to verify the cooldown gate directly rather than only
 * observing the downstream font-size effect.
 */
export function _getScoreBumpStateForTests(): { ticks: number; lastArmedTick: number } {
  return { ticks: scoreBumpTicks, lastArmedTick: lastScoreBumpTick }
}

/**
 * Comprehensive match-scoped inspector. Returns plain data (sizes, lengths,
 * counter values) for EVERY module-level accumulator that must be reset on
 * tick-rewind (i.e. when the server starts a new match in the same room and
 * the GameScreen stays mounted). Does NOT leak internal Set/Map references.
 *
 * Paired with the replay-state-reset tests to assert exhaustively that
 * resetEffects() — and the tick-rewind path that calls it — clears
 * everything that could carry state from match N into match N+1.
 */
export function _getMatchStateForTests(): {
  seenDeadAlienIdsSize: number
  seenDeadUfoIdsSize: number
  seenDeadPlayerIdsSize: number
  confettiStarted: boolean
  barrierShimmersLength: number
  prevGameStatus: string | null
  lastProcessedTick: number
  scoreBumpTicks: number
  lastScoreBumpTick: number
  waveBurstTicks: number
  fightFlashTicks: number
  shakeTicks: number
  shakeIntensity: number
  shakeDuration: number
  flashTicks: number
  flashDuration: number
  flashColor: string
} {
  return {
    seenDeadAlienIdsSize: seenDeadAlienIds.size,
    seenDeadUfoIdsSize: seenDeadUfoIds.size,
    seenDeadPlayerIdsSize: seenDeadPlayerIds.size,
    confettiStarted,
    barrierShimmersLength: barrierShimmers.size,
    prevGameStatus,
    lastProcessedTick,
    scoreBumpTicks,
    lastScoreBumpTick,
    waveBurstTicks,
    fightFlashTicks,
    shakeTicks,
    shakeIntensity,
    shakeDuration,
    flashTicks,
    flashDuration,
    flashColor,
  }
}

/**
 * The expected "clean slate" values for every field reported by
 * _getMatchStateForTests(). Exposed as a constant so tests can do a full
 * struct-equality assertion rather than repeating the literal values.
 * lastScoreBumpTick starts at -SCORE_BUMP_COOLDOWN_TICKS so the very first
 * score change can arm the bump without waiting for the cooldown window.
 */
export const _RESET_MATCH_STATE = {
  seenDeadAlienIdsSize: 0,
  seenDeadUfoIdsSize: 0,
  seenDeadPlayerIdsSize: 0,
  confettiStarted: false,
  barrierShimmersLength: 0,
  prevGameStatus: null as string | null,
  lastProcessedTick: -1,
  scoreBumpTicks: 0,
  lastScoreBumpTick: -SCORE_BUMP_COOLDOWN_TICKS,
  waveBurstTicks: 0,
  fightFlashTicks: 0,
  shakeTicks: 0,
  shakeIntensity: 0,
  shakeDuration: 0,
  flashTicks: 0,
  flashDuration: 0,
  flashColor: 'rgba(255, 255, 255, 1)',
} as const

/** Per-layer star dot sizes (px) — creates parallax: bigger = closer. */
const STAR_LAYER_SIZES = [1, 2, 3] as const
// Preserve the dark windows of both saucer poses. Illuminate one inset
// pane at a time, using only the transparent pixels inside the cabin.
const saucerWindows = [PIXEL_ART.ufo.a, PIXEL_ART.ufo.b].map((pose) =>
  pose[2].flatMap((pixel, x) => (!pixel && pose[1][x] && pose[3][x] ? [x] : [])),
)
// (dissolveSystem removed — ExplosionSystem owns all death particles)
const explosionSystem = new ExplosionSystem()
// A clearing blast can cover several lanes. Draw it behind returning pilots.
const finalBlast = new ExplosionSystem()
const confettiSystem = new ConfettiSystem(
  { width: 120, height: 36 },
  { useAscii: true, particlesPerBurst: 30, maxParticles: 150 },
)

// The eased place of the local ship, -1 to 1. It leans the scenery very gently.
let skyLean = 0
let skyLeanTick = -1

/** How far a pilot leans into a turn, in radians. Drawing only. */
const MAX_BANK = 0.13
const banks = new Map<string, { angle: number; clock: number }>()

function easeBank(player: Player, clock: number): number {
  if (reduceMotion) return 0
  const { left, right } = player.inputState ?? { left: false, right: false }
  const target = (Number(right) - Number(left)) * MAX_BANK
  const last = banks.get(player.id)
  const passed = last ? Math.max(0, clock - last.clock) : 0
  // A new life, wave or replay starts level.
  const angle =
    !last || clock < last.clock - 2 || passed > 30
      ? 0
      : last.angle + (target - last.angle) * (1 - Math.exp(-passed / 2.5))
  banks.set(player.id, { angle, clock })
  return angle
}

/**
 * The server holds enemy fire for one tick in five. Spread that pause over
 * the other four, so a shot falls at one speed. The drawing stays within
 * half a cell of the shot that hits.
 */
function evenFall(y: number, tick: number): number {
  const beat = tick % ALIEN_BULLET_SKIP_INTERVAL
  return y + 0.4 - beat / ALIEN_BULLET_SKIP_INTERVAL
}

/** Your own ship is drawn a step ahead of the server. Let a shot leave its nose, then join its lane. */
function fromNose(owner: Player | undefined, x: number, y: number): number {
  if (!owner?.alive) return x
  const flown = Math.max(0, LAYOUT.PLAYER_Y - LAYOUT.BULLET_SPAWN_OFFSET - y)
  const pull = Math.max(0, 1 - flown / 3)
  return x + Math.max(-2, Math.min(2, owner.x - x)) * pull * pull
}

function easeSkyLean(player: Player | null | undefined, tick: number): number {
  if (reduceMotion) return 0
  const target = player?.alive ? 1 - player.x / (STANDARD_WIDTH / 2) : skyLean
  const passed = tick - skyLeanTick
  if (skyLeanTick < 0 || passed < 0) skyLean = target
  else skyLean += (target - skyLean) * (1 - Math.exp(-passed / 22))
  skyLeanTick = tick
  return skyLean
}

// Tick tracking to only advance systems on frame changes
let lastProcessedTick = -1
let confettiStarted = false
const seenDeadAlienIds = new Set<string>()
const seenDeadUfoIds = new Set<string>()
/**
 * Player ids we've already fired a death explosion for. Without this latch,
 * a player staying dead across multiple ticks (before respawning) would
 * spawn a new explosion every frame. Reset on resetEffects() / tick-rewind
 * in step with seenDeadAlienIds / seenDeadUfoIds (bug #2).
 */
const seenDeadPlayerIds = new Set<string>()

// Only the brief hit flash needs history, keyed by the segment's canvas position.
const barrierShimmers = new Map<number, number>()

/** Reset all stateful effect systems. Call between unrelated test runs. */
export function resetEffects(): void {
  lastProcessedTick = -1
  lastDrawn = undefined
  skyLeanTick = -1
  banks.clear()
  confettiStarted = false
  seenDeadAlienIds.clear()
  seenDeadUfoIds.clear()
  seenDeadPlayerIds.clear()
  shakeTicks = 0
  shakeIntensity = 0
  shakeDuration = 0
  flashTicks = 0
  flashDuration = 0
  flashColor = 'rgba(255, 255, 255, 1)'
  scoreBumpTicks = 0
  lastScoreBumpTick = -SCORE_BUMP_COOLDOWN_TICKS
  waveBurstTicks = 0
  fightFlashTicks = 0
  prevGameStatus = null
  starfield.reset()
  shootingStars.reset()
  confettiSystem.stop()
  // (legacy DissolveSystem removed from web renderer)
  explosionSystem.reset()
  finalBlast.reset()
  barrierShimmers.clear()
}

// A ship can leave the firing line without dying. A skipped sync can take
// us straight from a live hull to a returning one.
function inRescue(player: Player | undefined): boolean {
  return !!player?.captured || player?.rescueY != null
}

function celHudCommand(state: GameState, playerId: string | null, small: boolean): DrawCommand {
  const bump = !reduceMotion && scoreBumpTicks > 0
  return { type: 'cel', kind: 'hud', state, local: playerId, compact: !small, small, bump }
}

/** A third of a second. */
const LOOK_BACK_TICKS = 10
let lastDrawn: { state: GameState; prevState?: GameState | null; lerpT?: number } | undefined
/** Exactly what the latest picture shows, so the workshop can draw hit areas over it. */
export const drawnState = () => lastDrawn

/** A bolt from the flagship's centre or its outer guns, which Cel draws heavier. */
export const isCannonShot = (bullet: BulletEntity, wave: number) =>
  bullet.ownerId === null && chapterWave(wave) === 8 && /^ab_\d+_e_\d+_(?:0|-?3)$/.test(bullet.id)

/**
 * Convert game state into an ordered list of draw commands.
 * This is a pure function with no side effects (except starfield memoization).
 */
export function buildDrawCommands(
  state: GameState,
  playerId: string | null,
  prevState?: GameState | null,
  scale?: number,
  lerpT?: number,
  style: ArtStyle = 'classic',
): DrawCommand[] {
  // In-place replay detection. GameScreen stays mounted across waves and
  // into the next match (same room), so `useEffect(() => resetEffects, [])`
  // on unmount doesn't fire between games. Without this guard, module
  // accumulators (seenDeadAlienIds, confettiStarted, barrierShimmers,
  // prevGameStatus, etc.) carry forward from one match to the next and
  // cause subtle bugs: phantom explosion suppression, confetti that doesn't
  // re-fire on a second victory, flashes on fresh barriers. The heuristic is
  // "tick went backwards after we'd already processed a meaningful tick" —
  // that only happens when the server restarts the game. Ignore the very
  // first call (lastProcessedTick === -1) so fresh mounts aren't clobbered.
  if (lastProcessedTick > 0 && state.tick < lastProcessedTick) {
    resetEffects()
  }
  // A busy machine skips snapshots. What happened in them still needs its
  // explosion, shake and flash, so look back to the last picture drawn. Not
  // far back: a tab that was hidden for a while starts afresh.
  const drawn = lastDrawn?.state
  const skipped = drawn && prevState && drawn.roomCode === state.roomCode && drawn.tick < prevState.tick
  const since = skipped && state.tick - drawn.tick <= LOOK_BACK_TICKS ? drawn : prevState
  lastDrawn = { state, prevState, lerpT }

  const commands: DrawCommand[] = []
  const cel = style === 'cel' && getCurrentScheme() === 'default'
  const inked = cel && celActorsReady()
  const visibleWave = displayedWave(state)
  const smallScreen = (scale ?? 1) < 0.75
  const effectTick = reduceMotion ? 0 : state.tick

  // 1. Clear background
  commands.push({
    type: 'clear',
    width: STANDARD_WIDTH * CELL_W,
    height: STANDARD_HEIGHT * CELL_H,
    fill: '#000000',
  })

  if (cel) {
    // Drift between snapshots even though the actual drawings change on twos.
    const skyTick = reduceMotion ? 0 : state.tick + (lerpT ?? 0)
    const lean = easeSkyLean(playerId ? state.players[playerId] : null, skyTick)
    commands.push({ type: 'cel', kind: 'sky', wave: visibleWave, tick: skyTick, lean })
  } else {
    // 1a. Nebula parallax clouds (drawn under stars)
    for (const call of nebula.getDrawCalls(state.tick)) {
      commands.push({
        type: 'image',
        x: call.x,
        y: call.y,
        image: call.image,
        alpha: call.alpha,
        kind: 'nebula',
        compositeOp: call.compositeOp as GlobalCompositeOperation,
      })
    }

    // 1a-bis. Distant planet — a single low-alpha radial gradient parked in the
    // bottom-right corner. Renders once per frame.
    {
      const planetImage = getDistantPlanetImage()
      if (planetImage) {
        const pos = getDistantPlanetPosition(STANDARD_WIDTH * CELL_W, STANDARD_HEIGHT * CELL_H)
        commands.push({
          type: 'image',
          x: pos.x,
          y: pos.y,
          image: planetImage,
          alpha: DISTANT_PLANET_ALPHA,
          kind: 'distant-planet',
        })
      }
    }

    // 1b. Stars keep their depth and speed as they twinkle and change hue.
    // Gated on the shared feature flag so TUI and web can enable/disable
    // atmospheric background together (prevents cross-frontend drift).
    if (ENABLE_STARFIELD) {
      const starTick = reduceMotion ? 0 : state.tick
      const stars = starfield.getCells(starTick, visibleWave)
      for (const star of stars) {
        const size = STAR_LAYER_SIZES[star.layer]
        commands.push({
          type: 'rect',
          x: Math.floor(starX(star, starTick, STANDARD_WIDTH) * CELL_W),
          y: star.y * CELL_H,
          width: size,
          height: size,
          fill: star.color,
          isStar: true,
          kind: 'star',
        })
      }
    }

    // 1b-bis. Shooting stars — periodic diagonal streaks with fading trails.
    if (!reduceMotion) {
      shootingStars.update(state.tick)
      for (const cmd of shootingStars.getDrawCalls()) commands.push(cmd)
    }
  }

  // 1c. Wave transition announcement — render during wipe_hold AND wipe_reveal.
  // Text pulses alpha/glow; a thin border rect expands with tick for drama.
  // Emitted inline here (so during wipe_hold the screen stays mostly black with
  // just the announcement) and again after the entity pipeline for wipe_reveal
  // (so aliens appear to slide in BEHIND the announcement as it fades).
  const announcingWave =
    (state.status === 'wipe_hold' || state.status === 'wipe_reveal') && state.wipeWaveNumber != null

  if (state.status === 'wipe_hold' && state.wipeWaveNumber != null) {
    if (cel) {
      commands.push(celAnnounceCommand(state, state.wipeWaveNumber, lerpT ?? 0.5, smallScreen))
      const elapsed = WIPE_TIMING.HOLD_TICKS - (state.wipeTicksRemaining ?? 0)
      if (!reduceMotion && elapsed < 8 && state.wave > 1) {
        commands.push({ type: 'cel', kind: 'wipe', wave: state.wave, progress: 1 + elapsed / 8 })
      }
    } else emitWaveAnnouncement(commands, state.wipeWaveNumber, state.tick, scale)
    prevGameStatus = state.status
    return commands
  }

  // 2. Aliens (alive only) — with color cycling (sine-wave brightness modulation)
  // During wipe_reveal, aliens rain in from above screen to their formation y.
  const aliens = getAliens(state.entities)
  const tick = state.tick
  // Exit still shows the old ships even though the reducer advanced the wave.
  // Alternate palettes keep their exact custom colours via the bitmap atlas.
  const fleetWave = !cel && getCurrentScheme() === 'default' ? visibleWave : 0
  const alienPose = formationPose(aliens, effectTick)
  const previousAlienPose = prevState ? formationPose(prevState.entities, reduceMotion ? 0 : prevState.tick) : alienPose
  const salvo = chargingSalvo(state)
  const raiders: DrawCommand[] = []
  // The beam passes behind the formation, cover and both teams' shots.
  for (const alien of aliens) {
    if (!alien.alive || state.status !== 'playing') continue
    if (alien.beamUntil != null && tick < alien.beamUntil) {
      emitTractorBeam(commands, alien, tick, effectTick, CELL_W, CELL_H, cel)
    } else if (alien.flight) {
      emitDiveLock(commands, alien, tick, effectTick, CELL_W, CELL_H, cel)
    }
  }
  for (const alien of aliens) {
    if (!alien.alive) continue
    const sprite: Extract<DrawCommand, { type: 'sprite' }> = {
      type: 'sprite',
      x: alien.x * CELL_W,
      y: formationY(alien, state) * CELL_H,
      width: SPRITE_SIZE.alien.width * CELL_W,
      height: SPRITE_SIZE.alien.height * CELL_H,
      ...alienArt(alien, alienPose, tick, fleetWave),
    }
    // In-flight ships cross the barrier rows. Don't hide them behind cover.
    const layer = alien.flight && alien.flight.phase !== 'warning' ? raiders : commands
    if (inked) {
      sprite.celActor = celAlien(alien, alienPose, effectTick)
      if (!reduceMotion && layer === raiders && alien.beamUntil == null) {
        const tilt = diveBank(alien, tick)
        sprite.bank = tilt
        layer.push({
          type: 'cel',
          kind: 'wake',
          x: sprite.x + sprite.width / 2,
          y: sprite.y + sprite.height / 2,
          tint: sprite.color,
          tilt,
          returning: alien.flight?.phase === 'return',
        })
      }
    }
    layer.push(sprite)
    emitAlienSignals(
      layer,
      alien,
      sprite,
      effectTick,
      salvo,
      inked && alien.captive != null ? celPilot(alien.captive, effectTick) : undefined,
    )
  }

  if (cel && smallScreen && !state.finalHit) commands.push(celHudCommand(state, playerId, true))

  // 3. UFOs (alive only)
  const ufos = getUFOs(state.entities)
  const prevUfoIdsAlive = new Set<string>()
  if (prevState) {
    for (const pu of getUFOs(prevState.entities)) {
      if (pu.alive) {
        prevUfoIdsAlive.add(pu.id)
      }
    }
  }
  const ufoW = SPRITE_SIZE.ufo.width * CELL_W
  const ufoH = SPRITE_SIZE.ufo.height * CELL_H
  for (const ufo of ufos) {
    if (!ufo.alive) continue
    const pose = reduceMotion ? 0 : Math.floor(tick / 15) % 2
    const frame = pose === 0 ? PIXEL_ART.ufo.a : PIXEL_ART.ufo.b
    const ufoColor = getUFOColor(reduceMotion ? 0 : tick)
    const ufoPxX = ufo.x * CELL_W
    const ufoPxY = ufo.y * CELL_H
    const isNewlySpawned = prevState != null && !prevUfoIdsAlive.has(ufo.id)

    // 3a. Shock wave on spawn — single frame, 8 small rects in a ring around UFO center
    if (isNewlySpawned && !cel) {
      const cx = ufoPxX + ufoW / 2
      const cy = ufoPxY + ufoH / 2
      const ringRadius = ufoW * 0.7
      const ringCells = 8
      for (let i = 0; i < ringCells; i++) {
        const angle = (i / ringCells) * Math.PI * 2
        const rx = cx + Math.cos(angle) * ringRadius - 2
        const ry = cy + Math.sin(angle) * ringRadius - 2
        commands.push({
          type: 'rect',
          x: rx,
          y: ry,
          width: 4,
          height: 4,
          fill: ufoColor,
          alpha: 0.8,
          kind: 'ufo-shockwave',
        })
      }
    }

    // 3b. (rainbow trail removed — user rejected as too busy)
    // 3c. (energy-pulse glow halo removed — user rejected as ugly)
    // 3d. (motion-blur streak ghosts removed — user rejected as noisy)
    // 3f. (abduction beam removed per earlier user feedback)
    // 3g. (pulsar rings removed — they looked like a weird outline around the UFO)
    // 3h. (trail particle stragglers removed alongside the rainbow trail)
    // 3i. (warp-distortion ghost removed — it read as a shadow/duplicate below the UFO)

    // 3e. Primary UFO sprite — CONTRACT: exactly at ufo.x * CELL_W, ufo.y * CELL_H.
    // Gradient shading (bright top row / dark bottom row) matches the treatment
    // regular aliens get, so the UFO reads as a shaded 3D-ish sprite instead of
    // a flat blob. Colors cycle with the UFO's rainbow, anchored to the canonical
    // GRADIENT_COLORS.ufo pair for consistency.
    const ufoGrad = GRADIENT_COLORS.ufo
    commands.push({
      type: 'sprite',
      x: ufoPxX,
      y: ufoPxY,
      width: ufoW,
      height: ufoH,
      pixels: frame as unknown as number[][],
      celActor: inked ? celSaucer(effectTick) : undefined,
      fleetTile: saucerTile(fleetWave, pose),
      color: ufoColor,
      gradientColors: {
        // Lean bright-row toward the cycled color so it feels alive with the trail
        bright: ufoColor,
        dark: ufoGrad.dark,
      },
    })
    if (inked) continue
    const panes = saucerWindows[pose]
    const step = reduceMotion ? 0 : Math.floor(tick / 5) % panes.length
    const pane = panes[ufo.direction === -1 ? panes.length - 1 - step : step]
    const pixelW = ufoW / frame[0].length
    const pixelH = ufoH / frame.length
    commands.push({
      type: 'rect',
      kind: 'ufo-window',
      x: ufoPxX + pane * pixelW + 1,
      y: ufoPxY + 2 * pixelH + 1,
      width: pixelW - 2,
      height: pixelH - 2,
      fill: '#ffffff',
    })
  }

  // 4. Bullets — interpolate y between prevState and state for smooth motion
  const bullets = getBullets(state.entities)
  const hostileBolts: CelCommand[] = []
  const enemyHeads: Array<{ x: number; y: number }> = []
  const emberColors = ['#ffad42', '#ff6827', '#ff3620']
  const previousBullets = prevState ? getBullets(prevState.entities) : []
  const prevBulletById = new Map<string, BulletEntity>()
  for (const bullet of previousBullets) prevBulletById.set(bullet.id, bullet)
  // Default to midpoint (0.5) for backward compat when lerpT is not supplied.
  const t = lerpT ?? 0.5
  // Track muzzle flash effects keyed by bullet id — briefly show on first frame.
  for (const bullet of bullets) {
    const isPlayerBullet = bullet.ownerId !== null
    const prev = prevBulletById.get(bullet.id)
    // Linear interpolate from prev→current using lerpT; callers driving a
    // requestAnimationFrame loop compute t from elapsed time since the last
    // server tick to produce smooth per-frame motion.
    let renderX = prev ? prev.x + (bullet.x - prev.x) * t : bullet.x
    let renderY = prev ? prev.y + (bullet.y - prev.y) * t : bullet.y
    if (cel && isPlayerBullet) {
      if (!prev && prevState) renderY += 1 - t
      renderX = fromNose(state.players[bullet.ownerId ?? ''], renderX, renderY)
    } else if (cel && state.tick === (prevState?.tick ?? state.tick) + 1) {
      const now = evenFall(bullet.y, state.tick)
      // A new shot is already moving when it appears.
      const before = prev ? evenFall(prev.y, state.tick - 1) : now - 1 + 1 / ALIEN_BULLET_SKIP_INTERVAL
      renderY = before + (now - before) * t
    }
    const centerPxX = renderX * CELL_W
    const centerPxY = renderY * CELL_H
    // Resolve slot hue for every player-bullet layer. null = alien bullet.
    // See resolveBulletSlotColor for fallback semantics (orphan owner → slot 1).
    const slotColor = resolveBulletSlotColor(state, bullet)

    // A compact, feathered halo leaves clear space between adjacent lanes.
    const cx = centerPxX + CELL_W / 2
    if (cel) {
      // Hostile cores stay above explosions and bunkers just as in Classic.
      const layer = isPlayerBullet ? commands : hostileBolts
      layer.push({
        type: 'cel',
        kind: 'bolt',
        x: cx,
        y: centerPxY + CELL_H / 2,
        tint: slotColor,
        // Only a battery shot has a muzzle offset after the alien ID.
        // Ordinary escorts fire in this wave too. Unknown IDs keep a dart.
        heavy: isCannonShot(bullet, visibleWave),
        small: smallScreen,
        tick: effectTick + bullet.x,
      })
      continue
    }
    const pulse = isPlayerBullet || reduceMotion ? 0 : 0.06 * Math.sin(state.tick * 0.4)
    commands.push(bulletGlow(cx, centerPxY + CELL_H / 2, slotColor, 0.55 + pulse))

    // A single centred wake begins at the trailing edge. Each step gets
    // narrower and fainter, with no overlap under the bright head.
    const step = isPlayerBullet ? 6 : 8
    for (let i = 0; i < emberColors.length; i++) {
      const width = CELL_W - 2 * (i + 1)
      commands.push({
        type: 'rect',
        x: cx - width / 2,
        y: centerPxY + (isPlayerBullet ? CELL_H + i * step : -(i + 1) * step),
        width,
        height: step,
        fill: slotColor ?? emberColors[i],
        alpha: 0.9 - i * 0.32,
        kind: 'bullet-trail',
      })
    }

    if (slotColor) {
      // White bolt, bright leading tip and two thin slot-coloured edges.
      const [cooler, warmer] = chromaticSplit(slotColor)
      const tip = blendHex(slotColor, '#ffffff', 0.55)
      commands.push(
        { type: 'rect', x: centerPxX, y: centerPxY, width: CELL_W, height: CELL_H, fill: COLORS.bullet.player },
        { type: 'rect', x: cx - 2, y: centerPxY - 3, width: 4, height: 3, fill: tip, kind: 'bullet-core' },
        {
          type: 'rect',
          x: centerPxX - 2,
          y: centerPxY + 3,
          width: 2,
          height: CELL_H - 6,
          fill: cooler,
          alpha: 0.85,
          kind: 'bullet-chromatic',
        },
        {
          type: 'rect',
          x: centerPxX + CELL_W,
          y: centerPxY + 3,
          width: 2,
          height: CELL_H - 6,
          fill: warmer,
          alpha: 0.85,
          kind: 'bullet-chromatic',
        },
      )
      if (!smallScreen && !reduceMotion && state.tick % 3 === 0) {
        commands.push({
          type: 'rect',
          x: state.tick % 2 ? centerPxX - 3 : centerPxX + CELL_W + 1,
          y: centerPxY + 1,
          width: 2,
          height: 2,
          fill: tip,
          alpha: 0.9,
          kind: 'bullet-fizzle',
        })
      }
    } else {
      // Paint live threats after the explosion and impact layers.
      enemyHeads.push({ x: centerPxX, y: centerPxY })
    }

    // 4c.i. Muzzle lightning arc — on new player bullet, draw 3-4 small zigzag
    // cells between the nearest player cockpit and the bullet. Arc is tinted
    // toward the slot hue so it reads as this player's signature flash.
    if (!reduceMotion && isPlayerBullet && slotColor && prevState && !prev) {
      const owner = bullet.ownerId ? state.players[bullet.ownerId] : null
      if (owner?.alive) {
        const cockpitX = owner.x * CELL_W + CELL_W / 2
        const cockpitY = LAYOUT.PLAYER_Y * CELL_H
        // Only emit when owner is nearby (within ~12 cells horizontally)
        if (Math.abs(owner.x - bullet.x) <= 12) {
          // Bright, slot-tinted — was hard-coded '#aaffff'
          const arcFill = blendHex(slotColor, '#ffffff', 0.4)
          const arcCount = 4
          for (let i = 0; i < arcCount; i++) {
            const t = (i + 1) / (arcCount + 1)
            // Linear interpolate, then add zigzag on x based on i
            const lx = cockpitX + (cx - cockpitX) * t
            const ly = cockpitY + (centerPxY + CELL_H / 2 - cockpitY) * t
            const zig = (i % 2 === 0 ? 1 : -1) * 2
            commands.push({
              type: 'rect',
              x: lx + zig - 1,
              y: ly - 1,
              width: 2,
              height: 2,
              fill: arcFill,
              alpha: 0.9,
              kind: 'bullet-arc',
            })
          }
        }
      }
    }

    // 4d. Muzzle flash — only when this bullet is NEW (not present in prev frame).
    // We use prevState bullet IDs as the reference for "was this bullet here last tick?".
    // Player muzzle flash is slot-tinted (bright, not pure white) so two
    // players spawn bullets with visually distinct muzzle flashes.
    if (!reduceMotion && prevState && !prev) {
      // A short cross-stroke at launch leaves the nose visible.
      const muzzleFill = isPlayerBullet && slotColor ? blendHex(slotColor, '#ffffff', 0.7) : '#ffcc66'
      commands.push({
        type: 'rect',
        x: cx - CELL_W,
        y: centerPxY + (isPlayerBullet ? CELL_H - 3 : -6),
        width: CELL_W * 2,
        height: 3,
        fill: muzzleFill,
        alpha: 0.7,
        kind: 'muzzle-flash',
      })
    }
  }

  const currBulletIds = new Set(bullets.map((b) => b.id))
  // 4e. Bullet impact burst — for bullets in prev but not in curr that
  // disappeared on-screen (likely hit an alien/barrier), emit a small 6-rect
  // radial fragment burst at the last known bullet position.
  if (prevState && !reduceMotion) {
    for (const pb of previousBullets) {
      if (currBulletIds.has(pb.id)) continue
      // Off-screen: y was above row 0 or below STANDARD_HEIGHT
      if (pb.y < 1 || pb.y >= STANDARD_HEIGHT - 1) continue
      const bx = pb.x * CELL_W + CELL_W / 2
      const by = pb.y * CELL_H + CELL_H / 2
      const fragCount = 6
      // Palette is slot-tinted for player bullets so you can tell whose shot
      // hit. Before fix, always cyan-white regardless of shooter.
      const impactSlotColor = resolveBulletSlotColor(state, pb)
      if (cel) {
        commands.push({ type: 'cel', kind: 'impact', x: bx, y: by, tint: impactSlotColor ?? '#ff9742' })
        continue
      }
      const palette = impactSlotColor
        ? ['#ffffff', blendHex(impactSlotColor, '#ffffff', 0.4), impactSlotColor]
        : ['#ffdddd', '#ffaaaa', '#ff7777']
      for (let i = 0; i < fragCount; i++) {
        const ang = (i / fragCount) * Math.PI * 2
        const r = CELL_W * (0.8 + (i % 2) * 0.4)
        commands.push({
          type: 'rect',
          x: bx + Math.cos(ang) * r - 1,
          y: by + Math.sin(ang) * r - 1,
          width: 2,
          height: 2,
          fill: palette[i % palette.length],
          alpha: 0.9,
          kind: 'bullet-impact-burst',
        })
      }
    }
  }

  // 5. Render the complete collision footprint of every live segment.
  // Fractures come from the current snapshot, even on a mid-wave rejoin.
  const tickAdvanced = state.tick !== lastProcessedTick
  const segW = SPRITE_SIZE.barrier.width * CELL_W
  const segH = SPRITE_SIZE.barrier.height * CELL_H
  const continuous = !reduceMotion && prevState && state.tick === prevState.tick + 1
  const previousBarriers = continuous && tickAdvanced ? getBarriers(prevState.entities) : undefined
  if (!continuous) barrierShimmers.clear()
  if (tickAdvanced && barrierShimmers.size) {
    for (const [key, hitTick] of barrierShimmers) {
      if (state.tick - hitTick >= 5) barrierShimmers.delete(key)
    }
  }

  if (cel) commands.push({ type: 'cel', kind: 'bunkers', state })
  for (const barrier of getBarriers(state.entities)) {
    const prevBarrier = previousBarriers?.find((b) => b.id === barrier.id)
    for (const seg of barrier.segments) {
      const x = barrier.x * CELL_W + seg.offsetX * segW
      const y = LAYOUT.BARRIER_Y * CELL_H + seg.offsetY * segH
      const key = y * STANDARD_WIDTH * CELL_W + x
      if (barrierShimmers.size && (seg.health === 0 || seg.health === 4)) barrierShimmers.delete(key)
      if (seg.health === 0) continue
      if (!cel) emitBarrierSurface(commands, x, y, segW, segH, seg.health)

      const cx = x + segW / 2
      if (!cel)
        for (const ufo of ufos) {
          if (!ufo.alive) continue
          const ufoCx = (ufo.x + SPRITE_SIZE.ufo.width / 2) * CELL_W
          const falloff = 1 - Math.abs(cx - ufoCx) / (30 * CELL_W)
          if (falloff <= 0.01) continue
          const color = getUFOColor(reduceMotion ? 0 : state.tick)
          commands.push({
            type: 'radial',
            cx,
            cy: y,
            radius: 10 + falloff * 12,
            stops: [
              { offset: 0, color, alpha: 0.3 * falloff },
              { offset: 0.6, color, alpha: 0.12 * falloff },
              { offset: 1, color, alpha: 0 },
            ],
            compositeOp: 'lighter',
            kind: 'barrier-ambient-glow',
          })
        }

      // Shimmer inside the cell that actually lost health. A projectile
      // disappearing in an adjacent opening must leave the cover unchanged.
      if (!continuous || seg.health === 4) continue
      const before = prevBarrier?.segments.find((s) => s.offsetX === seg.offsetX && s.offsetY === seg.offsetY)
      if (cel) continue // The impact spark and the fresh dent tell the story.
      if (before && before.health > seg.health) barrierShimmers.set(key, state.tick)
      const hitTick = barrierShimmers.get(key)
      if (hitTick === undefined) continue
      const t = (state.tick - hitTick) / 5
      const alpha = 0.7 * (1 - t)
      commands.push({
        type: 'radial',
        cx,
        cy: y + segH / 2,
        radius: 6 + t * (segW / 2 - 6),
        stops: [
          { offset: 0, color: '#aaffff', alpha: 0 },
          { offset: 0.6, color: '#88ddff', alpha: alpha * 0.5 },
          { offset: 0.85, color: '#ffffff', alpha },
          { offset: 1, color: '#aaffff', alpha: 0 },
        ],
        compositeOp: 'lighter',
        kind: 'barrier-shimmer',
      })
    }
  }

  // 6. Keep the local hull on top even when ships occupy the same cell.
  commands.push(...raiders)
  const impact = state.finalHit
  if (impact && (state.status === 'playing' || state.status === 'wipe_exit')) {
    // The server owns the position and start tick. The last drawing supplies
    // the hull colour and actual sprite pixels, even across missed updates.
    if (!seenDeadAlienIds.has(impact.id)) {
      seenDeadAlienIds.add(impact.id)
      finalBlast.reset()
      const source = since?.entities.find((a) => a.id === impact.id)
      const { x, y, tick: at } = impact
      const power = 2.8
      const celRadius = 140
      if (source?.kind === 'alien') {
        const art = alienArt(source, previousAlienPose, at)
        finalBlast.spawnAlien(x, y, art.pixels, art.gradientColors, at, power, { celRadius, tint: celHull(source) })
      } else {
        // A player rejoining mid-burst has no prior drawing to break apart.
        finalBlast.spawn(x, y, LAYOUT.ALIEN_WIDTH, LAYOUT.ALIEN_HEIGHT, waveColors(visibleWave)[1], at, {
          power,
          celRadius,
        })
      }
    }
    const hit = finalHitFrame(state, reduceMotion, lerpT)
    if (!reduceMotion || hit) {
      commands.push(...finalBlast.getDrawCalls(reduceMotion ? impact.tick : tick + (lerpT ?? 0), reduceMotion, cel))
    }
    if (hit) emitFinalHit(commands, hit, cel, CELL_W, CELL_H)
  }
  const playerEntries = Object.values(state.players)
  for (const player of playerEntries) {
    if (!player.alive && player.rescueY != null) {
      emitRescue(
        commands,
        player,
        player.rescueY,
        CELL_W,
        CELL_H,
        pilotTile(fleetWave, player.slot),
        inked ? celPilot(player.slot, effectTick) : undefined,
      )
    }
  }
  const survivor = lastStand(state)
  if (survivor) emitLastStand(commands, survivor, effectTick, CELL_W, CELL_H)
  const ships = playerEntries
    .filter((p) => p.alive)
    .sort((a, b) => Number(a.id === playerId) - Number(b.id === playerId) || a.slot - b.slot)
  const engineTick = effectTick
  for (const [index, player] of ships.entries()) {
    // A respawn re-arms the death effect for the next life.
    seenDeadPlayerIds.delete(player.id)

    // 6a. Primary player sprite. CONTRACT: left edge is (player.x - 3) * CELL_W,
    // dimensions exactly 7 * CELL_W × 2 * CELL_H. The hitbox derives from these.
    const spriteLeft = (player.x - 3) * CELL_W
    const spriteTop = LAYOUT.PLAYER_Y * CELL_H
    const spriteW = SPRITE_SIZE.player.width * CELL_W
    const spriteH = SPRITE_SIZE.player.height * CELL_H
    const baseColor = COLORS.player[player.slot]

    // The atlas draws the gradient, so tint both stops as well as the
    // fallback colour. Use just two levels to keep the atlas cache bounded.
    const isInvuln = player.invulnerableUntilTick !== null && state.tick < player.invulnerableUntilTick
    const invulnBright = isInvuln && !reduceMotion && Math.floor(state.tick / 10) % 2 === 0
    const tint = invulnBright ? 0.45 : 0.25
    const gradient = getSchemeOverride(getCurrentScheme()).player[player.slot]
    const bank = inked ? easeBank(player, tick - 1 + t) : 0
    if (inked) {
      const firing =
        !reduceMotion && player.lastShotTick != null && player.lastShotTick <= tick && tick - player.lastShotTick < 3
      commands.push({
        type: 'cel',
        kind: 'thrusters',
        x: spriteLeft + spriteW / 2,
        y: spriteTop + spriteH / 2,
        tint: player.lives === 1 && !isInvuln && !reduceMotion && tick % 20 < 3 ? '#ff3333' : baseColor,
        tick: effectTick,
        firing,
        bank,
      })
    }

    commands.push({
      type: 'sprite',
      bank: bank || undefined,
      // Player.x is CENTER of sprite; left edge is x - 3
      x: spriteLeft,
      y: spriteTop,
      width: spriteW,
      height: spriteH,
      pixels: PIXEL_ART.player,
      celActor: inked ? celPilot(player.slot, effectTick) : undefined,
      halo: inked ? stackHalo(player, ships.slice(index + 1), smallScreen) : undefined,
      crew: inked ? stackCrew(player, ships, index, prevState)?.map((slot) => celPilot(slot, effectTick)) : undefined,
      fleetTile: pilotTile(fleetWave, player.slot),
      fleetFlash: isInvuln ? tint : undefined,
      color: isInvuln ? blendHex(baseColor, '#ffffff', tint) : baseColor,
      gradientColors: isInvuln
        ? { bright: blendHex(gradient.bright, '#ffffff', tint), dark: blendHex(gradient.dark, '#ffffff', tint) }
        : gradient,
    })

    if (inked) {
      if (
        !reduceMotion &&
        isInvuln &&
        prevState &&
        prevState.players[player.id]?.invulnerableUntilTick !== player.invulnerableUntilTick
      ) {
        for (const side of [-1, 1]) {
          commands.push({
            type: 'cel',
            kind: 'impact',
            x: spriteLeft + spriteW / 2 + side * 26,
            y: spriteTop + 3,
            tint: baseColor,
          })
        }
      }
      continue
    }

    // 6b. Cockpit highlight — 2 bright white pixels at the top-center of the ship.
    // Stays strictly within [spriteLeft, spriteLeft + spriteW) × [spriteTop, spriteTop + spriteH).
    commands.push({
      type: 'rect',
      x: player.x * CELL_W - 1,
      y: spriteTop,
      width: 2,
      height: 2,
      fill: '#ffffff',
      kind: 'player-cockpit',
    })

    // 6c. Leading-edge highlight — 1 bright pixel at the very top of the ship
    // (reads as a sensor/antenna tip; sits inside the 7×2 sprite bounds).
    commands.push({
      type: 'rect',
      x: player.x * CELL_W,
      y: spriteTop,
      width: 1,
      height: 1,
      fill: '#ffffff',
      kind: 'player-leading-edge',
    })

    // 6d. Wing tip highlights — 2 slightly-brighter pixels at the outer wings.
    // Bottom row of the sprite is fully filled across width, so wing tips sit at
    // x = spriteLeft (far left) and x = spriteLeft + spriteW - 2 (far right).
    // Before bug #8 fix, the highlight was hard-coded '#aaffff' for every slot.
    // Now derived from slot: 50% slot + 50% white so it reads as "this player's
    // wing tip glowing". Invuln bright phase still spikes near-white.
    const wingY = spriteTop + spriteH - 2
    const wingHighlight = invulnBright ? blendHex(baseColor, '#ffffff', 0.85) : blendHex(baseColor, '#ffffff', 0.5)
    commands.push({
      type: 'rect',
      x: spriteLeft,
      y: wingY,
      width: 2,
      height: 2,
      fill: wingHighlight,
      kind: 'player-wing',
    })
    commands.push({
      type: 'rect',
      x: spriteLeft + spriteW - 2,
      y: wingY,
      width: 2,
      height: 2,
      fill: wingHighlight,
      kind: 'player-wing',
    })

    // 6e. Engine exhaust — 4 small shimmering rects below the sprite.
    // These live BELOW the hitbox so they don't conflict with the sprite bounds.
    const shimmer = Math.sin(engineTick * 0.3) * 0.1
    const exhaustColors = ['#ff8800', '#ff6600', '#ff4400', '#881100']
    for (let i = 0; i < 4; i++) {
      commands.push({
        type: 'rect',
        x: player.x * CELL_W - 4 + ((i * 7 + engineTick) % 5) * 2,
        y: (LAYOUT.PLAYER_Y + SPRITE_SIZE.player.height) * CELL_H + i * 3,
        width: 3,
        height: 3,
        fill: exhaustColors[i],
        alpha: Math.max(0, Math.min(1, 1 - i * 0.2 + shimmer)),
        kind: 'player-exhaust',
      })
    }

    // 6f. Triple-thruster plumes — richer 3-plume exhaust pattern below sprite.
    // Each plume shimmers with its own phase so they don't pulse in unison.
    const plumeBaseY = (LAYOUT.PLAYER_Y + SPRITE_SIZE.player.height) * CELL_H
    const centerPxX = player.x * CELL_W
    const centerPhase = Math.sin(engineTick * 0.35) * 0.15 + 0.85
    const leftPhase = Math.sin(engineTick * 0.25 + 1.1) * 0.18 + 0.7
    const rightPhase = Math.sin(engineTick * 0.3 + 2.3) * 0.18 + 0.7
    const centerCells = 4
    const centerFills = ['#ffee88', '#ffcc44', '#ff8800', '#ff4400']
    for (let i = 0; i < centerCells; i++) {
      commands.push({
        type: 'rect',
        x: centerPxX - 1,
        y: plumeBaseY + i * 3,
        width: 3,
        height: 3,
        fill: centerFills[i],
        alpha: Math.max(0, Math.min(1, centerPhase - i * 0.15)),
        kind: 'player-plume-center',
      })
    }
    // Side plume fills derived from slot colour (bug #9). Previously the
    // plumes were always cyan/blue (#aaffff / #4488cc) regardless of slot.
    // Inner plume: 55% slot + 45% white (reads bright); outer: 70% slot
    // darkened toward its 40% brightness (reads cooler / deeper).
    const sidePlumeInner = blendHex(baseColor, '#ffffff', 0.45)
    const sidePlumeOuter = scaleHexBrightness(baseColor, 0.55)
    const sidePlumeCells = 2
    for (let i = 0; i < sidePlumeCells; i++) {
      commands.push({
        type: 'rect',
        x: centerPxX - CELL_W + 2,
        y: plumeBaseY + i * 3,
        width: 4,
        height: 2,
        fill: i === 0 ? sidePlumeInner : sidePlumeOuter,
        alpha: Math.max(0, Math.min(1, leftPhase - i * 0.2)),
        kind: 'player-plume-left',
      })
    }
    for (let i = 0; i < sidePlumeCells; i++) {
      commands.push({
        type: 'rect',
        x: centerPxX + CELL_W - 6,
        y: plumeBaseY + i * 3,
        width: 4,
        height: 2,
        fill: i === 0 ? sidePlumeInner : sidePlumeOuter,
        alpha: Math.max(0, Math.min(1, rightPhase - i * 0.2)),
        kind: 'player-plume-right',
      })
    }

    // 6g. Weapon charge glow — bright white-cyan at ship tip, fades over 5 ticks.
    if (player.lastShotTick !== null && player.lastShotTick !== undefined) {
      const sinceShot = state.tick - player.lastShotTick
      if (sinceShot >= 0 && sinceShot <= 5) {
        const fade = 1 - sinceShot / 5
        commands.push({
          type: 'rect',
          x: centerPxX - 1,
          y: spriteTop,
          width: 3,
          height: 3,
          fill: '#ffffff',
          alpha: 0.9 * fade,
          kind: 'player-weapon-glow',
        })
      }
    }

    // 6h. Two slot-coloured glints on the first step below the nose.
    const rimFill = blendHex(baseColor, '#ffffff', 0.5)
    for (const offset of rimOffsets) {
      commands.push({
        type: 'rect',
        x: spriteLeft + offset,
        y: spriteTop + hullPixelH,
        width: glintWidth,
        height: 1,
        fill: rimFill,
        alpha: 0.5,
        kind: 'player-rim',
      })
    }

    // 6i. Engine trail — subtle fading vertical streak below the sprite.
    // Previously '#66ffff' (cyan) for all slots (bug #9). Now slot-tinted
    // toward bright (35% slot + 65% white gives a luminous streak that
    // still carries hue).
    const trailFillPlayer = blendHex(baseColor, '#ffffff', 0.35)
    for (let i = 0; i < 3; i++) {
      commands.push({
        type: 'rect',
        x: centerPxX,
        y: plumeBaseY + (i + 1) * (CELL_H / 2),
        width: 1,
        height: CELL_H / 2,
        fill: trailFillPlayer,
        alpha: Math.max(0, 0.4 - i * 0.12),
        kind: 'player-trail',
      })
    }

    // 6j. Landing lights — two tiny blinking lights on outer wing tips,
    // alternating cyan/dim on a 30-tick cadence.
    const lightOn = Math.floor(engineTick / 30) % 2 === 0
    const lightFill = lightOn ? '#66ffff' : '#224444'
    commands.push({
      type: 'rect',
      x: spriteLeft + 1,
      y: spriteTop + spriteH - 3,
      width: 1,
      height: 1,
      fill: lightFill,
      alpha: 0.9,
      kind: 'player-landing-light',
    })
    commands.push({
      type: 'rect',
      x: spriteLeft + spriteW - 2,
      y: spriteTop + spriteH - 3,
      width: 1,
      height: 1,
      fill: lightFill,
      alpha: 0.9,
      kind: 'player-landing-light',
    })

    // 6l. Afterburner flame — a tapered diamond plume below the sprite.
    // Core gets slot-tinted bright fills (bug #9); edges keep warm reds.
    // Width oscillates with sin(tick) for flicker. Widest at top, narrowing
    // to single cell at ~row 8.
    {
      const flicker = 0.5 + 0.5 * Math.sin(engineTick * 0.5)
      const flameRows = 8
      const flameBaseY = (LAYOUT.PLAYER_Y + SPRITE_SIZE.player.height) * CELL_H
      // Core palette: 3 decreasing-brightness slot tints. The brightest blends
      // strongly toward white so the flame tip reads hot; the mid/tail carry
      // progressively more slot identity. Edges stay warm (ember reds/oranges).
      const coreFills = [
        blendHex(baseColor, '#ffffff', 0.7),
        blendHex(baseColor, '#ffffff', 0.45),
        blendHex(baseColor, '#ffffff', 0.25),
      ]
      const edgeFills = ['#ff8800', '#ff5522', '#cc2200']
      for (let row = 0; row < flameRows; row++) {
        const halfWidth = Math.max(0, Math.round((flameRows - 1 - row) / 2 + flicker * 0.8))
        const rowY = flameBaseY + row * 2
        commands.push({
          type: 'rect',
          x: centerPxX + Math.floor(CELL_W / 2) - 1,
          y: rowY,
          width: 2,
          height: 2,
          fill: coreFills[row % coreFills.length],
          alpha: Math.max(0.2, 1 - row / flameRows),
          kind: 'player-afterburner-core',
        })
        for (let off = 1; off <= halfWidth; off++) {
          const edgeAlpha = Math.max(0.15, (1 - row / flameRows) * (1 - off / (halfWidth + 1)))
          commands.push({
            type: 'rect',
            x: centerPxX + Math.floor(CELL_W / 2) - 1 - off * 2,
            y: rowY,
            width: 2,
            height: 2,
            fill: edgeFills[(row + off) % edgeFills.length],
            alpha: edgeAlpha,
            kind: 'player-afterburner-edge',
          })
          commands.push({
            type: 'rect',
            x: centerPxX + Math.floor(CELL_W / 2) - 1 + off * 2,
            y: rowY,
            width: 2,
            height: 2,
            fill: edgeFills[(row + off) % edgeFills.length],
            alpha: edgeAlpha,
            kind: 'player-afterburner-edge',
          })
        }
      }
    }

    // 6m. Keep the whole reflection on one step as it sweeps across the hull.
    if (!reduceMotion) {
      const phase = (state.tick % 120) / 120
      const offset = Math.floor(phase * (spriteW - glintWidth))
      const column = Math.floor(offset / hullPixelW)
      commands.push({
        type: 'rect',
        x: spriteLeft + Math.min(offset, (column + 1) * hullPixelW - glintWidth),
        y: spriteTop + hullTop[column],
        width: glintWidth,
        height: 1,
        fill: '#ffffff',
        alpha: 0.9,
        kind: 'player-reflection',
      })
    }

    // 6n. Tint the hull alone for three ticks out of twenty on the last life.
    if (!reduceMotion && !isInvuln && player.lives === 1 && state.tick % 20 < 3) {
      commands.push({
        type: 'sprite',
        x: spriteLeft,
        y: spriteTop,
        width: spriteW,
        height: spriteH,
        pixels: PIXEL_ART.player,
        fleetTile: pilotTile(fleetWave, player.slot),
        color: '#ff2222',
        alpha: 0.3,
        kind: 'player-warning-pulse',
      })
    }

    // 6o. Brief burst when the respawn shield activates.
    if (!reduceMotion && isInvuln && prevState) {
      const prevPlayer = prevState.players[player.id]
      if (prevPlayer?.invulnerableUntilTick !== player.invulnerableUntilTick) {
        // Bug #5: ring fill was hard-coded '#66aaff' (blue), so every slot's
        // impact-shield burst looked identical in coop. Derive from slot
        // colour blended toward white (50/50) — brighter than the base slot
        // so it reads as a "shield deflecting", not a ship core.
        const shieldFill = blendHex(baseColor, '#ffffff', 0.5)
        const ringCount = 12
        const cxI = centerPxX + CELL_W / 2
        const cyI = spriteTop + spriteH / 2
        for (let i = 0; i < ringCount; i++) {
          const ang = (i / ringCount) * Math.PI * 2
          const ring = i < 6 ? 0 : 1
          const rad = spriteW / 2 + 4 + ring * CELL_W
          commands.push({
            type: 'rect',
            x: cxI + Math.cos(ang) * rad - 2,
            y: cyI + Math.sin(ang) * rad - 2,
            width: 4,
            height: 4,
            fill: shieldFill,
            alpha: 0.75,
            kind: 'player-impact-shield',
          })
        }
      }
    }
  }

  // 7-8. Stateful effects: dissolve + confetti. `tickAdvanced` was hoisted
  // above to be usable by barrier shimmer logic — reference it here.

  // Damage flash — fires only on LOCAL player hit (lives decrease). A
  // previous version gated on global `state.lives`, but in coop the whole
  // team shares a life pool: a teammate dying would flash red for everyone
  // (bug #3). Now we gate on the local player's per-player `.lives` counter.
  //
  // When playerId is null (spectator / pre-join), fall back to the global
  // behaviour so single-player tests that don't pass a playerId still work.
  //
  // Flash peak alpha lowered 0.35 → 0.20 and shake intensity 4 → 2 after
  // user feedback that damage feedback felt jarring in coop. The flash
  // still fades linearly, and the shake is now deterministic (see
  // executor below).
  if (since && tickAdvanced && detectLocalDamage(since, state, playerId)) {
    // For spectators retain the global fallback, but don't mistake a rescue
    // for damage. A simultaneous real hit still gets feedback.
    const hit =
      playerId !== null
        ? !inRescue(state.players[playerId])
        : !playerEntries.some(inRescue) ||
          playerEntries.some((p) => !inRescue(p) && p.lives < since.players[p.id]?.lives)
    if (hit) {
      triggerShake(FEEL.shake, FEEL.shakeTicks)
      triggerFlash('rgba(255, 0, 0, 0.20)', 3)
    }
  }

  // Typography-transition triggers: score bump (3 ticks) + wave burst (6 ticks).
  // Computed independently of tickAdvanced so single-frame test harnesses that
  // reset effects between calls still see the new transition. The decay is
  // driven by tickAdvanced below so the same tick isn't charged twice.
  // Score bump is debounced — see SCORE_BUMP_COOLDOWN_TICKS.
  if (since) {
    if (state.score > since.score && state.tick - lastScoreBumpTick >= SCORE_BUMP_COOLDOWN_TICKS) {
      scoreBumpTicks = 3
      lastScoreBumpTick = state.tick
    }
    if (state.wave > since.wave) waveBurstTicks = 6
  }

  // Decay shake/flash counters on tick advance
  if (tickAdvanced) {
    if (shakeTicks > 0) shakeTicks -= 1
    if (flashTicks > 0) flashTicks -= 1
    if (scoreBumpTicks > 0) scoreBumpTicks -= 1
    if (waveBurstTicks > 0) waveBurstTicks -= 1
    if (fightFlashTicks > 0) fightFlashTicks -= 1
  }

  // Status-transition flash triggers (cross-tick). Prefer module-level
  // prevGameStatus (true cross-call tracker) but fall back to prevState.status
  // when provided — tests and single-shot render loops commonly pass a prev
  // state for the very first call.
  const effectivePrevStatus = prevGameStatus ?? prevState?.status ?? null
  if (effectivePrevStatus !== null && effectivePrevStatus !== state.status) {
    if (effectivePrevStatus === 'wipe_reveal' && state.status === 'playing') {
      fightFlashTicks = FLASH_DURATION_TICKS
    }
  }

  // Match the last visible alien, even when the formation steps on the kill tick.
  if (since && tickAdvanced) {
    const currentAliveAlienIds = new Set(aliens.filter((a) => a.alive).map((a) => a.id))
    for (const prevAlien of getAliens(since.entities)) {
      if (prevAlien.alive && !currentAliveAlienIds.has(prevAlien.id) && !seenDeadAlienIds.has(prevAlien.id)) {
        seenDeadAlienIds.add(prevAlien.id)
        const y = formationY(prevAlien, since)
        if (cel) {
          const radius = prevAlien.role === 'core' ? 88 : prevAlien.role === 'wing' ? 59 : 37
          explosionSystem.spawn(
            prevAlien.x,
            y,
            SPRITE_SIZE.alien.width,
            SPRITE_SIZE.alien.height,
            celHull(prevAlien),
            tick,
            { celRadius: radius },
          )
        } else {
          const art = alienArt(prevAlien, previousAlienPose, since.tick)
          const power = prevAlien.role === 'core' ? 2 : prevAlien.role === 'wing' ? 1.4 : 1
          explosionSystem.spawnAlien(prevAlien.x, y, art.pixels, art.gradientColors, state.tick, power)
        }
      }
    }
    const currentAliveUfoIds = new Set(ufos.filter((u) => u.alive).map((u) => u.id))
    // A passing saucer disappears in the wipe without being shot.
    for (const prevUfo of impact ? [] : getUFOs(since.entities)) {
      if (prevUfo.alive && !currentAliveUfoIds.has(prevUfo.id) && !seenDeadUfoIds.has(prevUfo.id)) {
        seenDeadUfoIds.add(prevUfo.id)
        explosionSystem.spawn(
          prevUfo.x,
          prevUfo.y,
          SPRITE_SIZE.ufo.width,
          SPRITE_SIZE.ufo.height,
          getUFOColor(state.tick),
          state.tick,
          { power: 1.2 },
        )
      }
    }

    // Player death detection (bug #2): players.alive=true → false transition
    // fires a slot-coloured explosion at the player's last-known ship position.
    // Player.x is the CENTER of the sprite; explosion origin uses the LEFT edge
    // to match how alien/UFO explosions are positioned (top-left).
    for (const prevPlayerId of Object.keys(since.players)) {
      const prevPlayer = since.players[prevPlayerId]
      const currPlayer = state.players[prevPlayerId]
      if (inRescue(currPlayer)) continue
      if (prevPlayer.alive && currPlayer != null && !currPlayer.alive && !seenDeadPlayerIds.has(prevPlayerId)) {
        seenDeadPlayerIds.add(prevPlayerId)
        explosionSystem.spawn(
          prevPlayer.x - 3, // center → left edge (sprite is 7 wide, half=3)
          LAYOUT.PLAYER_Y,
          SPRITE_SIZE.player.width,
          SPRITE_SIZE.player.height,
          COLORS.player[prevPlayer.slot],
          state.tick,
          { power: 1.5 },
        )
      }
    }
  }

  // Multi-stage explosions — prune old and emit all active stage commands.
  explosionSystem.prune(state.tick)
  for (const cmd of explosionSystem.getDrawCalls(state.tick, reduceMotion, cel)) {
    commands.push(cmd)
  }

  // Confetti: trigger once when entering victory state
  const isVictory = state.status === 'game_over' && state.result === 'victory'
  if (isVictory && !confettiStarted) {
    confettiStarted = true
    confettiSystem.start()
  }
  if (!isVictory && confettiStarted) {
    confettiStarted = false
    confettiSystem.stop()
  }
  if (tickAdvanced) confettiSystem.update()
  for (const p of confettiSystem.getVisibleParticles()) {
    commands.push({
      type: 'rect',
      x: p.x * CELL_W,
      y: p.y * CELL_H,
      width: CELL_W,
      height: CELL_H,
      fill: p.color,
      isConfetti: true,
      kind: 'confetti',
    })
  }

  // Use the same stepped silhouette for the dark outline and the red dart.
  // Finish all fins before any core so adjacent shots stay visible over debris.
  if (enemyHeads.length) {
    const pad = smallScreen ? 3 : 2
    const bands = [
      { top: 0, height: CELL_H, width: CELL_W, fill: COLORS.bullet.alien },
      { top: 0, height: 6, width: smallScreen ? 20 : 18, fill: '#ff4a30', kind: 'bullet-enemy-fin' },
      { top: 6, height: 5, width: 14, fill: '#ff4a30', kind: 'bullet-enemy-fin' },
      { top: CELL_H, height: 4, width: 4, fill: '#ff4a30', kind: 'bullet-enemy-fin' },
    ]
    for (const border of [pad, 0]) {
      for (const { x, y } of enemyHeads) {
        for (const band of bands) {
          commands.push({
            type: 'rect',
            x: x + (CELL_W - band.width) / 2 - border,
            y: y + band.top - border,
            width: band.width + 2 * border,
            height: band.height + 2 * border,
            fill: border ? '#170616' : band.fill,
            kind: border ? 'bullet-enemy-outline' : band.kind,
          })
        }
      }
    }
    for (const { x, y } of enemyHeads) {
      commands.push({
        type: 'rect',
        x: x + CELL_W / 2 - pad,
        y: y + 3,
        width: pad * 2,
        height: CELL_H - 6,
        fill: '#fff9bc',
        kind: 'bullet-enemy-core',
      })
    }
  }

  commands.push(...hostileBolts)
  const fightAlpha = state.status === 'playing' ? fightFlashTicks / FLASH_DURATION_TICKS : 0
  emitShipIndicators(commands, state, ships, playerId, smallScreen, CELL_W, CELL_H, reduceMotion, fightAlpha, inked)
  lastProcessedTick = state.tick

  // 9. HUD — score, wave, lives
  // Draw commands use a 960px logical width even on high-density displays.
  // CSS sizing is applied outside the canvas and doesn't affect
  // drawing coordinates. Font sizes can grow at smaller scales to stay readable.
  const effectiveScale = scale ?? 1
  // The saucer flies at row 1. During a pass keep the HUD above its
  // windows (y=24), without moving the ship away from its hitbox.
  const overhead = ufos.some((u) => u.alive && u.y < LAYOUT.ALIEN_START_Y)
  const salute = clearCountdown(state)
  if (cel) {
    if (!smallScreen || impact) commands.push(celHudCommand(state, playerId, smallScreen))
    if (announcingWave && state.wipeWaveNumber != null) {
      commands.push(celAnnounceCommand(state, state.wipeWaveNumber, lerpT ?? 0.5, smallScreen))
    }
    if (state.status === 'wipe_exit') {
      const remaining = state.wipeTicksRemaining
      if (salute !== null) {
        commands.push({ type: 'cel', kind: 'clear', wave: state.wave, remaining: salute, reduced: reduceMotion })
      }
      if (!reduceMotion && remaining != null && remaining < 8) {
        commands.push({ type: 'cel', kind: 'wipe', wave: state.wave, progress: 1 - remaining / 8 })
      }
    }
    prevGameStatus = state.status
    return commands
  }
  const hudFontSize = overhead ? 28 : Math.min(36, Math.max(28, Math.round(28 / effectiveScale)))
  const heartFontSize = hudFontSize
  const hudFont = canvasFont(hudFontSize, FONT_HUD)
  const heartFont = canvasFontBold(heartFontSize, FONT_HUD)
  const canvasW = STANDARD_WIDTH * CELL_W // 960
  const hudY = overhead ? 22 : hudFontSize
  // Keep badges in the same row as the wave counter. The first formation
  // starts immediately below the HUD, even at phone scale.
  const waveX = playerEntries.length > 1 ? 288 : canvasW / 2 - 50

  // Muzzle trails can reach the score row after the alien formation
  // descends. Keep the top three cells readable without covering the formation.
  commands.push({
    type: 'rect',
    x: 0,
    y: 0,
    width: canvasW,
    height: overhead ? 1.5 * CELL_H : 3 * CELL_H,
    fill: '#01020b',
    alpha: 0.87,
    kind: 'hud-backdrop',
  })

  // Score text: briefly bigger & with stronger glow while scoreBumpTicks > 0.
  const scoreIsBumping = scoreBumpTicks > 0
  const scoreFontSize = scoreIsBumping && !overhead ? Math.round(hudFontSize * 1.4) : hudFontSize
  const scoreFont = scoreIsBumping ? canvasFontBold(scoreFontSize, FONT_HUD) : hudFont
  const scoreGlow = scoreIsBumping ? 18 : 8
  commands.push({
    type: 'text',
    x: 12,
    y: hudY,
    text: `SCORE: ${state.score}`,
    maxWidth: waveX - 32,
    color: COLORS.ui.score,
    font: scoreFont,
    shadowBlur: scoreGlow,
    kind: scoreIsBumping ? 'score-bump' : 'hud-score',
  })

  // Wave counter (center top). When waveBurstTicks > 0, add an extra big-glow
  // decoration text behind the primary to create a flare effect.
  const waveIsBursting = waveBurstTicks > 0
  if (waveIsBursting) {
    // Use the same type size so the flare never doubles the wave digits.
    commands.push({
      type: 'text',
      x: waveX,
      maxWidth: 150,
      y: hudY,
      text: `WAVE ${visibleWave}`,
      color: COLORS.ui.wave,
      font: hudFont,
      shadowBlur: 32,
      kind: 'wave-burst',
    })
  }
  commands.push({
    type: 'text',
    x: waveX,
    maxWidth: 150,
    y: hudY,
    text: `WAVE ${visibleWave}`,
    color: COLORS.ui.wave,
    font: hudFont,
    shadowBlur: waveIsBursting ? 18 : 8,
    kind: 'hud-wave',
  })

  // Lives as hearts — use player's lives if playerId known, else state.lives
  const livesSource = playerId && state.players[playerId] ? state.players[playerId].lives : state.lives
  const maxLives = Math.max(state.maxLives, 1)
  const clampedLives = Math.max(0, Math.min(livesSource, maxLives))
  const filled = '\u2665'.repeat(clampedLives)
  const empty = '\u2661'.repeat(maxLives - clampedLives)
  const heartText = filled + empty
  // Emit as a right-aligned text-row so the executor measures the true pixel
  // widths with ctx.measureText — the old hand-rolled `length * size * ratio`
  // approximations drifted visibly because VT323 isn't exactly 0.6-em and
  // Unicode hearts aren't 0.8-em. Baseline 'top' means both segments sit on
  // the same y (no +2 nudge needed between label and hearts).
  commands.push({
    type: 'text-row',
    x: canvasW - 12,
    y: overhead ? 0 : 6,
    align: 'right',
    baseline: 'top',
    segments: [
      { text: 'LIVES ', color: COLORS.ui.label, font: hudFont, shadowBlur: 8 },
      { text: heartText, color: COLORS.ui.lives, font: heartFont, shadowBlur: 8 },
    ],
    kind: 'hud-lives-row',
  })

  // 9b. HUD player legend (multi-player only) — slot badges [1][2][3][4]
  // rendered alongside the wave number. Bright when
  // alive, dim when dead/offline. Solo: no legend.
  //
  // Bug #4: when a local player identity is known AND that player is in the
  // legend, emit a small underline rect below THAT badge (slot-coloured) so
  // coop players can match their on-screen avatar to their HUD badge.
  // Non-local badges are unchanged — the marker is an additive decoration.
  if (playerEntries.length >= 2) {
    const badgeFontSize = smallScreen && !overhead ? 32 : Math.round(hudFontSize * 0.8)
    const badgeFont = canvasFontBold(badgeFontSize, FONT_HUD)
    // Sort by slot so badges render left→right in slot order
    const sorted = [...playerEntries].sort((a, b) => a.slot - b.slot)
    const spacing = Math.min(46, Math.round(badgeFontSize * 1.8))
    const totalW = spacing * sorted.length
    const startX = 544 - totalW / 2
    const legendY = hudY
    for (let i = 0; i < sorted.length; i++) {
      const p = sorted[i]
      const isAlive = p.alive && p.lives > 0
      const baseColor = COLORS.player[p.slot]
      // Dim dead players by scaling brightness down; use rgba-style fade here
      // by emitting the bright hex but leaning on shadowBlur for liveness.
      commands.push({
        type: 'text',
        x: startX + i * spacing,
        y: legendY,
        text: `[${p.slot}]`,
        maxWidth: spacing - 4,
        color: isAlive ? baseColor : scaleHexBrightness(baseColor, 0.35),
        font: badgeFont,
        shadowBlur: isAlive ? 5 : 0,
        kind: `hud-player-legend-${p.slot}`,
      })

      // Local-player marker: small underline rect below THIS badge in slot
      // colour. Emitted only when `p` is the local player.
      if (playerId !== null && p.id === playerId) {
        // Underline just below the badge baseline. Width ≈ 60% of badge spacing
        // so it reads as a line, not a full bar.
        const markerW = Math.round(spacing * 0.6)
        const markerX = startX + i * spacing + Math.round((spacing - markerW) / 2) - 6
        const markerY = overhead ? 21 : legendY + 4
        commands.push({
          type: 'rect',
          x: markerX,
          y: markerY,
          width: markerW,
          height: smallScreen ? 4 : 3,
          fill: baseColor,
          alpha: 0.9,
          kind: 'hud-player-legend-local-marker',
        })
      }
    }
  }

  // 9c. Wave announcement overlay during wipe_reveal (drawn after entities so
  // it sits ON TOP of sliding-in aliens). wipe_hold was handled early and
  // returned before reaching here.
  if (announcingWave && state.status === 'wipe_reveal' && state.wipeWaveNumber != null) {
    emitWaveAnnouncement(commands, state.wipeWaveNumber, state.tick, scale)
  }

  // 9d. Wave clear celebration
  if (salute !== null) {
    const clear = waveClearFrame(state.wave, salute, reduceMotion)
    const height = STANDARD_HEIGHT * CELL_H
    for (const spark of clear.sparks) {
      // Stepped tails echo the sprite art without a filter per particle.
      for (let i = 3; i >= 0; i--) {
        const size = 7 - i
        commands.push({
          type: 'rect',
          x: Math.round((spark.x - i * spark.dx * 0.11) * canvasW) - 3,
          y: Math.round((spark.y - i * spark.dy * 0.11) * height) - 3,
          width: size,
          height: size,
          fill: i === 0 ? '#fffce0' : spark.color,
          alpha: spark.alpha * (1 - i * 0.2),
          kind: 'wave-spark',
        })
      }
    }
    const flashFontSize = Math.min(64, Math.max(36, Math.round(44 / (scale ?? 1))))
    if (clear.alpha > 0)
      commands.push({
        type: 'text',
        x: canvasW / 2,
        centered: true,
        y: height / 2,
        text: clearTitle(state.wave),
        maxWidth: canvasW * 0.88,
        color: rgbaFromHex(clear.color, clear.alpha),
        font: canvasFontBold(flashFontSize, FONT_DISPLAY),
        shadowBlur: Math.round(16 * clear.alpha),
        kind: 'wave-flash-cleared',
      })
  }

  // Record status for next-call transition detection.
  prevGameStatus = state.status

  return commands
}

// ─── Execute Draw Commands ────────────────────────────────────────────────────

/**
 * Paint draw commands onto a canvas 2D context.
 * This is the only side-effectful function in this module.
 *
 * Classic's scan lines go onto `screen` when there is one: `show` copies the
 * finished picture there first.
 */
export function executeDrawCommands(
  ctx: CanvasRenderingContext2D,
  commands: DrawCommand[],
  tick?: number,
  displayScale = 1,
  screen?: { ctx: CanvasRenderingContext2D; row: number; show: () => void },
): void {
  // Screen shake: translate by a DETERMINISTIC offset driven off the server
  // tick (not Math.random, which re-rolls every rAF frame and caused visible
  // flicker). See shakeJitter for rationale.
  const shakeActive = shakeTicks > 0 && shakeIntensity > 0
  if (shakeActive) {
    try {
      ctx.save()
    } catch {
      /* ignore */
    }
    const { dx, dy } = shakeJitter(tick ?? 0)
    try {
      ctx.translate(dx, dy)
    } catch {
      /* ignore */
    }
  }

  let canvasW = 0
  let canvasH = 0
  let crt = true

  for (const cmd of commands) {
    switch (cmd.type) {
      case 'cel':
        crt = false
        paintCel(ctx, cmd)
        break

      case 'clear':
        ctx.fillStyle = cmd.fill
        ctx.fillRect(0, 0, cmd.width, cmd.height)
        canvasW = cmd.width
        canvasH = cmd.height
        break

      case 'rect':
        if (cmd.alpha !== undefined && cmd.alpha !== 1) {
          try {
            const prevAlpha = ctx.globalAlpha
            ctx.globalAlpha = Math.max(0, Math.min(1, cmd.alpha))
            ctx.fillStyle = cmd.fill
            ctx.fillRect(cmd.x, cmd.y, cmd.width, cmd.height)
            ctx.globalAlpha = prevAlpha
          } catch {
            // ignore in environments without globalAlpha support
          }
        } else {
          ctx.fillStyle = cmd.fill
          ctx.fillRect(cmd.x, cmd.y, cmd.width, cmd.height)
        }
        break

      case 'sprite':
        if (cmd.alpha !== undefined && cmd.alpha !== 1) {
          try {
            const prevAlpha = ctx.globalAlpha
            ctx.globalAlpha = Math.max(0, Math.min(1, cmd.alpha))
            renderSprite(ctx, cmd)
            ctx.globalAlpha = prevAlpha
          } catch {
            renderSprite(ctx, cmd)
          }
        } else {
          renderSprite(ctx, cmd)
        }
        break

      case 'text': {
        ctx.fillStyle = cmd.color
        ctx.font = cmd.font ?? canvasFont(24, FONT_HUD)
        // Optional neon-glow: set shadow before drawing, reset after so
        // subsequent commands aren't affected.
        const hasGlow = cmd.shadowBlur !== undefined && cmd.shadowBlur > 0
        let prevBlur = 0
        let prevShadowColor = 'rgba(0, 0, 0, 0)'
        if (hasGlow) {
          try {
            prevBlur = ctx.shadowBlur
            prevShadowColor = ctx.shadowColor
            ctx.shadowColor = cmd.color
            ctx.shadowBlur = cmd.shadowBlur as number
          } catch {
            // ignore in environments that don't expose shadow properties
          }
        }
        if (cmd.centered) {
          // The pixel font and monospace fallback have very different widths.
          // Centre on the actual glyphs and keep banners inside the board.
          const align = ctx.textAlign
          const baseline = ctx.textBaseline
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.fillText(cmd.text, cmd.x, cmd.y, cmd.maxWidth ?? (STANDARD_WIDTH - 8) * CELL_W)
          ctx.textAlign = align
          ctx.textBaseline = baseline
        } else {
          ctx.fillText(cmd.text, cmd.x, cmd.y, cmd.maxWidth)
        }
        if (hasGlow) {
          try {
            ctx.shadowBlur = prevBlur
            ctx.shadowColor = prevShadowColor
          } catch {
            /* ignore */
          }
        }
        break
      }

      case 'text-row': {
        // Measure each segment with its own font, then lay them out.
        // Save & restore the baseline/alignment/font/shadow state so this
        // case never leaks into surrounding draw commands.
        const prevBaseline = ctx.textBaseline
        const prevAlign = ctx.textAlign
        const prevBlur = ctx.shadowBlur
        const prevShadowColor = ctx.shadowColor
        try {
          ctx.textBaseline = cmd.baseline ?? 'top'
          // We always use textAlign='left' internally and position each
          // segment ourselves, so mixed fonts (VT323 + Unicode hearts)
          // align on a shared baseline regardless of per-glyph widths.
          ctx.textAlign = 'left'

          const widths: number[] = []
          for (const seg of cmd.segments) {
            ctx.font = seg.font ?? canvasFont(24, FONT_HUD)
            widths.push(ctx.measureText(seg.text).width)
          }
          const totalWidth = widths.reduce((a, b) => a + b, 0)
          const startX = cmd.align === 'right' ? cmd.x - totalWidth : cmd.x

          let cursorX = startX
          for (let i = 0; i < cmd.segments.length; i++) {
            const seg = cmd.segments[i]
            ctx.font = seg.font ?? canvasFont(24, FONT_HUD)
            ctx.fillStyle = seg.color
            if (seg.shadowBlur !== undefined && seg.shadowBlur > 0) {
              try {
                ctx.shadowColor = seg.color
                ctx.shadowBlur = seg.shadowBlur
              } catch {
                /* ignore */
              }
            } else {
              try {
                ctx.shadowBlur = 0
                ctx.shadowColor = 'rgba(0, 0, 0, 0)'
              } catch {
                /* ignore */
              }
            }
            ctx.fillText(seg.text, cursorX, cmd.y)
            cursorX += widths[i]
          }
        } finally {
          try {
            ctx.textBaseline = prevBaseline
            ctx.textAlign = prevAlign
            ctx.shadowBlur = prevBlur
            ctx.shadowColor = prevShadowColor
          } catch {
            /* ignore */
          }
        }
        break
      }

      case 'image': {
        // Optional composite operation (nebula clouds use 'lighter' / 'screen').
        // State captured before try + restored in finally — mirrors the circle
        // and radial cases so a throw cannot leak compositeOp.
        const prevAlpha = ctx.globalAlpha
        const prevOp = ctx.globalCompositeOperation
        try {
          ctx.globalAlpha = cmd.alpha
          if (cmd.compositeOp) {
            ctx.globalCompositeOperation = cmd.compositeOp
          }
          ctx.drawImage(cmd.image, cmd.x, cmd.y)
        } catch {
          // jsdom / environments without drawImage: skip silently.
        } finally {
          ctx.globalAlpha = prevAlpha
          ctx.globalCompositeOperation = prevOp
        }
        break
      }

      case 'circle': {
        // Smooth solid-filled disc. Used for soft particle glows.
        //
        // State is captured BEFORE the try and restored in finally. Without this,
        // a throw mid-draw would leak `globalCompositeOperation = 'lighter'` into
        // every subsequent command, saturating the canvas to white.
        const prevAlpha = ctx.globalAlpha
        const prevBlur = ctx.filter
        const prevOp = ctx.globalCompositeOperation
        try {
          if (cmd.alpha !== undefined) ctx.globalAlpha = cmd.alpha
          if (cmd.blur) ctx.filter = `blur(${cmd.blur}px)`
          if (cmd.compositeOp) ctx.globalCompositeOperation = cmd.compositeOp
          ctx.fillStyle = cmd.fill
          ctx.beginPath()
          ctx.arc(cmd.cx, cmd.cy, Math.max(0, cmd.radius), 0, Math.PI * 2)
          ctx.fill()
        } catch {
          // jsdom often lacks arc; skip silently.
        } finally {
          ctx.globalAlpha = prevAlpha
          if (cmd.blur) ctx.filter = prevBlur
          ctx.globalCompositeOperation = prevOp
        }
        break
      }

      case 'radial': {
        // Radial gradient disc — the workhorse for smooth fireballs/glows.
        // Captures state before try + restores in finally so a failed
        // createRadialGradient can never leak additive blending outward.
        const prevBlur = ctx.filter
        const prevOp = ctx.globalCompositeOperation
        try {
          if (cmd.blur) ctx.filter = `blur(${cmd.blur}px)`
          if (cmd.compositeOp) ctx.globalCompositeOperation = cmd.compositeOp
          const grad = ctx.createRadialGradient(cmd.cx, cmd.cy, 0, cmd.cx, cmd.cy, Math.max(0.1, cmd.radius))
          for (const stop of cmd.stops) {
            grad.addColorStop(stop.offset, rgbaFromHex(stop.color, stop.alpha))
          }
          ctx.fillStyle = grad
          ctx.beginPath()
          ctx.arc(cmd.cx, cmd.cy, Math.max(0, cmd.radius), 0, Math.PI * 2)
          ctx.fill()
        } catch {
          // jsdom — skip silently.
        } finally {
          if (cmd.blur) ctx.filter = prevBlur
          ctx.globalCompositeOperation = prevOp
        }
        break
      }
    }
  }

  if (shakeActive) {
    try {
      ctx.restore()
    } catch {
      /* ignore */
    }
  }

  // Damage/hit flash overlay — drawn in un-translated coords.
  if (flashTicks > 0 && flashDuration > 0) {
    const fadeT = flashTicks / flashDuration // 1 → 0 over the duration
    const alpha = Math.max(0, Math.min(1, fadeT))
    try {
      const prevAlpha = ctx.globalAlpha
      ctx.globalAlpha = alpha
      ctx.fillStyle = flashColor
      ctx.fillRect(0, 0, canvasW || 960, canvasH || 576)
      ctx.globalAlpha = prevAlpha
    } catch {
      // ignore
    }
  }

  // CRT scanlines + bloom on top of everything. Pass the current tick so the
  // scanline alpha "breathes" over time.
  if (crt) applyBloom(ctx, displayScale)
  screen?.show()
  const { ctx: out, row } = screen ?? { ctx, row: 1 }
  const [width, height] = screen ? [out.canvas.width, out.canvas.height] : [canvasW || 960, canvasH || 576]
  if (crt) drawScanlines(out, width, height, reduceMotion ? undefined : tick, displayScale, row)
}

function alienArt(alien: AlienEntity, pose: 'a' | 'b', tick: number, fleetWave = 0) {
  const scheme = getCurrentScheme()
  const special = alien.role && scheme === 'default' ? ROLE_COLORS[alien.role] : undefined
  const gradient = special ?? getSchemeOverride(scheme).aliens[alien.type]
  const hit = armourGlint(alien, tick, reduceMotion)
  return {
    pixels: chapterBitmap(alien, pose) ?? PIXEL_ART[alien.type][pose],
    fleetTile: alienTile(fleetWave, alien, pose),
    fleetFlash: hit ? 0.85 : undefined,
    color: special?.bright ?? COLORS.alien[alien.type],
    gradientColors: hit ? { bright: '#ffffff', dark: '#fff6c4' } : cycleGradient(gradient, tick, alien.row ?? 0),
  }
}

/**
 * Apply sine-wave brightness modulation to a gradient.
 * Row offset de-synchronizes aliens on different rows so they don't all pulse
 * in unison — matches the TUI's color cycling aesthetic.
 */
function cycleGradient(
  base: { bright: string; dark: string },
  tick: number,
  row: number,
): { bright: string; dark: string } {
  // Modulation amount: ±15% brightness. Period 80 ticks keeps tick 0 at the
  // unmodulated base (so the gradient-identity test still passes) while
  // producing a distinct value at tick 30 (so the cycling test passes).
  const phase = (tick / 80) * Math.PI * 2 + row * 0.6
  const factor = 1 + Math.sin(phase) * 0.15
  return {
    bright: scaleHexBrightness(base.bright, factor),
    dark: base.dark,
  }
}

/**
 * Ships can share a cell, and hulls never leave their hitbox to make room.
 * Each one behind wears a thin band of its own colour instead. Where ships
 * coincide the band moves out a step for every ship drawn over it, so a pile
 * shows as rings around the ship in front.
 */
function stackHalo(player: Player, over: Player[], small: boolean) {
  let contact = 0
  let depth = 0
  for (const other of over) {
    const apart = Math.abs(player.x - other.x)
    // Both terms grow from nothing, so a passing ship never makes a band pop.
    contact = Math.max(contact, Math.min(1, (LAYOUT.PLAYER_WIDTH - apart) / 2))
    depth += Math.max(0, 1 - apart / 2.5)
  }
  const width = Math.max(contact, depth) * (small ? 3.8 : 2.9)
  return width > 0 ? { color: CEL_CHIPS[player.slot][0], width } : undefined
}

/**
 * Pilots parked in one cell share the top hull in their number plates' order.
 * Colour still reads on a phone, where rings alone are too fine. A ship that
 * only flies through never lingers for two ticks, so nothing flashes.
 */
function stackCrew(
  player: Player,
  ships: Player[],
  index: number,
  prevState?: GameState | null,
): PlayerSlot[] | undefined {
  const parked = (other: Player) => {
    const before = prevState?.players
    return other.x === player.x && (!before || before[other.id]?.x === before[player.id]?.x)
  }
  if (ships.slice(index + 1).some(parked)) return
  const crew = ships.filter(parked).map((p) => p.slot)
  return crew.length > 1 ? crew.sort() : undefined
}

/** The wave title sweeps in as its hold begins and is gone before the first playing tick. */
function celAnnounceCommand(state: GameState, wave: number, lerpT: number, small: boolean): DrawCommand {
  const left = Math.max(0, (state.wipeTicksRemaining ?? 0) + 1 - lerpT)
  const holding = state.status === 'wipe_hold'
  const here = Math.min(1, holding ? (WIPE_TIMING.HOLD_TICKS + 1 - left) / 8 : (left - 1) / 8)
  const away = Math.min(1, Math.max(0, 1 - here))
  return {
    type: 'cel',
    kind: 'announce',
    wave,
    tick: reduceMotion ? 0 : state.tick,
    small,
    away: holding ? -away : away,
    reduced: reduceMotion,
  }
}

/**
 * Keep the wave number at the board centre, with the encounter name above
 * and the short briefing below. Only the surrounding rails change size.
 */
function emitWaveAnnouncement(commands: DrawCommand[], waveNumber: number, tick: number, scale?: number): void {
  const effectiveScale = scale ?? 1
  const fontSize = Math.min(72, Math.max(32, Math.round(48 / effectiveScale)))
  const title = waveTitle(waveNumber)
  const brief = waveBrief(waveNumber)
  const titleSize = Math.round(fontSize * 0.55)
  const briefSize = Math.max(26, Math.round(fontSize * 0.62))
  const contentWidth = Math.min(
    (STANDARD_WIDTH - 12) * CELL_W,
    Math.max(
      480,
      title.length * titleSize,
      brief.length * briefSize * 0.61,
      (5 + String(waveNumber).length) * fontSize,
    ),
  )
  const lineOffset = Math.ceil((fontSize + briefSize) / 2) + 18

  // Pulse period ~30 ticks (1s at 30Hz). Alpha ramps 0.55→1.0.
  const [base, highlight] = waveColors(waveNumber)
  const pulse = reduceMotion ? 0.5 : 0.5 + 0.5 * Math.cos((tick * Math.PI) / 15)
  const alpha = 0.55 + 0.45 * pulse

  // Border grows slightly with tick, ~±8px breathing.
  const baseHalfW = contentWidth / 2 + 24
  const baseHalfH = lineOffset + briefSize / 2 + 18
  const grow = 4 + 4 * pulse
  const halfW = baseHalfW + grow
  const halfH = baseHalfH + grow

  const cx = (STANDARD_WIDTH * CELL_W) / 2
  const cy = (STANDARD_HEIGHT * CELL_H) / 2

  // Border rect (thin, animated). We draw a filled rect at low alpha so it
  // reads as a soft highlight behind the text; test asserts varying alpha/size.
  commands.push({
    type: 'rect',
    x: cx - halfW,
    y: cy - halfH,
    width: halfW * 2,
    height: halfH * 2,
    fill: '#030616',
    alpha: 0.89 + 0.08 * pulse,
    kind: 'wave-announce-border',
  })

  // Two mirrored, colour-cycling rails frame the title. The highlight
  // travels outwards while the centre stays dark behind the lettering.
  for (let i = 0; i < 24; i++) {
    const phase = Math.abs(i - 11.5) / 12
    const lit = reduceMotion ? 0.6 : 0.5 + 0.5 * Math.cos(Math.PI * 2 * (phase - tick / 36))
    for (const side of [-1, 1]) {
      commands.push({
        type: 'rect',
        x: cx - halfW + (i * halfW) / 12,
        y: cy + side * halfH - 2,
        width: halfW / 12 - 3,
        height: 4,
        fill: lit > 0.75 ? highlight : base,
        alpha: 0.32 + 0.68 * lit,
        kind: 'wave-rail',
      })
    }
  }

  // Primary announcement text. shadowBlur varies with pulse for glow effect.
  commands.push({
    type: 'text',
    x: cx,
    centered: true,
    y: cy,
    text: `WAVE ${waveNumber}`,
    color: blendHex(highlight, '#ffffff', 0.3),
    maxWidth: contentWidth,
    font: canvasFontBold(fontSize, FONT_DISPLAY),
    shadowBlur: Math.round(12 + 20 * alpha),
    kind: 'wave-announce',
  })
  commands.push(
    {
      type: 'text',
      kind: 'wave-title',
      centered: true,
      x: cx,
      y: cy - lineOffset,
      text: title,
      font: canvasFont(titleSize, FONT_DISPLAY),
      color: '#ffffff',
      maxWidth: contentWidth,
    },
    {
      type: 'text',
      kind: 'wave-brief',
      centered: true,
      x: cx,
      y: cy + lineOffset,
      text: brief,
      font: canvasFontBold(briefSize),
      color: '#deedff',
      maxWidth: contentWidth,
    },
  )
}

/** Multiply each RGB channel of a hex color by a factor, clamping to [0, 255]. */
function scaleHexBrightness(hex: string, factor: number): string {
  const h = hex.replace('#', '')
  if (h.length !== 6) return hex
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)))
  const r = clamp(Number.parseInt(h.slice(0, 2), 16) * factor)
  const g = clamp(Number.parseInt(h.slice(2, 4), 16) * factor)
  const b = clamp(Number.parseInt(h.slice(4, 6), 16) * factor)
  const toHex = (n: number) => n.toString(16).padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}

// ─── Slot-colour tinting helpers (used by bullet/player rendering) ──────────
// Purpose: derive a family of related colours from a player's slot hue so
// every bullet layer (glow, core, trail, taper, muzzle) reads as that
// player's shot. Without this, every slot rendered cyan bullets and two
// players in coop had identical-looking bullets (bug #1).

/** Parse #rrggbb → [r, g, b] triple. Falls back to [0, 255, 255] (cyan). */
function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  if (h.length !== 6) return [0, 255, 255]
  const r = Number.parseInt(h.slice(0, 2), 16)
  const g = Number.parseInt(h.slice(2, 4), 16)
  const b = Number.parseInt(h.slice(4, 6), 16)
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return [0, 255, 255]
  return [r, g, b]
}

/** Convert [r, g, b] triple to #rrggbb, clamping to [0, 255]. */
function rgbToHex(rgb: [number, number, number]): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)))
  const toHex = (n: number) => clamp(n).toString(16).padStart(2, '0')
  return `#${toHex(rgb[0])}${toHex(rgb[1])}${toHex(rgb[2])}`
}

/** Blend two hex colours by a weight in 0..1. 0 → a, 1 → b. */
function blendHex(a: string, b: string, weight: number): string {
  const [ar, ag, ab] = hexToRgb(a)
  const [br, bg, bb] = hexToRgb(b)
  const w = Math.max(0, Math.min(1, weight))
  return rgbToHex([ar + (br - ar) * w, ag + (bg - ag) * w, ab + (bb - ab) * w])
}

/**
 * Resolve the bullet's owning player's slot colour. Returns:
 *   - null if bullet is an alien bullet (ownerId === null)
 *   - COLORS.player[slot] when owner exists
 *   - COLORS.player[1] (cyan fallback) when owner is missing/dead
 *
 * Used by every player-bullet layer to tint cleanly per-slot.
 */
function resolveBulletSlotColor(state: GameState, bullet: BulletEntity): string | null {
  if (bullet.ownerId === null) return null
  const owner = state.players[bullet.ownerId]
  if (!owner) return COLORS.player[1]
  return COLORS.player[owner.slot]
}

/**
 * Two-colour symmetric chromatic-aberration split derived from a slot hue.
 * Returns [leftGhost, rightGhost] — each offset toward one hue-axis so the
 * pair together reads as a classic RGB-split effect without falling back to
 * the historical hard-coded cyan/magenta.
 *
 * Strategy: the slot colour dominates one channel; we shift high/low around
 * the slot by boosting/dampening red and blue in opposite directions. Colour
 * remains recognisable as the slot, and the two ghosts are always distinct.
 */
function chromaticSplit(slotColor: string): [string, string] {
  const [r, g, b] = hexToRgb(slotColor)
  // Push one ghost toward cooler (more blue / less red), the other toward
  // warmer (more red / less blue). Clamped inside rgbToHex.
  const cooler: [number, number, number] = [r * 0.6, g, Math.min(255, b + 100)]
  const warmer: [number, number, number] = [Math.min(255, r + 100), g, b * 0.6]
  return [rgbToHex(cooler), rgbToHex(warmer)]
}

/**
 * Convert a hex color (#rrggbb) plus alpha (0..1) to an `rgba(r, g, b, a)`
 * CSS string for canvas fill/stroke. Used by radial-gradient stops.
 */
export function rgbaFromHex(hex: string, alpha: number): string {
  const h = hex.replace('#', '')
  if (h.length !== 6) return hex
  const r = Number.parseInt(h.slice(0, 2), 16)
  const g = Number.parseInt(h.slice(2, 4), 16)
  const b = Number.parseInt(h.slice(4, 6), 16)
  const a = Math.max(0, Math.min(1, alpha))
  return `rgba(${r}, ${g}, ${b}, ${a})`
}

/**
 * Render a pixel-art sprite by painting individual pixel cells.
 * Each 1 in the pixel grid is drawn as a filled rectangle; 0s are transparent.
 */
function renderSprite(ctx: CanvasRenderingContext2D, cmd: Extract<DrawCommand, { type: 'sprite' }>): void {
  if (cmd.celActor !== undefined) {
    if (cmd.bank) {
      ctx.save()
      const cx = cmd.x + cmd.width / 2
      const cy = cmd.y + cmd.height / 2
      ctx.translate(cx, cy)
      ctx.rotate(cmd.bank)
      ctx.translate(-cx, -cy)
    }
    if (cmd.halo) {
      drawCelHalo(ctx, cmd.celActor, cmd.x, cmd.y, cmd.width, cmd.height, cmd.halo.color, cmd.halo.width)
    }
    if (cmd.crew) drawCelCrew(ctx, cmd.crew, cmd.x, cmd.y, cmd.width, cmd.height, cmd.fleetFlash)
    else drawCelActor(ctx, cmd.celActor, cmd.x, cmd.y, cmd.width, cmd.height, cmd.fleetFlash)
    if (cmd.bank) ctx.restore()
    return
  }
  const { x, y, width, height, pixels, color, gradientColors, fleetTile, fleetFlash } = cmd
  if (pixels.length === 0) return

  // Try atlas fast path for known sprite shapes when we have gradient colors
  // and the environment supports drawImage.
  if (typeof ctx.drawImage === 'function') {
    const img = gradientColors
      ? getBitmapImage(pixels, gradientColors.bright, gradientColors.dark, fleetTile, fleetFlash)
      : fleetTile !== undefined && getFleetMask(fleetTile, color)
    if (img) {
      try {
        ctx.drawImage(img as CanvasImageSource, x, y, width, height)
        return
      } catch {
        // fall through to per-pixel fallback
      }
    }
  }

  const rows = pixels.length
  const cols = pixels[0].length
  const cellW = width / cols
  const cellH = height / rows

  for (let row = 0; row < rows; row++) {
    const rowColor = gradientColors ? (row < rows / 2 ? gradientColors.bright : gradientColors.dark) : color
    ctx.fillStyle = rowColor
    for (let col = 0; col < cols; col++) {
      if (pixels[row][col]) {
        ctx.fillRect(x + col * cellW, y + row * cellH, cellW, cellH)
      }
    }
  }
}
