// web/src/components/AlienParade.tsx
// A small decorative canvas that animates the three alien types (squid,
// crab, octopus) side-by-side, gently swaying through their A/B frames.
// Used on the LaunchScreen under the logo.

import { useEffect, useRef } from 'react'
import { useArtStyle } from './ArtStyle'
import { celActorsReady, celAlien, drawCelActor, preloadCelActors } from '../renderer/celActors'
import { PIXEL_ART } from '../../../client-core/src/sprites/bitmaps'
import { COLORS } from '../../../client-core/src/sprites/colors'

const WIDTH = 400
const HEIGHT = 60
const PIXEL = 3 // scale factor — each "pixel" is PIXEL x PIXEL canvas px

const ALIENS: Array<{
  type: 'squid' | 'crab' | 'octopus'
  color: string
}> = [
  { type: 'squid', color: COLORS.alien.squid },
  { type: 'crab', color: COLORS.alien.crab },
  { type: 'octopus', color: COLORS.alien.octopus },
]

function drawPixels(ctx: CanvasRenderingContext2D, grid: number[][], ox: number, oy: number, color: string) {
  ctx.fillStyle = color
  for (let y = 0; y < grid.length; y++) {
    const row = grid[y]
    for (let x = 0; x < row.length; x++) {
      if (row[x]) {
        ctx.fillRect(ox + x * PIXEL, oy + y * PIXEL, PIXEL, PIXEL)
      }
    }
  }
}

export function AlienParade() {
  const cel = useArtStyle() === 'cel'
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    let rafId = 0
    let tick = 0
    let lastTime = performance.now()
    let painted = -1
    let disposed = false

    const frame = (now: number) => {
      if (!motion?.matches && now - lastTime >= 33) {
        lastTime = now
        tick++
      }

      if (painted === tick) {
        if (!motion?.matches) rafId = requestAnimationFrame(frame)
        return
      }
      painted = tick
      if (cel) ctx.setTransform(2, 0, 0, 2, 0, 0)
      ctx.clearRect(0, 0, WIDTH, HEIGHT)

      const spriteW = 14 * PIXEL
      const spriteH = 8 * PIXEL
      const gap = (WIDTH - spriteW * ALIENS.length) / (ALIENS.length + 1)

      for (let i = 0; i < ALIENS.length; i++) {
        const { type, color } = ALIENS[i]
        const sprite = PIXEL_ART[type]
        const bitmap = (Math.floor(tick / 15) % 2 === 0 ? sprite.a : sprite.b) as unknown as number[][]
        const ox = gap + i * (spriteW + gap)
        const sway = Math.round(Math.sin((tick + i * 10) / 10) * 2)
        const oy = Math.floor((HEIGHT - spriteH) / 2) + sway
        if (cel && celActorsReady()) {
          const actor = celAlien({ type, col: i }, Math.floor(tick / 15) % 2 ? 'b' : 'a', tick)
          drawCelActor(ctx, actor, ox - 10, oy - 6, 62, 36)
        } else drawPixels(ctx, bitmap, ox, oy, color)
      }

      if (!motion?.matches) rafId = requestAnimationFrame(frame)
    }

    const refresh = () => {
      if (disposed) return
      cancelAnimationFrame(rafId)
      painted = -1
      rafId = requestAnimationFrame(frame)
    }
    rafId = requestAnimationFrame(frame)
    if (cel) void preloadCelActors().then(refresh)
    motion?.addEventListener?.('change', refresh)
    canvas.addEventListener('contextrestored', refresh)
    return () => {
      disposed = true
      motion?.removeEventListener?.('change', refresh)
      canvas.removeEventListener('contextrestored', refresh)
      cancelAnimationFrame(rafId)
    }
  }, [cel])

  return (
    <canvas
      ref={canvasRef}
      width={cel ? WIDTH * 2 : WIDTH}
      height={cel ? HEIGHT * 2 : HEIGHT}
      data-testid="alien-parade"
      data-aliens={ALIENS.map((a) => a.type).join(',')}
      style={{ display: 'block', margin: '0 auto' }}
    />
  )
}
