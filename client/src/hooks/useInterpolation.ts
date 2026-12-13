// client/src/hooks/useInterpolation.ts
// React hook for smooth movement interpolation

import { useState, useEffect, useRef, useCallback } from 'react'
import { InterpolationManager, type InterpolationConfig, type RenderPosition, toRenderPosition } from '../animation'
import type { FrameScheduler } from '../../../client-core/src/adapters'

/**
 * Entity update data
 */
export interface EntityUpdate {
  id: string
  x: number
  y: number
}

/** Default frame scheduler using native browser/runtime APIs */
const DEFAULT_FRAME_SCHEDULER: FrameScheduler = {
  requestFrame: (cb) => requestAnimationFrame(cb),
  cancelFrame: (handle) => cancelAnimationFrame(handle),
}

/**
 * Options for the interpolation hook
 */
export interface UseInterpolationOptions {
  /** Interpolation configuration */
  config?: Partial<InterpolationConfig>
  /** Frame scheduler for render loops (defaults to requestAnimationFrame/cancelAnimationFrame) */
  frameScheduler?: FrameScheduler
}

/**
 * Return type of useInterpolation hook
 */
export interface UseInterpolationReturn {
  /** Replace the set of moving entities with a complete tick. */
  updateEntities: (entities: EntityUpdate[], gameTick: number) => void
  /** Update a single entity */
  updateEntity: (id: string, x: number, y: number, gameTick: number) => void
  /** Remove an entity from tracking */
  removeEntity: (id: string) => void
  /** Clear all entities */
  clear: () => void
  /** Get visual position for an entity */
  getPosition: (id: string) => { x: number; y: number } | null
  /** Get render position with sub-cell info */
  getRenderPosition: (id: string) => RenderPosition | null
  /** Get all visual positions */
  positions: Map<string, { x: number; y: number }>
  /** Current interpolation factor (0-1) */
  factor: number
  /** Mark start of new game tick */
  markTick: (gameTick: number) => void
}

/**
 * Hook for managing smooth movement interpolation.
 *
 * Interpolates entity positions between game ticks for smoother
 * visual movement. Game logic runs at 30Hz, but rendering can
 * be smoother by interpolating between known positions.
 *
 * Usage:
 * ```tsx
 * function GameScreen({ gameState }) {
 *   const { updateEntities, getPosition, markTick } = useInterpolation()
 *
 *   // On each game tick, update entity positions
 *   useEffect(() => {
 *     markTick()
 *     updateEntities(
 *       gameState.players.map(p => ({ id: p.id, x: p.x, y: p.y })),
 *       gameState.tick
 *     )
 *   }, [gameState.tick])
 *
 *   // Render at interpolated positions
 *   return (
 *     <>
 *       {gameState.players.map(player => {
 *         const pos = getPosition(player.id)
 *         return <Ship key={player.id} x={pos?.x ?? player.x} y={pos?.y ?? player.y} />
 *       })}
 *     </>
 *   )
 * }
 * ```
 *
 * @note Config objects should be memoized (useMemo) or defined outside the component
 * to prevent unnecessary re-initialization on every render.
 */
// Stable empty config to avoid re-creating on every render
const EMPTY_CONFIG: Partial<InterpolationConfig> = {}

export function useInterpolation(options: UseInterpolationOptions = {}): UseInterpolationReturn {
  // Use stable reference for empty config
  const config = options.config ?? EMPTY_CONFIG
  const scheduler = options.frameScheduler ?? DEFAULT_FRAME_SCHEDULER

  const [positions, setPositions] = useState<Map<string, { x: number; y: number }>>(new Map())
  const [factor, setFactor] = useState(0)

  // Keep one tracker for the mounted screen.
  const [manager] = useState(() => new InterpolationManager(config))
  const animationFrameRef = useRef<number | null>(null)

  // Start render loop on mount
  useEffect(() => {
    let isActive = true

    const renderLoop = () => {
      if (!isActive) return
      manager.interpolate()
      setPositions(manager.getAllVisualPositions())
      setFactor(manager.getInterpolationFactor())
      animationFrameRef.current = scheduler.requestFrame(renderLoop)
    }

    animationFrameRef.current = scheduler.requestFrame(renderLoop)

    return () => {
      isActive = false
      if (animationFrameRef.current) {
        scheduler.cancelFrame(animationFrameRef.current)
      }
    }
  }, [manager, scheduler])

  // Update multiple entities
  const updateEntities = useCallback(
    (entities: EntityUpdate[], gameTick: number) => {
      manager.syncEntities(entities, gameTick)
    },
    [manager],
  )

  // Update single entity
  const updateEntity = useCallback(
    (id: string, x: number, y: number, gameTick: number) => {
      manager.updateEntity(id, x, y, gameTick)
    },
    [manager],
  )

  // Remove entity
  const removeEntity = useCallback(
    (id: string) => {
      manager.removeEntity(id)
    },
    [manager],
  )

  // Clear all
  const clear = useCallback(() => {
    manager.clear()
    setPositions(new Map())
  }, [manager])

  // Get visual position
  const getPosition = useCallback(
    (id: string): { x: number; y: number } | null => {
      return manager.getVisualPosition(id)
    },
    [manager],
  )

  // Get render position with sub-cell info
  const getRenderPosition = useCallback(
    (id: string): RenderPosition | null => {
      const pos = manager.getVisualPosition(id)
      if (!pos) return null
      return toRenderPosition(pos.x, pos.y, config.useAscii)
    },
    [config.useAscii, manager],
  )

  // Mark tick start
  const markTickFn = useCallback(
    (gameTick: number) => {
      manager.startTick(gameTick)
    },
    [manager],
  )

  return {
    updateEntities,
    updateEntity,
    removeEntity,
    clear,
    getPosition,
    getRenderPosition,
    positions,
    factor,
    markTick: markTickFn,
  }
}
