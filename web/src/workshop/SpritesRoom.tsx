// The sprite sheet: everything the game draws, on one ground and to one scale, with
// whatever is picked out taken apart beside it.
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { framesOf } from './frames'
import type { Graphic, Section } from './graphics'
import { caption, lookName } from './looks'
import { Name, pictureId, visit } from './Name'
import { ArtReady, Picture, reduced } from './Picture'
import { cells, prizes } from './rules'
import { slug } from './slug'
import { SOUNDS } from './sounds'
import type { Look, View } from './stage'

export interface Open {
  graphic: Graphic
  /** One version of it. Otherwise the one in the style of the sheet. */
  view?: View
  /** Held at this one of its frames, from 1. */
  frame?: number
}
/** A sprite that a style doesn't have is shown in one that does, so the sheet is always whole. */
export const viewIn = ({ views }: Graphic, look: Look) => views.find((v) => v.look === look) ?? views[0]

// ─── The Sheet ───────────────────────────────────────────────────────────────

const UNIT = 40 // Pixels of the game. Most sprites are two of these wide.
/** As many units as fit, in sixes, with sprites about this many times their size in the game. */
const SCALE = 1.6
function layOut(width: number) {
  const units = Math.max(6, 6 * Math.round(width / (6 * UNIT * SCALE)))
  return { units, scale: width / (units * UNIT) }
}
interface CellProps {
  graphic: Graphic
  look: Look
  on: boolean
  units: number
  scale: number
}
function Cell({ graphic, look, on, units, scale }: CellProps) {
  const { id, name, shape } = graphic
  const view = viewIn(graphic, look)
  // A whole screen says more than a sprite, but can't be shown at the same scale.
  const scene = !!shape || view.width > 400
  const span =
    shape === 'strip'
      ? units
      : shape === 'portrait'
        ? units / (units > 6 ? 4 : 2)
        : scene
          ? units / (units > 6 || shape ? 3 : 1)
          : Math.min(units, Math.ceil(view.width / UNIT))
  return (
    <a
      id={id}
      href={`#${id}`}
      className="cell"
      data-place={id}
      data-scene={scene || undefined}
      aria-current={on ? 'true' : undefined}
      style={{ gridColumn: `span ${span}` }}
      onClick={(e) => visit(e, id)}
    >
      <span
        className={`art ${view.look}`}
        data-other={view.look !== look || undefined}
        style={scene ? undefined : { width: view.width * scale }}
      >
        <Picture view={view} label="" />
      </span>
      <span className="called">
        {name}
        {view.look !== look && <small>Not in {lookName(look)}</small>}
      </span>
    </a>
  )
}

interface SpritesProps {
  sections: Section[]
  /** The style the sheet is drawn in. */
  look: Look
  open?: Open
  onOpen: (open?: Open) => void
  /** Without the picked sprite beside it. */
  plain?: boolean
}
const WIDE = window.matchMedia?.('(min-width: 1000px)')

export function Sprites({ sections, look, open, onOpen, plain }: SpritesProps) {
  const sheet = useRef<HTMLDivElement>(null)
  const [{ units, scale }, setSize] = useState(() => layOut(840))
  useLayoutEffect(() => {
    const element = sheet.current
    if (!element) return
    const size = new ResizeObserver(() => setSize(layOut(element.clientWidth)))
    size.observe(element)
    return () => size.disconnect()
  }, [])
  const [wide, setWide] = useState(WIDE?.matches ?? true)
  useEffect(() => {
    const change = () => setWide(WIDE?.matches ?? true)
    WIDE?.addEventListener('change', change)
    return () => WIDE?.removeEventListener('change', change)
  }, [])
  const [large, setLarge] = useState(false)
  const beside = wide && !plain
  const shown = open ?? (beside && sections.length ? { graphic: sections[0].list[0] } : undefined)
  const details = shown && <Details open={shown} look={look} onOpen={onOpen} />

  return (
    <div className="sprites" data-beside={beside}>
      <div className="sheet" data-look={look} style={{ '--units': units } as React.CSSProperties}>
        {sections.map(({ id, title, list }, i) => (
          <section key={id} id={id}>
            <h2>
              <Name id={id}>{title}</Name>
            </h2>
            <div className="cells" ref={i ? undefined : sheet}>
              {list.map((graphic) => (
                <Cell
                  key={graphic.id}
                  graphic={graphic}
                  look={look}
                  on={graphic === shown?.graphic}
                  units={units}
                  scale={scale}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
      {beside && shown && (
        <aside className="details" aria-label={shown.graphic.name}>
          {!large && details}
          <button type="button" className="larger" onClick={() => setLarge(true)}>
            Larger
          </button>
        </aside>
      )}
      {shown && (large || (!beside && open)) && (
        <Large
          onClose={() => {
            setLarge(false)
            if (!beside) onOpen(undefined)
          }}
        >
          {details}
        </Large>
      )}
    </div>
  )
}

function Large({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current?.showModal(), [])
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape already closes a dialog
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && dialog.current?.close()}
      aria-labelledby="details-name"
    >
      <div className="details">
        {children}
        <button type="button" id="viewer-close" className="larger" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </div>
    </dialog>
  )
}

// ─── One Sprite, Taken Apart ─────────────────────────────────────────────────

const PRIZES = new Map(prizes().map((prize) => [prize.picture, prize]))
const HEARD = new Map(SOUNDS.flatMap((group) => group.list).map((sound) => [sound.id, sound]))

/** What else the workshop knows about it. */
function Facts({ graphic, frames }: { graphic: Graphic; frames: number }) {
  const prize = PRIZES.get(graphic.id)
  const size = cells(graphic.id)
  const sounds = (graphic.sounds ?? []).map((id) => HEARD.get(id)!)
  return (
    <dl className="facts">
      {size && (
        <div>
          <dt>Size</dt>
          <dd>{size}</dd>
        </div>
      )}
      {frames > 1 && (
        <div>
          <dt>Frames</dt>
          <dd>{frames}</dd>
        </div>
      )}
      {prize && (
        <div>
          <dt>Points</dt>
          <dd>
            <a href={`#points-${slug(prize.name)}`}>{prize.points}</a>
          </dd>
        </div>
      )}
      {sounds.length > 0 && (
        <div>
          <dt>{sounds.length > 1 ? 'Sounds' : 'Sound'}</dt>
          <dd>
            {sounds.map(({ id, name }) => (
              <a key={id} href={`#sound-${id}`}>
                {name}
              </a>
            ))}
          </dd>
        </div>
      )}
      {graphic.wave && (
        <div>
          <dt>In play</dt>
          <dd>
            <a href={graphic.wave === 5 ? '#play' : `#play?wave=${graphic.wave}`}>Wave {graphic.wave}</a>
          </dd>
        </div>
      )}
    </dl>
  )
}

/** The link to what is shown, ready to paste. */
function CopyLink({ to }: { to: string }) {
  const [copied, setCopied] = useState('')
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard?.writeText(new URL(to, location.href).href).then(
          () => setCopied(to),
          () => setCopied('no'),
        )
      }}
    >
      {copied === to ? 'Copied' : copied === 'no' ? 'The browser said no' : 'Copy link'}
    </button>
  )
}

/** Enough frames to see how it moves, spread over all of them. */
const spread = (all: number[], most: number) =>
  all.length <= most ? all : Array.from({ length: most }, (_, i) => all[Math.floor((i * all.length) / most)])

function Details({ open, look, onOpen }: { open: Open; look: Look; onOpen: (open: Open) => void }) {
  const { graphic, frame } = open
  const view = open.view ?? viewIn(graphic, look)
  const ready = useContext(ArtReady)
  const [frames, setFrames] = useState<{ of: View; ticks: number[] }>()
  useEffect(() => {
    if (!ready) return
    // The picture itself comes first.
    const soon = setTimeout(() => setFrames({ of: view, ticks: framesOf(view) }), 60)
    return () => clearTimeout(soon)
  }, [view, ready])
  const all = frames?.of === view ? frames.ticks : []
  /** A film is numbered tick by tick, and anything else by its different pictures. */
  const few = !view.loop && all.length > 1
  // Frames of something wide need the room to be told apart.
  const most = view.width > view.height * 3 ? 6 : 12
  const count = view.loop ?? (few ? all.length : undefined)
  const tickOf = (n: number) => (few ? all[(n - 1) % all.length] : n - 1)
  const held = frame === undefined ? undefined : tickOf(frame)
  const setFrame = (to?: number) => onOpen({ graphic, view: open.view, frame: to })
  const start = few ? 1 : (view.pose ?? 0) + 1
  const number = (tick: number) => (few ? all.indexOf(tick) : tick) + 1
  const step = (by: number) => {
    const to = (frame ?? start) + by
    setFrame(count ? ((to - 1 + count) % count) + 1 : Math.max(1, to))
  }
  // Someone who asked for less motion gets a still picture, and can press Play.
  const [play, setPlay] = useState(false)
  const still = view.still || (held === undefined && reduced() && !play)
  const id = open.view || frame ? pictureId(graphic, view) : graphic.id
  const shape = { '--shape': view.width / view.height } as React.CSSProperties
  return (
    <>
      <header>
        <h2 id="details-name">{graphic.name}</h2>
        <CopyLink to={`#${id}${frame ? `?frame=${frame}` : ''}`} />
      </header>
      {graphic.note && <p className="note">{graphic.note}</p>}
      <div className={`big ${view.look} ${graphic.shape ?? ''}`} style={shape}>
        <Picture view={view} tick={held} play={play} label={`${graphic.name}, ${caption(view)}`} />
      </div>
      {!view.still && (
        <div className="steps">
          <button
            type="button"
            onClick={() => {
              setPlay(true)
              setFrame(frame === undefined && !still ? start : undefined)
            }}
          >
            {frame === undefined && !still ? 'Pause' : 'Play'}
          </button>
          <button type="button" aria-label="Back one frame" onClick={() => step(-1)}>
            ‹
          </button>
          <button type="button" aria-label="Forward one frame" onClick={() => step(1)}>
            ›
          </button>
          {frame !== undefined && (
            <span>
              Frame {frame}
              {count ? ` of ${count}` : ''}
            </span>
          )}
        </div>
      )}
      {all.length > 1 && (
        <div className="film" style={{ '--count': Math.min(all.length, most / 2) } as React.CSSProperties}>
          {spread(all, most).map((tick) => (
            <button
              key={tick}
              type="button"
              className={view.look}
              aria-label={`Frame ${number(tick)}`}
              aria-pressed={tick === held}
              onClick={() => setFrame(tick === held ? undefined : number(tick))}
            >
              <Picture view={view} tick={tick} label="" />
              <small>{number(tick)}</small>
            </button>
          ))}
        </div>
      )}
      {graphic.views.length > 1 && (
        <div className="versions">
          {graphic.views.map((v) => (
            <a
              key={caption(v)}
              id={pictureId(graphic, v)}
              href={`#${pictureId(graphic, v)}`}
              aria-current={v === view ? 'true' : undefined}
              onClick={(e) => visit(e, pictureId(graphic, v))}
            >
              <span className={`art ${v.look}`}>
                <Picture view={v} label="" />
              </span>
              <span className="called">
                {lookName(v.look)}
                {v.label && <small>{v.label}</small>}
              </span>
            </a>
          ))}
        </div>
      )}
      <Facts graphic={graphic} frames={count ?? 0} />
    </>
  )
}
