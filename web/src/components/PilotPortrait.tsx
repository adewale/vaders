import { useEffect, useRef } from 'react'
import type { PlayerSlot } from '../../../shared/types'
import { drawCelPortrait, preloadCelHeroes } from '../renderer/celHeroes'

const WIDTH = 380
const HEIGHT = 330

/** A pilot's ship at full size, for the Cel lobby and results. */
export function PilotPortrait({ slot, lit = false }: { slot: PlayerSlot; lit?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    let raf = 0
    let painted = -1
    let disposed = false
    const frame = (now: number) => {
      const moving = lit && !motion?.matches
      const tick = moving ? Math.floor(now / 33) : 0
      if (tick !== painted) {
        painted = tick
        drawCelPortrait(ctx, slot, WIDTH, HEIGHT, tick, lit)
      }
      if (moving) raf = requestAnimationFrame(frame)
    }
    const refresh = () => {
      void preloadCelHeroes().then(() => {
        if (disposed) return
        cancelAnimationFrame(raf)
        painted = -1
        raf = requestAnimationFrame(frame)
      })
    }
    refresh()
    canvas.addEventListener('contextrestored', refresh)
    return () => {
      disposed = true
      canvas.removeEventListener('contextrestored', refresh)
      cancelAnimationFrame(raf)
    }
  }, [slot, lit])
  return (
    <canvas
      ref={ref}
      className="pilot-portrait"
      data-testid="player-ship-icon"
      data-slot={slot}
      width={WIDTH}
      height={HEIGHT}
    />
  )
}
