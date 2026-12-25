import { useEffect, useMemo, useRef, useState } from 'react'
import { Frame } from './Frame'
import { ALL_SCREENS as ALL, type Device, DEVICES, type GameScreen, SCREENS } from './game/screens'
import type { Names, Plan } from './game/talk'
import { lookName, LOOKS } from './looks'
import { Pick, Tick } from './Pick'
import { type Box, type Edge, matchParts, type Part, partAt, ranks } from './game/parts'
import { Caption, Plate, useLost } from './Plate'
import { screenAddress } from './address'
import { slug } from './slug'
import { drawCells, type Look } from './stage'

export interface ScreenChoice {
  id: string
  style: Look | 'all'
  /** Kept from screen to screen. Some screens only exist on one device, and overrule it. */
  device: Device
  calm: boolean
  names: boolean
  /** The part of the screen a link points to. */
  mark?: string
}
export const FIRST_SCREEN: ScreenChoice = {
  id: 'main-menu',
  style: 'cel',
  device: 'desktop',
  calm: false,
  names: true,
}

interface ScreensProps {
  choice: ScreenChoice
  onChoice: (choice: ScreenChoice) => void
}

export function Screens({ choice, onChoice }: ScreensProps) {
  const [again, setAgain] = useState(0)
  const at = Math.max(
    0,
    ALL.findIndex((s) => s.id === choice.id),
  )
  const screen = ALL[at]
  const list = useRef<HTMLDivElement>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: the list follows the screen
  useEffect(() => {
    const current = list.current?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (!list.current || !current) return
    const { top, bottom } = current.getBoundingClientRect()
    const box = list.current.getBoundingClientRect()
    if (top < box.top || bottom > box.bottom) list.current.scrollTop += (top + bottom - box.top - box.bottom) / 2
  }, [screen])
  // This screen's own device, until another is picked for it.
  const [other, setOther] = useState<{ id: string; device: Device }>()
  const device = other?.id === screen.id ? other.device : (screen.device ?? choice.device)
  const set = (over: Partial<ScreenChoice>) => onChoice({ ...choice, ...over })
  const go = (to: GameScreen) => {
    setOther(undefined)
    set({ id: to.id, mark: undefined })
  }
  const marking: Marking = {
    names: choice.names,
    mark: choice.mark,
    alone: choice.style !== 'all',
    href: (mark) => screenAddress({ ...choice, mark }),
    onMark: (mark) => set({ mark }),
  }
  const looks = choice.style === 'all' ? LOOKS.map((l) => l.look) : [choice.style]

  return (
    <section className="screens-room">
      <div className="list" ref={list}>
        {SCREENS.map((group) => (
          <div key={group.title}>
            <h3 className="kind">{group.title}</h3>
            {group.list.map((s) => (
              <button key={s.id} type="button" aria-pressed={s === screen} data-screen={s.id} onClick={() => go(s)}>
                {s.name}
              </button>
            ))}
          </div>
        ))}
      </div>
      <div className="stage">
        <header>
          <div>
            <h2>{screen.name}</h2>
            <p>{screen.note}</p>
          </div>
          <label className="menu">
            <span>Screen</span>
            <select value={screen.id} onChange={(e) => go(ALL.find((s) => s.id === e.target.value)!)}>
              {SCREENS.map((group) => (
                <optgroup key={group.title} label={group.title}>
                  {group.list.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <span className="turn">
            <Tick name="Show names" on={choice.names} onChange={(names) => set({ names, mark: undefined })} />
            {choice.style !== 'terminal' && (
              <>
                <Tick name="Less motion" on={choice.calm} onChange={(calm) => set({ calm })} />
                <button type="button" onClick={() => setAgain(again + 1)}>
                  Show again
                </button>
              </>
            )}
            <button type="button" disabled={!at} onClick={() => go(ALL[at - 1])}>
              Previous
            </button>
            <button type="button" disabled={at === ALL.length - 1} onClick={() => go(ALL[at + 1])}>
              Next
            </button>
          </span>
        </header>
        <div className="deck">
          <Pick
            legend="Style"
            shown={false}
            value={choice.style}
            options={[...LOOKS.map(({ look, name }) => [look, name] as const), ['all', 'All']]}
            onPick={(style) => set({ style })}
          />
          {choice.style !== 'terminal' && (
            <>
              <Pick
                legend="Device"
                shown={false}
                value={device}
                options={(Object.keys(DEVICES) as Device[]).map((id) => [id, DEVICES[id].name] as const)}
                onPick={(value) =>
                  screen.device ? setOther({ id: screen.id, device: value }) : set({ device: value })
                }
              />
            </>
          )}
        </div>
        <div className="frames" data-count={looks.length} data-device={device}>
          {looks.map((look) => (
            <figure key={look} data-look={look}>
              {looks.length > 1 && (
                <figcaption>
                  <strong>{lookName(look)}</strong>
                  <button type="button" onClick={() => set({ style: look })}>
                    Show larger
                  </button>
                </figcaption>
              )}
              {look === 'terminal' ? (
                <Terminal screen={screen} {...marking} />
              ) : (
                <Opened
                  run={`${screen.id} ${device} ${choice.calm} ${again} ${look}`}
                  look={look}
                  screen={screen.id}
                  name={screen.name}
                  device={device}
                  calm={choice.calm}
                  {...marking}
                />
              )}
            </figure>
          ))}
        </div>
        {choice.names && looks.length > 1 && <Caption />}
      </div>
    </section>
  )
}

interface Marking {
  names: boolean
  mark?: string
  /** One picture has room for names in its margins. Three do not. */
  alone: boolean
  href: (mark: string) => string
  onMark: (mark?: string) => void
}
type OpenedProps = Omit<Plan, 'match'> & Marking & { run: string; name: string }

function Opened({ run, name, look, screen, device, calm, names, mark, alone, href, onMark }: OpenedProps) {
  const plan = useMemo((): Plan => ({ look, device, calm, screen }), [look, device, calm, screen])
  const [point, setPoint] = useState<string>()
  const [seen, setSeen] = useState<{ run: string; names: Names }>()
  const found = seen?.run === run ? seen.names : undefined
  const [beside, setBeside] = useState(true)
  const margins = names && alone && beside
  const knobs = useMemo(() => ({ names, mark, point, margins }), [names, mark, point, margins])
  const picture = (
    <Frame
      run={run}
      plan={plan}
      knobs={knobs}
      onMarked={onMark}
      onNames={(fresh) => setSeen({ run, names: fresh })}
      label={`${name}, ${lookName(look)}`}
    />
  )
  const lost = useLost(mark, found)
  if (!names || !alone) return picture
  return (
    <>
      <Plate
        aside={found?.aside ?? []}
        href={href}
        pointed={point ?? (found?.pointed && slug(found.pointed))}
        marked={mark}
        onPoint={setPoint}
        onMark={onMark}
        onRoom={setBeside}
      >
        {picture}
      </Plate>
      <Caption marked={found?.marked} lost={lost} />
    </>
  )
}

const NO_ROWS: string[] = []
interface Shot {
  rows: string[]
  runs: Parameters<typeof drawCells>[2]
}
/** What a line of a terminal picture says, without its frame. */
const said = (row: string) =>
  row
    .replace(/[^\p{L}\p{N}\p{P}\p{Z}+|>]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()

type Thing = Omit<Part, 'box'> & { box: Box }
interface Board {
  things: Thing[]
  marks: Edge[]
}
/** The names in a match, in cells of its terminal picture. Other screens are only lines of text. */
function boardOf(screen: GameScreen, rows: string[]): Board | undefined {
  const start = screen.state?.()
  const state = start && (screen.after?.(start) ?? start)
  if (state?.status !== 'playing') return undefined
  const { edges, strays } = ranks(state)
  // The board starts below the score line.
  const things: Thing[] = matchParts(state, { look: 'terminal' }).map(({ box: [x, y, w, h], ...part }) => ({
    ...part,
    box: [x, y + 1, w, h],
  }))
  const drawn = ({ box: [x, y, w] }: Thing) => (rows[y]?.slice(x, x + w).trim().length ?? 0) > 3
  const fleet = things.filter((t) => t.ranked)
  // Something else can be up in front of the match.
  if (fleet.filter(drawn).length < fleet.length / 2) return undefined
  const marks = edges.map((edge) => ({ ...edge, y: edge.y + 1 }))
  for (const { tag, ranked, name, box } of things) {
    // The terminal writes the names of the ships itself.
    if (ranked ? strays.has(name) : tag === name)
      marks.push({ text: tag!, x: box[0] + box[2] / 2, y: box[1] + box[3] + 0.5 })
  }
  const last = rows.length - 1
  const own: [name: string, line: number, like: RegExp, aside?: boolean][] = [
    ['Score line', 0, /\S.*\S/, true],
    ['Score', 0, /SCORE:\d+/],
    ['Wave number', 0, /WAVE:\d+/],
    ['Your lives', 0, /LIVES \S+/],
    // The question before leaving takes this line's place.
    [/^\s*Arrows/.test(rows[last]) ? 'Key hints' : 'Question', last, /\S.*?(?=\s{4}|\s*$)/, true],
  ]
  for (const [name, line, like, aside] of own) {
    const found = like.exec(rows[line])
    if (found) things.push({ name, aside, box: [found.index, line, found[0].length, 1] })
  }
  return { things, marks }
}

/** A picture of the terminal game, taken by `bun run capture:terminal`. */
function Terminal({ screen, names, alone, mark, href, onMark }: Marking & { screen: GameScreen }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)
  const [shot, setShot] = useState<Shot & { of: string; palette: string[] }>()
  const [point, setPoint] = useState<string>()
  const [beside, setBeside] = useState(true)
  // Where the light was, while it goes out.
  const kept = useRef<Box>([0, 0, 0, 0])
  const { browserOnly } = screen
  useEffect(() => {
    if (browserOnly) return
    let gone = false
    setPoint(undefined)
    void import('./terminal.json').then(
      ({ default: { palette, screens } }) => {
        const fresh = screens[screen.id as keyof typeof screens] as Shot | undefined
        if (!gone && fresh) setShot({ ...fresh, palette, of: screen.id })
      },
      () => setFailed(true),
    )
    return () => {
      gone = true
    }
  }, [screen, browserOnly])
  const rows = shot?.of === screen.id ? shot.rows : NO_ROWS
  const board = useMemo(() => (names && rows.length ? boardOf(screen, rows) : undefined), [names, rows, screen])
  const framed = !!board && alone
  // biome-ignore lint/correctness/useExhaustiveDependencies: a frame of names comes with a new canvas
  useEffect(() => {
    const [element, ctx] = [canvas.current, canvas.current?.getContext('2d')]
    if (!shot || !element || !ctx) return
    // Twice the size, so the letters stay sharp.
    element.width = 2 * 8 * shot.rows[0].length
    element.height = 2 * 16 * shot.rows.length
    element.style.aspectRatio = `${element.width} / ${element.height}`
    ctx.scale(2, 2)
    drawCells(ctx, shot.rows, shot.runs, shot.palette)
  }, [shot, framed])
  if (browserOnly || failed) return <p className="nowhere">{browserOnly ?? 'The picture did not load.'}</p>

  const [across, down] = [rows[0]?.length || 1, rows.length || 1]
  const line = (i: number): Thing => {
    const text = said(rows[i])
    return { name: `Line ${i + 1}${text && `: “${text}”`}`, box: [0, i, across, 1] }
  }
  const idOf = ({ name }: Thing) => /^line-\d+/.exec(slug(name))?.[0] ?? slug(name)
  const find = (id?: string) => {
    const nth = /^line-(\d+)$/.exec(id ?? '')
    if (nth) return rows[Number(nth[1]) - 1] === undefined ? undefined : line(Number(nth[1]) - 1)
    return id === undefined ? undefined : board?.things.find((t) => slug(t.name) === id)
  }
  const [pointed, marked] = [find(point), find(mark)]
  const lit = pointed ?? marked
  if (lit) kept.current = lit.box
  const place = ([x, y, w, h]: Box) => ({
    left: `${(100 * x) / across}%`,
    top: `${(100 * y) / down}%`,
    width: `${(100 * w) / across}%`,
    height: `${(100 * h) / down}%`,
  })
  const under = (e: React.MouseEvent) => {
    const { left, top, width, height } = e.currentTarget.getBoundingClientRect()
    const [x, y] = [((e.clientX - left) / width) * across, ((e.clientY - top) / height) * down]
    const row = Math.max(0, Math.min(down - 1, Math.floor(y)))
    if (!board) return idOf(line(row))
    const thing = partAt(board.things, x, y)
    // A line that says something is worth a name too. An empty one is only sky.
    return thing ? idOf(thing) : undefined
  }
  const pick = (id?: string) => onMark(id === mark ? undefined : id)
  const numbered = names && alone && !board
  const inMargin = !!lit?.aside && alone && beside
  const picture = (
    <div className="shot">
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the names beside it are links */}
      <canvas
        ref={canvas}
        role="img"
        aria-label={`${screen.name}, Terminal`}
        onClick={(e) => names && pick(under(e))}
        onPointerMove={(e) => names && e.pointerType === 'mouse' && setPoint(under(e))}
        onPointerLeave={() => setPoint(undefined)}
      />
      <i style={place(kept.current)} data-on={!lit ? undefined : lit === marked ? 'marked' : 'pointed'} />
      {board?.marks.map(({ text, x, y }) => (
        <span
          key={`${text} ${x} ${y}`}
          aria-hidden="true"
          data-dim={!!lit}
          style={{ left: `${(100 * x) / across}%`, top: `${(100 * y) / down}%` }}
        >
          {text}
        </span>
      ))}
      {board && lit && !inMargin && (
        <b
          data-on={lit === marked ? 'marked' : 'pointed'}
          data-under={lit.box[1] < 3}
          style={{
            left: `clamp(80px, ${(100 * (lit.box[0] + lit.box[2] / 2)) / across}%, 100% - 80px)`,
            top: `${(100 * (lit.box[1] + (lit.box[1] < 3 ? lit.box[3] : 0))) / down}%`,
          }}
        >
          {lit.name}
        </b>
      )}
    </div>
  )
  const lost = mark && rows.length && !marked ? mark : undefined
  if (framed) {
    const aside = board.things
      .filter((t) => t.aside)
      .map(({ name, box: [x, y, w, h] }) => ({
        name,
        box: [x / across, y / down, w / across, h / down] as Box,
      }))
    return (
      <>
        <Plate
          aside={aside}
          href={href}
          pointed={point}
          marked={mark}
          onPoint={setPoint}
          onMark={onMark}
          onRoom={setBeside}
        >
          {picture}
        </Plate>
        <Caption marked={marked?.name} lost={lost} />
      </>
    )
  }
  return (
    <>
      <div className="lined" data-names={numbered}>
        {picture}
        {numbered && (
          <section className="names" aria-label="Lines in this picture">
            {rows.map((row, i) => {
              if (!/\p{L}/u.test(row)) return undefined
              const id = `line-${i + 1}`
              return (
                <a
                  key={id}
                  href={href(id)}
                  aria-label={`Line ${i + 1}: ${said(row)}`}
                  aria-current={id === mark ? 'true' : undefined}
                  data-on={id === mark ? 'marked' : id === point ? 'pointed' : undefined}
                  style={{ top: `${(100 * i) / down}%`, height: `${100 / down}%` }}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
                    e.preventDefault()
                    pick(id)
                  }}
                  onPointerEnter={() => setPoint(id)}
                  onPointerLeave={() => setPoint(undefined)}
                >
                  {i + 1}
                </a>
              )
            })}
          </section>
        )}
      </div>
      {names && (alone || lit) && (
        <Caption what="a line" pointed={pointed?.name} marked={marked?.name} lost={alone ? lost : undefined} />
      )}
    </>
  )
}
