import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { DEFAULT_CONFIG } from '../../../shared/types'
import { Frame } from './Frame'
import { type Bell, BELL_IDS, BELLS } from './game/bells'
import type { Knobs, Plan, ToFrame } from './game/talk'
import { type Beat, type Finger, type Lane, type Trick, trickById, TRICKS } from './game/tricks'
import { Pick, Tick } from './Pick'

export interface FeelChoice {
  trick: string
  style: Plan['look']
  /** The trick's own number. Nothing means the one the game uses. */
  amount?: number
  speed: number
  bell: Bell
}
export const FIRST_FEEL: FeelChoice = { trick: TRICKS[0].id, style: 'cel', speed: 1, bell: 'now' }

const SIDES = ['without', 'with'] as const
type Side = (typeof SIDES)[number]
type Heard = Side | 'off'

const FINGERS: [Finger, string][] = [
  ['ArrowLeft', 'Left'],
  ['ArrowRight', 'Right'],
  [' ', 'Fire'],
]

export function Feel({ choice, onChoice }: { choice: FeelChoice; onChoice: (choice: FeelChoice) => void }) {
  const trick = trickById(choice.trick)
  const { style, speed } = choice
  const bell = trick.bells ? choice.bell : 'now'
  const [demo, setDemo] = useState(true)
  const [turn, setTurn] = useState(0)
  const [near, setNear] = useState(true)
  const [heard, setHeard] = useState<Heard>('off')
  const [calm] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const amount = choice.amount ?? trick.number?.game

  const set = (over: Partial<FeelChoice>) => onChoice({ ...choice, ...over })
  const show = (id: string) => {
    again()
    set({ trick: id, amount: undefined })
  }
  const again = () => {
    setDemo(true)
    setTurn((was) => was + 1)
  }

  // Both games open once and stay. Everything after that is a change of knobs.
  const [plan] = useState(
    (): Plan => ({
      look: style,
      calm: false,
      device: 'desktop',
      match: { wave: 1, crew: 1, from: 'start', endless: true, repeat: true, skill: 'competent' },
      feel: true,
    }),
  )
  // A player in charge needs to see where they are going.
  const zoom = !near ? 1 : demo ? trick.zoom : Math.min(2, trick.zoom)
  const knobs = useMemo(() => {
    const of = (side: Side): Knobs => ({
      look: style,
      calm: false,
      speed,
      lag: 0,
      wobble: 0,
      boxes: !!trick.boxes,
      names: false,
      autopilot: false,
      sound: heard === side,
      bell,
      endless: true,
      repeat: true,
      skill: 'competent',
      wave: 1,
      feel: { trick: trick.id, without: side === 'without', amount, demo, turn },
    })
    return { without: of('without'), with: of('with') }
  }, [style, speed, trick, heard, bell, amount, demo, turn])

  const talk = useRef<Partial<Record<Side, (message: ToFrame) => void>>>({})
  const [ready, setReady] = useState({ without: false, with: false })
  const both = ready.without && ready.with
  const tell = useCallback((message: ToFrame) => {
    for (const side of SIDES) talk.current[side]?.(message)
  }, [])

  // One clock for both games, so they never drift apart.
  useEffect(() => {
    if (!both || !speed) return
    const wait = DEFAULT_CONFIG.tickIntervalMs / speed
    let due = performance.now()
    let timer = 0
    const beat = () => {
      tell({ beat: true })
      const now = performance.now()
      due = Math.max(due + wait, now)
      timer = window.setTimeout(beat, due - now)
    }
    beat()
    return () => clearTimeout(timer)
  }, [both, speed, tell])

  const duel = useRef<HTMLDivElement>(null)
  const finger = (key: Finger, down: boolean) => {
    if (down && demo) {
      setDemo(false)
      // On a phone the two games may be out of sight.
      if (window.matchMedia('(pointer: coarse)').matches) duel.current?.scrollIntoView({ block: 'start' })
    }
    tell({ key, down })
  }
  const press = useEffectEvent((e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const at = e.target instanceof Element ? e.target : document.body
    if (at.matches('input:not([type="checkbox"]), select')) return
    const down = e.type === 'keydown'
    const key = FINGERS.find(([name]) => name === e.key)?.[0]
    // Space still presses a button that someone reached by keyboard, until they fly.
    if (key && !(key === ' ' && demo && at.matches('button:focus-visible, input:focus-visible'))) {
      e.preventDefault()
      if (!e.repeat) finger(key, down)
    } else if (down && !e.repeat && e.key === 'p') set({ speed: speed ? 0 : 1 })
    else if (down && e.key === '.' && !speed) tell({ beat: true })
  })
  useEffect(() => {
    const hear = (e: KeyboardEvent) => press(e)
    const drop = () => {
      for (const [key] of FINGERS) tell({ key, down: false })
    }
    window.addEventListener('keydown', hear)
    window.addEventListener('keyup', hear)
    window.addEventListener('blur', drop)
    return () => {
      window.removeEventListener('keydown', hear)
      window.removeEventListener('keyup', hear)
      window.removeEventListener('blur', drop)
    }
  }, [tell])

  // After a click the keys belong to the ships. Someone moving by keyboard stays where they are.
  const handOver = () => {
    const at = document.activeElement
    if (at instanceof HTMLElement && at.closest('.feel-room') && !at.matches(':focus-visible, select')) at.blur()
  }

  const { number } = trick
  const lap = `${trick.id} ${turn} ${demo}`
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: only lets go of a control after a click
    // biome-ignore lint/a11y/useKeyWithClickEvents: the keyboard needs no help to stay where it is
    <section className="screens-room feel-room" onClick={handOver}>
      <div className="list">
        {TRICKS.map((t) => (
          <button key={t.id} type="button" aria-pressed={t === trick} onClick={() => show(t.id)}>
            {t.name}
          </button>
        ))}
      </div>
      <div className="stage">
        <header>
          <div>
            <h2>{trick.title}</h2>
            <p>{trick.note}</p>
          </div>
          <label className="menu">
            <span>Trick</span>
            <select value={trick.id} onChange={(e) => show(e.target.value)}>
              {TRICKS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        </header>

        <div className="duel" ref={duel}>
          {SIDES.map((side) => (
            <Half key={side} side={side} trick={trick} lap={lap}>
              {(onBeat) => (
                <Frame
                  run={side}
                  plan={plan}
                  knobs={knobs[side]}
                  zoom={zoom}
                  follow={!demo}
                  label=""
                  onBeat={onBeat}
                  onReady={(send) => {
                    talk.current[side] = send
                    setReady((was) => ({ ...was, [side]: true }))
                  }}
                />
              )}
            </Half>
          ))}
        </div>

        <div className="deck">
          <Pick
            legend="Speed"
            shown={false}
            value={speed}
            options={[
              [0, 'Pause'],
              [0.25, '¼×'],
              [0.5, '½×'],
              [1, '1×'],
            ]}
            onPick={(value) => set({ speed: value })}
          />
          <button type="button" disabled={speed > 0} onClick={() => tell({ beat: true })}>
            One step
          </button>
          <button type="button" onClick={again}>
            {demo ? 'Start again' : 'Show the demo'}
          </button>
          <span className="pad">
            {FINGERS.map(([key, name]) => (
              <button
                key={key}
                type="button"
                aria-label={`${name}, in both games`}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId)
                  finger(key, true)
                }}
                onPointerUp={() => finger(key, false)}
                onPointerCancel={() => finger(key, false)}
                onContextMenu={(e) => e.preventDefault()}
              >
                {name}
              </button>
            ))}
          </span>
        </div>
        <p className="who" aria-live="polite">
          {demo ? (
            <>
              This is a demo.
              <span className="by-key"> Press an arrow key or Space to fly both ships yourself.</span>
              <span className="by-touch"> Use the three buttons to fly both ships yourself.</span>
            </>
          ) : (
            'You are flying both ships.'
          )}
          {trick.id === 'screen-shake' && calm && ' Your device asks for less motion, so neither screen shakes.'}
        </p>

        {trick.bells && (
          <div className="bells">
            <Pick
              legend="Bell"
              value={bell}
              options={BELL_IDS.map((id) => [id, BELLS[id][0]] as const)}
              onPick={(id) => {
                set({ bell: id })
                setHeard('with')
              }}
            />
            <p>
              {BELLS[bell][1]}
              {heard !== 'off' && style === 'cel' && ' The violet bars above are the music’s tune.'}
            </p>
          </div>
        )}
        <div className="tuning">
          {number && amount !== undefined && (
            <div className="number">
              <label htmlFor="amount">{number.name}</label>
              <output htmlFor="amount">{number.say(amount)}</output>
              <input
                id="amount"
                type="range"
                min={0}
                max={number.options.length - 1}
                value={number.options.indexOf(amount)}
                aria-valuetext={number.say(amount)}
                onChange={(e) => {
                  const value = number.options[Number(e.target.value)]
                  set({ amount: value === number.game ? undefined : value })
                }}
              />
              {choice.amount === undefined ? (
                <small>{number.note ?? 'As in the game.'}</small>
              ) : (
                <button type="button" onClick={() => set({ amount: undefined })}>
                  Put it back
                </button>
              )}
            </div>
          )}
          <Pick
            legend="Sound"
            value={heard}
            options={[
              ['off', 'Off'],
              ['without', 'Without'],
              ['with', 'With'],
            ]}
            onPick={setHeard}
          />
          <Pick
            legend="Style"
            value={style}
            options={[
              ['cel', 'Cel'],
              ['classic', 'Classic'],
            ]}
            onPick={(value) => set({ style: value })}
          />
          {trick.zoom > 1 && <Tick name="Close up" on={near} onChange={setNear} />}
        </div>
      </div>
    </section>
  )
}

/** One of the two games, with what it did drawn beneath it. */
function Half({
  side,
  trick,
  lap,
  children,
}: {
  side: Side
  trick: Trick
  lap: string
  children: (onBeat: (beat: Beat) => void) => React.ReactNode
}) {
  const beats = useRef<Beat[]>([])
  const score = useRef<HTMLCanvasElement>(null)
  const [result, setResult] = useState('')
  const latest = useRef(trick)
  latest.current = trick

  const onBeat = useCallback((beat: Beat) => {
    const { current: now } = latest
    // A new lap keeps nothing from the last.
    if (beat.at === 0 || beat.at < (beats.current.at(-1)?.at ?? 0)) beats.current = []
    beats.current.push(beat)
    setResult(now.result.of(beats.current, beat.at >= now.lap - 1))
    drawScore(score.current, now, beats.current)
  }, [])
  // biome-ignore lint/correctness/useExhaustiveDependencies: another trick or lap starts from a clean sheet
  useEffect(() => {
    beats.current = []
    setResult(trick.result.of([], false))
    drawScore(score.current, trick, [])
    const size = new ResizeObserver(() => drawScore(score.current, latest.current, beats.current))
    if (score.current) size.observe(score.current)
    return () => size.disconnect()
  }, [lap])

  return (
    <figure data-side={side} style={{ '--lanes': `${lanesTall(trick)}px` } as React.CSSProperties}>
      <figcaption>
        <h3>{side === 'with' ? 'With' : 'Without'}</h3>
        <dl>
          <dt>{trick.result.name}</dt>
          <dd>{result}</dd>
        </dl>
      </figcaption>
      {children(onBeat)}
      <div className="score">
        <ol style={{ gridTemplateRows: trick.lanes.map((lane) => `${tall(lane)}fr`).join(' ') }}>
          {trick.lanes.map((lane) => (
            <li key={lane.name}>{lane.name}</li>
          ))}
        </ol>
        <canvas ref={score} role="img" aria-label={`Timeline of the game ${side} it`} />
      </div>
    </figure>
  )
}

/** Pixels. A line needs room to rise and fall. */
const tall = (lane: Lane) => (lane.draw === 'notes' ? 84 : lane.draw === 'line' || lane.draw === 'steps' ? 46 : 28)
const lanesTall = ({ lanes }: Trick) => lanes.reduce((sum, lane) => sum + tall(lane), 0)
const INKS = { good: '#5dffa0', bad: '#ff8638', plain: '#70f6fb', rule: '#443f86', tune: '#6a63b8', now: '#fffef1' }

/** One lap from left to right, a lane for each key and each thing that came of it. */
function drawScore(canvas: HTMLCanvasElement | null, trick: Trick, beats: Beat[]) {
  const { lanes, lap } = trick
  const ctx = canvas?.getContext('2d')
  if (!canvas || !ctx) return
  const ratio = window.devicePixelRatio || 1
  const [w, h] = [canvas.clientWidth, canvas.clientHeight]
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio)
    canvas.height = Math.round(h * ratio)
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  ctx.clearRect(0, 0, w, h)
  const step = w / lap
  const squeeze = h / lanesTall(trick)
  let top = 0
  for (const lane of lanes) {
    const high = tall(lane) * squeeze
    drawLane(ctx, lane, beats, top + 5 * squeeze, high - 11 * squeeze, step)
    top += high
    ctx.fillStyle = INKS.rule
    ctx.fillRect(0, top - 1, w, 1)
  }
  const last = beats.at(-1)
  if (last) {
    ctx.fillStyle = INKS.now
    ctx.fillRect((last.at + 1) * step, 0, 1, h)
  }
}

function drawLane(ctx: CanvasRenderingContext2D, lane: Lane, beats: Beat[], top: number, high: number, step: number) {
  if (lane.draw === 'mark') {
    ctx.fillStyle = INKS[lane.ink ?? 'plain']
    for (const beat of beats) if (lane.of(beat)) ctx.fillRect(beat.at * step, top, 3, high)
    return
  }
  if (lane.draw === 'bar') {
    ctx.fillStyle = INKS[lane.ink ?? 'plain']
    let from: number | undefined
    beats.forEach((beat, i) => {
      if (lane.of(beat)) from ??= beat.at
      if (from === undefined || (lane.of(beat) && i < beats.length - 1)) return
      ctx.fillRect(from * step, top + high * 0.2, (beat.at - from + Number(lane.of(beat))) * step, high * 0.6)
      from = undefined
    })
    return
  }
  if (lane.draw === 'notes') {
    const yOf = (key: number) => top + high * (1 - (key - lane.from) / (lane.to - lane.from))
    ctx.fillStyle = INKS.tune
    for (const beat of beats) {
      for (const { key, after, seconds, tune } of lane.of(beat)) {
        if (tune) ctx.fillRect((beat.at + after) * step, yOf(key) - 3, seconds * step - 2, 6)
      }
    }
    const kills = beats
      .map((beat) => ({ at: beat.at, notes: lane.of(beat).filter((note) => !note.tune) }))
      .filter(({ notes }) => notes.length)
    for (const [i, beat] of kills.entries()) {
      const next = kills[i + 1]?.at ?? Number.POSITIVE_INFINITY
      for (const { key, after, main, stays } of beat.notes) {
        // The next kill cut this one off.
        if (!stays && beat.at + after >= next) continue
        const y = yOf(key)
        ctx.fillStyle = main ? INKS.good : INKS.plain
        ctx.fillRect((beat.at + after) * step - 1, y - 2, main ? 8 : 4, main ? 4 : 3)
      }
    }
    return
  }
  // A bigger number than the game's own needs more room, and so does a player who flies further than the demo.
  const values = beats.map((beat) => lane.of(beat)).filter((value) => value !== undefined)
  const [from, to] = [Math.min(lane.from, ...values), Math.max(lane.to, ...values)]
  const level = (value: number) => top + high * (1 - (Math.min(to, Math.max(from, value)) - from) / (to - from))
  if (lane.draw === 'steps') {
    ctx.fillStyle = INKS.good
    for (const beat of beats) {
      const value = lane.of(beat)
      if (value !== undefined) ctx.fillRect(beat.at * step - 1, level(value) - 2, 8, 4)
    }
    return
  }
  ctx.strokeStyle = INKS.plain
  ctx.lineWidth = 2
  ctx.lineJoin = 'round'
  ctx.beginPath()
  let gap = true
  for (const beat of beats) {
    const value = lane.of(beat)
    if (value !== undefined) ctx[gap ? 'moveTo' : 'lineTo']((beat.at + 0.5) * step, level(value))
    gap = value === undefined
  }
  ctx.stroke()
}
