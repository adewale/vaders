import { createContext, useContext, useEffect, useRef } from 'react'
import gameStyles from '../touch.css?inline'
import type { Message, View } from './stage'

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
  // What has never been painted is a hole in the page, so it goes first.
  const fresh = [...waiting].filter(([, shown]) => shown < 0)
  for (const [paint, shown] of fresh.length ? fresh : waiting) {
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

export const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

interface PictureProps {
  view: View
  /** Holds the picture on a single frame. */
  tick?: number
  /** Play even for someone who prefers less motion, because they pressed Play. */
  play?: boolean
  /** Leave it empty where the words beside the picture say the same. */
  label: string
}

/** A live picture of one view. */
export function Picture(props: PictureProps) {
  const { view, label } = props
  return view.message ? <Said view={view} message={view.message} label={label} /> : <Painted {...props} />
}

/** An in-game message in the game's own HTML and style sheet, sealed off from this page's. */
function Said({ view, message, label }: { view: View; message: Message; label: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const host = ref.current
    if (!host) return
    const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
    const board = document.createElement('div')
    const output = document.createElement('output')
    const words = document.createElement('span')
    board.className = 'game-board'
    board.dataset.art = output.dataset.art = view.look
    output.className = message.award ? 'wave-award' : 'chapter-banner'
    if (message.kind) words.dataset.kind = message.kind
    words.textContent = message.text
    output.append(words)
    board.append(output)
    const style = document.createElement('style')
    const font = view.look === 'cel' ? '"Exo 2", sans-serif' : 'VT323, monospace'
    style.textContent = `${gameStyles}
      .game-board { position: absolute; display: grid; place-content: center; transform-origin: 0 0;
        width: ${view.width}px; height: ${view.height}px; --font-hud: ${font}; --font-body: ${font}; white-space: nowrap }
      .game-board output.wave-award { position: static; font: 24px var(--font-hud) }
      .game-board output.chapter-banner { font-size: 20px }
      .game-board output > span { animation: none }`
    root.replaceChildren(style, board)
    const size = new ResizeObserver(() => {
      board.style.transform = `scale(${host.clientWidth / view.width})`
    })
    size.observe(host)
    return () => size.disconnect()
  }, [view, message])
  return (
    // biome-ignore lint/a11y/useAriaPropsSupportedByRole: it has a label only when it has a role
    <div
      ref={ref}
      role={label ? 'img' : undefined}
      aria-label={label || undefined}
      aria-hidden={!label || undefined}
      className="said"
      style={{ aspectRatio: `${view.width} / ${view.height}` }}
    />
  )
}

function Painted({ view, tick, play, label }: PictureProps) {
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
      // The header is cropped to fit, so its height can be the side that decides.
      const shown = Math.max(canvas.clientWidth / view.width, canvas.clientHeight / view.height)
      const exact = shown * Math.min(2, window.devicePixelRatio || 1)
      // Whole multiples keep Classic's pixels the same size. The browser shrinks the rest of the way.
      // A small sprite can be enlarged a long way before it costs more than a whole screen does.
      const most = Math.max(2, Math.min(12, Math.sqrt(2_500_000 / (view.width * view.height))))
      const density = classic
        ? Math.max(1, Math.min(Math.floor(most), Math.ceil(exact)))
        : Math.max(0.5, Math.min(most, exact))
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

    const held = tick ?? (view.still || (reduced() && !play) ? (view.pose ?? 0) : undefined)
    if (held !== undefined) {
      const hold = () => {
        started = 0
        paint(held)
      }
      // A late sky, or a new size, needs another painting.
      const size = new ResizeObserver(hold)
      let late = 0
      // Nor is it painted before anyone can see it.
      const near = new IntersectionObserver(
        (entries) => {
          if (!entries.some((entry) => entry.isIntersecting)) return
          near.disconnect()
          size.observe(canvas)
          if (!view.still) late = window.setTimeout(hold, 1500)
        },
        { rootMargin: '300px' },
      )
      near.observe(canvas)
      return () => {
        near.disconnect()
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
  }, [view, tick, play, ready])

  return (
    <canvas
      ref={ref}
      role={label ? 'img' : undefined}
      aria-label={label || undefined}
      aria-hidden={!label || undefined}
      width={view.width}
      height={view.height}
      style={{ aspectRatio: `${view.width} / ${view.height}` }}
    />
  )
}
