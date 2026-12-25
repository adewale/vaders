import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DEVICES } from './game/screens'
import type { Beat } from './game/tricks'
import { type FromFrame, type Knobs, type Names, type Plan, planToHash, type Report, type ToFrame } from './game/talk'

type Send = (message: ToFrame) => void

interface FrameProps {
  /** A new one opens a new game. */
  run: string
  plan: Plan
  knobs?: Partial<Knobs>
  label: string
  /** How far in to look at the ship. */
  zoom?: number
  /** Keep looking at it as it moves. */
  follow?: boolean
  onReport?: (report: Report) => void
  onTookOver?: () => void
  onPressed?: (what: 'pause' | 'step' | 'escape') => void
  onBeat?: (beat: Beat) => void
  /** Something was clicked while its name was showing. */
  onMarked?: (mark: string | undefined) => void
  /** What can be named, and what is pointed at. */
  onNames?: (names: Names) => void
  /** The match stands still, at a moment that a link can open. */
  onMoment?: (moment: string) => void
  /** Hands out a way to talk to the game. */
  onReady?: (send: Send) => void
}
type Opened = Pick<FrameProps, 'run' | 'plan'>

/** The real game in a window of its own, drawn to fit whatever room there is. */
export function Frame({ run, plan, knobs, label, ...on }: FrameProps) {
  const box = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState<[number, number]>([0, 0])
  const { width, height } = DEVICES[plan.device]
  useEffect(() => {
    const element = box.current
    if (!element) return
    const size = new ResizeObserver(() => setRoom([element.clientWidth, element.clientHeight]))
    size.observe(element)
    return () => size.disconnect()
  }, [])

  // The last game stays up, stopped, until the next one has something to show.
  const [last, setLast] = useState<Opened>()
  const [missed, setMissed] = useState(false)
  const ready = last?.run === run
  const opened = useCallback((which: Opened, shown: boolean) => {
    setLast(which)
    setMissed(!shown)
  }, [])
  const old = last && !ready && last.plan.device === plan.device ? last : undefined

  return (
    <div
      ref={box}
      className="frame"
      data-ready={ready}
      data-shown={ready && !missed}
      style={{ aspectRatio: `${width} / ${height}`, '--shape': width / height } as React.CSSProperties}
    >
      {!ready && !old && <p>Opening the game…</p>}
      {old && (
        <Game key={old.run} {...old} knobs={knobs && { ...knobs, speed: 0, sound: false }} room={room} label="" />
      )}
      <Game key={run} run={run} plan={plan} knobs={knobs} room={room} label={label} onOpened={opened} {...on} />
      {ready && missed && <strong>This screen did not open as it should.</strong>}
    </div>
  )
}

function Game({
  run,
  plan,
  knobs,
  room,
  label,
  zoom = 1,
  follow,
  onOpened,
  onReport,
  onTookOver,
  onPressed,
  onBeat,
  onMarked,
  onNames,
  onMoment,
  onReady,
}: FrameProps & { room: [number, number]; onOpened?: (which: Opened, shown: boolean) => void }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [ready, setReady] = useState(false)
  const [[x, y, floor], setFocus] = useState([0, 0, 0])
  const { width, height } = DEVICES[plan.device]
  // A change of mind about the plan is a new run, so this address never changes.
  const src = useMemo(() => `workshop-game.html${planToHash(plan)}`, [plan])
  const on = useRef({ onOpened, onReport, onTookOver, onPressed, onBeat, onMarked, onNames, onMoment, onReady })
  on.current = { onOpened, onReport, onTookOver, onPressed, onBeat, onMarked, onNames, onMoment, onReady }

  // biome-ignore lint/correctness/useExhaustiveDependencies: a game has one run and one plan for life
  useEffect(() => {
    const send: Send = (message) => frame.current?.contentWindow?.postMessage(message, '*')
    const hear = ({ source, data }: MessageEvent<FromFrame>) => {
      if (!data || source !== frame.current?.contentWindow) return
      if ('ready' in data) {
        setReady(true)
        on.current.onOpened?.({ run, plan }, data.shown)
        on.current.onReady?.(send)
      } else if ('focus' in data) setFocus(data.focus)
      else if ('report' in data) on.current.onReport?.(data.report)
      else if ('beat' in data) on.current.onBeat?.(data.beat)
      else if ('marked' in data) on.current.onMarked?.(data.marked)
      else if ('names' in data) on.current.onNames?.(data.names)
      else if ('moment' in data) on.current.onMoment?.(data.moment)
      else if ('tookOver' in data) on.current.onTookOver?.()
      else if ('pressed' in data) on.current.onPressed?.(data.pressed)
    }
    window.addEventListener('message', hear)
    return () => window.removeEventListener('message', hear)
  }, [])
  // A close-up fills the room there is. The whole game shows all of itself.
  const scale = zoom * Math[zoom > 1 ? 'max' : 'min'](room[0] / width, room[1] / height)
  // Names are written over the game, but have to be readable on this page.
  const named = knobs?.names || knobs?.mark ? scale : undefined
  useEffect(() => {
    if (!ready || !knobs) return
    frame.current?.contentWindow?.postMessage({ knobs: { ...knobs, scale: named } } satisfies ToFrame, '*')
  }, [ready, knobs, named])
  // Look no further than the edges of the window and the bottom of the board.
  const [wide, high] = [room[0] / (scale || 1), room[1] / (scale || 1)]
  const left = zoom > 1 ? Math.max(0, Math.min(width - wide, x - wide / 2)) : (width - wide) / 2
  const top = zoom > 1 ? Math.min(floor - high, y - high * (zoom > 3 ? 0.56 : 0.66)) : (height - high) / 2

  return (
    <iframe
      ref={frame}
      src={src}
      title={label}
      aria-hidden={!label || undefined}
      tabIndex={label ? undefined : -1}
      allow="autoplay"
      width={width}
      height={height}
      data-ready={ready}
      style={{
        transform: `scale(${scale}) translate(${-left}px, ${-top}px)`,
        transition: follow ? 'transform 0.12s linear' : undefined,
      }}
    />
  )
}
