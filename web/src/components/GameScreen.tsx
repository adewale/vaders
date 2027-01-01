import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { GameState } from '../../../shared/types'
import { chapterBanner } from '../../../shared/chapter'
import { waveAward } from '../../../shared/team'
import { clearCountdown } from '../../../client-core/src/animation/waveTheme'
import { buildDrawCommands, executeDrawCommands, resetEffects, setReduceMotion } from '../renderer/canvasRenderer'
import { createFramePacer } from '../renderer/framePacer'
import doubleActors from '../../../art/cel/actors-double.webp'
import { preloadCelActors, preloadLargeCelActors } from '../renderer/celActors'
import { preloadCelBackdrop } from '../renderer/celBackdrop'
import { MOST_DENSE, showGrid } from '../renderer/classicScreen'
import { useArtStyle } from './ArtStyle'
import { preloadFleet } from '../renderer/fleet'
import { useCanvasScale } from '../hooks/useCanvasScale'
import { waitForFonts } from '../typography'
import { useDevice } from './DeviceGate'
import { HintsBar } from './HintsBar'
import { ReservedSeats } from './ReservedSeats'

// In-game keyboard hints — kept next to the component so the set is reviewable
// at the call site rather than scattered through the codebase. Mirrors the
// TUI's bottom-row shortcut legend so new players don't have to hit ? to
// discover forfeit / mute.
const gameHints = (solo: boolean): Array<[string, string]> => [
  ['← →', 'Move'],
  ['SPACE', 'Shoot'],
  ...(solo ? [['P', 'Pause'] as [string, string]] : []),
  ['X', 'Forfeit'],
  ['M', 'Mute SFX'],
  ['N', 'Mute Music'],
  ['?', 'Help'],
]

/** Pixels per game cell */
export const CELL_W = 8
export const CELL_H = 16
export const CANVAS_WIDTH = 120 * CELL_W // 960
export const CANVAS_HEIGHT = 36 * CELL_H // 576

interface GameScreenProps {
  state: GameState
  getRenderState?: (lerpT?: number, curved?: boolean) => GameState | null
  playerId: string | null
  prevState?: GameState | null
  /** A solo match can pause. */
  solo?: boolean
  notices?: ReactNode
}

function animateWhileVisible(draw: FrameRequestCallback) {
  let raf: number | null = null
  const stop = () => {
    if (raf !== null) cancelAnimationFrame(raf)
    raf = null
  }
  const render = (time: number) => {
    if (raf === null) return
    draw(time)
    raf = requestAnimationFrame(render)
  }
  const syncVisibility = () => {
    if (document.hidden) stop()
    else if (raf === null) raf = requestAnimationFrame(render)
  }
  document.addEventListener('visibilitychange', syncVisibility)
  syncVisibility()
  return () => {
    document.removeEventListener('visibilitychange', syncVisibility)
    stop()
  }
}

export function GameScreen({
  state,
  getRenderState,
  playerId,
  prevState = null,
  solo = false,
  notices,
}: GameScreenProps) {
  const artStyle = useArtStyle()
  const cel = artStyle === 'cel'
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const { touch, blocked } = useDevice()
  const stage = useRef<HTMLDivElement>(null)
  const { scale } = useCanvasScale(CANVAS_WIDTH, CANVAS_HEIGHT, stage)

  // Only a new server snapshot starts an interpolation interval.
  const lastStateTimeRef = useRef(0)
  useLayoutEffect(() => {
    lastStateTimeRef.current = performance.now()
  }, [state])

  // Reduce-motion: follow the OS/browser setting live (screen shake off).
  useLayoutEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const apply = () => setReduceMotion(query.matches)
    apply()
    query.addEventListener?.('change', apply)
    return () => query.removeEventListener?.('change', apply)
  }, [])

  useLayoutEffect(() => resetEffects, [])

  useEffect(() => {
    if (cel) {
      void preloadCelActors()
      void preloadCelBackdrop(state.wave)
    } else if (state.wave >= 3) void preloadFleet()
  }, [state.wave, cel])

  // Preserve the shared 960×576 coordinate grid. Only allocate extra pixels
  // when the monitor can show them, capped at three times the grid.
  const [paceFrame] = useState(createFramePacer)
  const ratio = window.devicePixelRatio || 1
  const exact = scale * ratio
  // Classic's hard pixels need a canvas that matches the screen's own exactly.
  const [wide, high] = cel
    ? [CANVAS_WIDTH * exact, CANVAS_HEIGHT * exact]
    : [Math.floor(CANVAS_WIDTH * exact + 0.01), Math.floor(CANVAS_HEIGHT * exact + 0.01)]
  const fits = !cel && exact <= MOST_DENSE
  const requestedDensity = cel ? Math.min(3, Math.max(1, Math.ceil(exact * 4) / 4)) : fits ? exact : 1
  const grid = useRef<CanvasRenderingContext2D | null>(null)

  // The usual drawings are sharp up to twice the grid.
  const dense = cel && requestedDensity > 2
  useEffect(() => {
    if (dense) void preloadCelActors().then(() => preloadLargeCelActors(doubleActors))
  }, [dense])

  // Read the latest committed props and sample held input on every frame.
  // Prediction and bullet drawing share the same interpolation clock.
  const draw = useEffectEvent((ctx: CanvasRenderingContext2D, time: number) => {
    const density = paceFrame(requestedDensity, time, state.status === 'playing')
    if (density === null) return
    const elapsed = performance.now() - lastStateTimeRef.current
    const { tickIntervalMs } = state.config
    const lerpT = tickIntervalMs > 0 ? Math.min(1, Math.max(0, elapsed / tickIntervalMs)) : 1
    const frame = getRenderState?.(lerpT, cel) ?? state
    const commands = buildDrawCommands(frame, playerId, prevState, scale, lerpT, artStyle)
    // A machine that can't keep up gets the plain grid, stretched by the browser.
    const fitted = fits && density === requestedDensity && ctx.canvas && wide !== CANVAS_WIDTH
    if (fitted) {
      grid.current ??= Object.assign(document.createElement('canvas'), {
        width: CANVAS_WIDTH,
        height: CANVAS_HEIGHT,
      }).getContext('2d')
    }
    const from = fitted ? grid.current : null
    const own = cel ? density : 1
    const [w, h] = from ? [wide, high] : [CANVAS_WIDTH * own, CANVAS_HEIGHT * own]
    // Change the backing store immediately before paint. This resets the
    // transform to identity. CSS size and input coordinates never change.
    if (ctx.canvas && (ctx.canvas.width !== w || ctx.canvas.height !== h)) {
      ctx.canvas.width = w
      ctx.canvas.height = h
    }
    if (from) {
      const show = () => showGrid(ctx, from.canvas)
      executeDrawCommands(from, commands, frame.tick, scale, { ctx, row: exact, show })
      return
    }
    if (own !== 1) ctx.setTransform(own, 0, 0, own, 0, 0)
    executeDrawCommands(ctx, commands, frame.tick, scale)
  })

  // Keep the font gate across rotations. Switching touch layouts replaces
  // the canvas, so acquire the context again only when the board reopens.
  const fontsReady = useRef<Promise<void> | null>(null)
  useLayoutEffect(() => {
    if (blocked) return
    let disposed = false
    let stop: (() => void) | undefined
    fontsReady.current ??= waitForFonts()
    fontsReady.current.then(() => {
      if (disposed) return
      const ctx = canvasRef.current?.getContext('2d')
      if (ctx) stop = animateWhileVisible((time) => draw(ctx, time))
    })
    return () => {
      disposed = true
      stop?.()
    }
  }, [blocked, touch])

  // Set CSS width/height directly on the canvas (not a CSS transform) so that
  // the element's layout box matches its visible size. Using `transform: scale`
  // on top of flex-centering overflows the viewport because flex positions the
  // pre-transform box and the scaled content extends past it.
  const displayWidth = wide / ratio
  const displayHeight = high / ratio

  const banner = chapterBanner(state)
  // A named save replaces the generic award. Older snapshots still carry
  // the original team award, including perfect waves.
  const award = clearCountdown(state) !== null ? banner || waveAward(state) : ''
  const message = state.status === 'playing' ? banner : ''
  const notice = state.chapter?.notice
  const callout = (
    <output className="chapter-banner" data-art={artStyle} aria-atomic="true">
      {message && (
        <span data-testid="chapter-banner" data-kind={notice?.text === message ? notice.kind : undefined}>
          {message}
        </span>
      )}
    </output>
  )
  const seats = <ReservedSeats state={state} playerId={playerId} />
  const board = (
    <div
      className="game-board"
      data-art={artStyle}
      style={{ position: 'relative', width: displayWidth, height: displayHeight }}
    >
      <canvas
        ref={canvasRef}
        width={CANVAS_WIDTH}
        height={CANVAS_HEIGHT}
        data-art={artStyle}
        data-testid="game-canvas"
        style={{
          display: 'block',
          width: displayWidth,
          height: displayHeight,
          imageRendering: cel ? 'auto' : 'pixelated',
        }}
      />
      {/* HUD is rendered on canvas via buildDrawCommands */}
      {/* Keep a hidden score element for E2E test selectors */}
      <span data-testid="score" style={{ position: 'absolute', opacity: 0, pointerEvents: 'none' }}>
        SCORE: {state.score}
      </span>
      <output className="wave-award" aria-atomic="true">
        {award && <span data-testid="wave-award">{award}</span>}
      </output>
      {touch && seats}
    </div>
  )
  const playfield = (
    <div className="game-stage" ref={stage}>
      {board}
    </div>
  )
  if (touch) {
    return (
      <div className="touch-playfield">
        {playfield}
        <div className="game-status">
          {notices}
          {callout}
        </div>
      </div>
    )
  }

  // The bottom of the canvas belongs to player numbers and respawn labels.
  return (
    <div className="desktop-game">
      {playfield}
      <div className="game-status">
        {seats}
        {notices}
        {callout}
      </div>
      <HintsBar screen="game" hints={gameHints(solo)} />
    </div>
  )
}
