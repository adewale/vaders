import { useEffect, useRef } from 'react'
import { celActorsReady, celPilot, drawCelActor, preloadCelActors } from '../renderer/celActors'
import { useArtStyle } from './ArtStyle'
import type { PlayerSlot } from '../../../shared/types'
import { COLORS } from '../../../client-core/src/sprites/colors'
import { PIXEL_ART } from '../../../client-core/src/sprites/bitmaps'

export interface PlayerShipIconProps {
  slot: PlayerSlot
  /** Pixel size per sprite cell. Default: 3 → 14*3 × 8*3 = 42×24 canvas. */
  pixelSize?: number
}

/**
 * Tiny canvas that paints the player ship sprite in the given slot's colour.
 * Used as a visual identifier in the lobby. Gracefully no-ops if getContext
 * returns null (jsdom, SSR).
 */
export function PlayerShipIcon({ slot, pixelSize = 3 }: PlayerShipIconProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const cel = useArtStyle() === 'cel'
  const sprite = PIXEL_ART.player
  const rows = sprite.length
  const cols = sprite[0]?.length ?? 14
  const width = cols * pixelSize
  const height = rows * pixelSize

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return // jsdom returns null — fail silently
    let disposed = false
    const paintPilot = () => {
      if (disposed || !celActorsReady()) return
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      drawCelActor(ctx, celPilot(slot, 0), 0, 0, canvas.width, canvas.height)
    }
    const paint = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      if (cel && celActorsReady()) return paintPilot()
      if (cel) void preloadCelActors().then(paintPilot)
      const cellWidth = canvas.width / cols
      const cellHeight = canvas.height / rows
      ctx.fillStyle = COLORS.player[slot] ?? COLORS.player[1]
      for (let y = 0; y < rows; y++) {
        const row = sprite[y]
        for (let x = 0; x < cols; x++) {
          if (row[x]) {
            ctx.fillRect(x * cellWidth, y * cellHeight, cellWidth, cellHeight)
          }
        }
      }
    }
    paint()
    canvas.addEventListener('contextrestored', paint)
    return () => {
      disposed = true
      canvas.removeEventListener('contextrestored', paint)
    }
  }, [cel, slot, pixelSize, cols, rows, sprite, width, height])

  return (
    <canvas
      ref={canvasRef}
      className="pilot-icon"
      data-testid="player-ship-icon"
      data-slot={slot}
      width={cel ? 112 : width}
      height={cel ? 64 : height}
      style={
        cel
          ? undefined
          : {
              width,
              height,
              imageRendering: 'pixelated',
              verticalAlign: 'middle',
            }
      }
    />
  )
}
