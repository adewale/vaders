import { createContext, useContext, useEffect, useRef } from 'react'
import type { View } from './stage'

const TICK_MS = 1000 / 30
type Painter = (tick: number) => void

// One clock for the page. Only pictures on screen are painted, for at most a few
// milliseconds a frame. A crowded screen animates more coarsely but still scrolls.
const BUDGET_MS = 9
const waiting = new Map<Painter, number>() // The tick each painter last showed.
let raf = 0
function run(now: number) {
  const tick = Math.floor(now / TICK_MS)
  const start = performance.now()
  for (const [paint, shown] of waiting) {
    if (shown === tick) continue
    paint(tick)
    // Back of the queue, so every picture gets its turn.
    waiting.delete(paint)
    waiting.set(paint, tick)
    if (performance.now() - start > BUDGET_MS) break
  }
  raf = waiting.size ? requestAnimationFrame(run) : 0
}
function watch(paint: Painter) {
  waiting.set(paint, -1)
  raf ||= requestAnimationFrame(run)
  return () => void waiting.delete(paint)
}

export const ArtReady = createContext(false)

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

/** A live picture of one view. `tick` holds it on a single frame. */
export function Picture({ view, tick, label }: { view: View; tick?: number; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const ready = useContext(ArtReady)

  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx || !ready) return
    let started = -1
    let grid: CanvasRenderingContext2D | null | undefined

    const paint = (now: number) => {
      const classic = view.look === 'classic'
      const exact = (canvas.clientWidth * Math.min(2, window.devicePixelRatio || 1)) / view.width
      // Whole multiples keep Classic's pixels the same size. The browser shrinks the rest of the way.
      const density = classic ? Math.max(1, Math.min(6, Math.ceil(exact))) : Math.max(0.5, Math.min(6, exact))
      const [w, h] = [Math.round(view.width * density), Math.round(view.height * density)]
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      if (started < 0) started = now
      if (!classic) {
        ctx.setTransform(w / view.width, 0, 0, h / view.height, 0, 0)
        view.paint(ctx, now - started)
        return
      }
      // Classic is painted at the game's own resolution, then enlarged as hard pixels.
      grid ??= document.createElement('canvas').getContext('2d')
      if (!grid) return
      if (grid.canvas.width !== view.width) [grid.canvas.width, grid.canvas.height] = [view.width, view.height]
      view.paint(grid, now - started)
      ctx.imageSmoothingEnabled = false
      ctx.drawImage(grid.canvas, 0, 0, w, h)
    }

    const held = tick ?? (view.still || reduced() ? (view.pose ?? 0) : undefined)
    if (held !== undefined) {
      const hold = () => {
        started = 0
        paint(held)
      }
      // A late sky, or a new size, needs another painting.
      const size = new ResizeObserver(hold)
      size.observe(canvas)
      const late = view.still ? 0 : window.setTimeout(hold, 1500)
      return () => {
        size.disconnect()
        clearTimeout(late)
      }
    }
    let stop: (() => void) | undefined
    const seen = new IntersectionObserver(
      ([entry]) => {
        stop?.()
        stop = entry.isIntersecting ? watch(paint) : undefined
      },
      { rootMargin: '80px' },
    )
    seen.observe(canvas)
    return () => {
      seen.disconnect()
      stop?.()
    }
  }, [view, tick, ready])

  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={label}
      width={view.width}
      height={view.height}
      style={{ aspectRatio: `${view.width} / ${view.height}` }}
    />
  )
}
