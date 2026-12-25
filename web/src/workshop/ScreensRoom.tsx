import { useEffect, useMemo, useRef, useState } from 'react'
import { Frame } from './Frame'
import { ALL_SCREENS as ALL, type Device, DEVICES, type GameScreen, SCREENS } from './game/screens'
import type { Names, Plan } from './game/talk'
import { lookName, LOOKS } from './looks'
import { Pick, Tick } from './Pick'
import { type Box, type Part, partAt } from './game/parts'
import { type Board, terminalParts } from './game/terminalParts'
import { Caption, Linked, NameLink, Plate, standIn, useLost } from './Plate'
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
  /** What is pointed at, in a picture or by its name, and the style whose picture the mouse is over. */
  const [point, setPoint] = useState<string>()
  const [over, setOver] = useState<Look>()
  const [told, setTold] = useState<{ id: string; names: Partial<Record<Look, string[]>> }>()
  // biome-ignore lint/correctness/useExhaustiveDependencies: another screen has other things to point at
  useEffect(() => setPoint(undefined), [screen, choice.style, device])
  /** A picture, not the running game. */
  const still = choice.style === 'terminal'
  const looks = choice.style === 'all' ? LOOKS.map((l) => l.look) : [choice.style]
  const shared = `${screen.id} ${device}`
  /** One list for all three pictures. Each name lights up wherever there is such a thing. */
  const together =
    told?.id === shared ? [...new Map(looks.flatMap((l) => told.names[l] ?? []).map((n) => [slug(n), n]))] : []
  const ids = together.map(([id]) => id)
  const [pointed, marked] = [standIn(ids, point), standIn(ids, choice.mark)]
  // Said above the picture, because under it can be past the end of the window.
  const [said, setSaid] = useState<Said>()
  const spoken = said?.mark === choice.mark ? said : undefined
  const found = looks.length > 1 ? together.find(([id]) => id === choice.mark)?.[1] : spoken?.marked
  const linked = !!choice.mark && !!(found || spoken?.lost)
  const marking: Omit<Marking, 'over' | 'onAside'> = {
    names: choice.names,
    mark: choice.mark,
    alone: choice.style !== 'all',
    href: (mark) => screenAddress({ ...choice, mark }),
    onMark: (mark) => set({ mark }),
    point,
    onPoint: setPoint,
    onSaid: setSaid,
  }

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
            {/* On a page too narrow for the list, the title opens it. */}
            <div className="title">
              <h2>{screen.name}</h2>
              <select
                aria-label="Screen"
                value={screen.id}
                onChange={(e) => go(ALL.find((s) => s.id === e.target.value)!)}
              >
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
            </div>
            <p>{linked ? <Linked marked={found} lost={choice.mark} /> : screen.note}</p>
          </div>
          <span className="turn">
            <button type="button" disabled={!at} onClick={() => go(ALL[at - 1])}>
              <span>Previous</span>
            </button>
            <button type="button" disabled={at === ALL.length - 1} onClick={() => go(ALL[at + 1])}>
              <span>Next</span>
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
          <div className="settings">
            {/* The terminal has none of these, but nothing should move when it is chosen. */}
            <Pick
              legend="Device"
              shown={false}
              disabled={still}
              value={device}
              options={(Object.keys(DEVICES) as Device[]).map((id) => [id, DEVICES[id].name] as const)}
              onPick={(value) => (screen.device ? setOther({ id: screen.id, device: value }) : set({ device: value }))}
            />
            <Tick name="Show names" on={choice.names} onChange={(names) => set({ names, mark: undefined })} />
            <Tick name="Less motion" disabled={still} on={choice.calm} onChange={(calm) => set({ calm })} />
            <button type="button" disabled={still} onClick={() => setAgain(again + 1)}>
              Show again
            </button>
          </div>
        </div>
        <div className="frames" data-count={looks.length} data-device={device}>
          {looks.map((look) => {
            const own = {
              ...marking,
              over: over === look,
              point: over === look ? point : (pointed ?? point),
              onAside: (names: string[]) =>
                setTold((was) => ({
                  id: shared,
                  names: { ...(was?.id === shared ? was.names : undefined), [look]: names },
                })),
            }
            return (
              <figure
                key={look}
                data-look={look}
                onPointerEnter={(e) => e.pointerType === 'mouse' && setOver(look)}
                onPointerLeave={() => {
                  setOver(undefined)
                  setPoint(undefined)
                }}
              >
                {looks.length > 1 && (
                  <figcaption>
                    <strong>{lookName(look)}</strong>
                    <button type="button" onClick={() => set({ style: look })}>
                      Show larger
                    </button>
                  </figcaption>
                )}
                {look === 'terminal' ? (
                  <Terminal screen={screen} {...own} />
                ) : (
                  <Opened
                    run={`${screen.id} ${device} ${choice.calm} ${again} ${look}`}
                    look={look}
                    screen={screen.id}
                    name={screen.name}
                    device={device}
                    calm={choice.calm}
                    {...own}
                  />
                )}
              </figure>
            )
          })}
          {choice.names && looks.length > 1 && (
            <section className="names beneath" aria-label="Names in these pictures">
              {together.map(([id, name]) => (
                <NameLink
                  key={id}
                  {...marking}
                  marked={choice.mark}
                  id={id}
                  name={name}
                  state={id === marked ? 'marked' : id === pointed ? 'pointed' : undefined}
                />
              ))}
              <Caption />
            </section>
          )}
        </div>
      </div>
    </section>
  )
}

/** What a link asks for, with its name, or that it is not here. */
interface Said {
  mark: string
  marked?: string
  lost?: string
}
interface Marking {
  names: boolean
  mark?: string
  /** One picture has room for names in its margins. Three do not. */
  alone: boolean
  href: (mark: string) => string
  onMark: (mark?: string) => void
  point?: string
  onPoint: (id?: string) => void
  onSaid: (said?: Said) => void
  /** The mouse is over this picture. */
  over: boolean
  /** What would be in its margins, for a list it shares with others. */
  onAside: (names: string[]) => void
}
type OpenedProps = Omit<Plan, 'match'> & Marking & { run: string; name: string }

function Opened({ run, name, look, screen, device, calm, ...marking }: OpenedProps) {
  const { names, mark, alone, href, onMark, point, onPoint, onSaid, over, onAside } = marking
  const plan = useMemo((): Plan => ({ look, device, calm, screen }), [look, device, calm, screen])
  const [seen, setSeen] = useState<{ run: string; names: Names }>()
  const found = seen?.run === run ? seen.names : undefined
  const [beside, setBeside] = useState(true)
  const margins = names && alone && beside
  // Three pictures share one list, so only the one under the mouse needs a name on it.
  const quiet = !alone && !over
  const knobs = useMemo(() => ({ names, mark, point, margins, quiet }), [names, mark, point, margins, quiet])
  const pointed = found?.pointed && slug(found.pointed)
  // Pointing in one of three pictures points in all of them.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only what is pointed at counts
  useEffect(() => {
    if (!alone && over) onPoint(pointed)
  }, [alone, over, pointed])
  const picture = (
    <Frame
      run={run}
      plan={plan}
      knobs={knobs}
      onMarked={onMark}
      onNames={(fresh) => {
        setSeen({ run, names: fresh })
        onAside(fresh.aside.map((part) => part.name))
      }}
      label={`${name}, ${lookName(look)}`}
    />
  )
  useSaid(mark, found?.marked, useLost(mark, found), onSaid)
  if (!names || !alone) return picture
  return (
    <>
      <Plate
        aside={found?.aside ?? []}
        href={href}
        pointed={point ?? pointed}
        marked={mark}
        onPoint={onPoint}
        onMark={onMark}
        onRoom={setBeside}
      >
        {picture}
      </Plate>
      <Caption />
    </>
  )
}

function useSaid(
  mark: string | undefined,
  marked: string | undefined,
  lost: string | undefined,
  tell: Marking['onSaid'],
) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: only news is worth telling
  useEffect(() => tell(mark && (marked || lost) ? { mark, marked, lost } : undefined), [mark, marked, lost])
}

const NO_ROWS: string[] = []
interface Shot {
  rows: string[]
  runs: Parameters<typeof drawCells>[2]
}
/** A picture of the terminal game, taken by `bun run capture:terminal`. */
function Terminal({
  screen,
  names,
  alone,
  mark,
  href,
  onMark,
  point,
  onPoint,
  onSaid,
  over,
  onAside,
}: Marking & { screen: GameScreen }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)
  const [shot, setShot] = useState<Shot & { of: string; palette: string[] }>()
  const [beside, setBeside] = useState(true)
  // Where the light was, while it goes out.
  const kept = useRef<Box>([0, 0, 0, 0])
  const { browserOnly } = screen
  useEffect(() => {
    if (browserOnly) return
    let gone = false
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
  const { things, marks } = useMemo((): Board => {
    if (!names || !rows.length) return { things: [], marks: [] }
    const start = screen.state?.()
    return terminalParts(rows, start && (screen.after?.(start) ?? start))
  }, [names, rows, screen])
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the names count
  useEffect(() => onAside(things.filter((t) => t.aside).map((t) => t.name)), [things])
  const framed = names && alone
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
  const [across, down] = [rows[0]?.length || 1, rows.length || 1]
  const find = (id?: string): Part | undefined => {
    if (!id) return undefined
    // Links from before these screens had names count its lines.
    const nth = Number(/^line-(\d+)$/.exec(id)?.[1])
    if (nth) return nth > rows.length ? undefined : { name: `Line ${nth}`, box: [0, nth - 1, across, 1] }
    return things.find((t) => slug(t.name) === id)
  }
  const [pointed, marked] = [find(point), find(mark)]
  useSaid(mark, marked?.name, rows.length && !marked ? mark : undefined, onSaid)
  if (browserOnly || failed) return <p className="nowhere">{browserOnly ?? 'The picture did not load.'}</p>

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
    const thing = partAt(things, ((e.clientX - left) / width) * across, ((e.clientY - top) / height) * down)
    return thing && slug(thing.name)
  }
  const inMargin = !!lit?.aside && alone && beside
  const picture = (
    <div className="shot">
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the names beside it are links */}
      <canvas
        ref={canvas}
        role="img"
        aria-label={`${screen.name}, Terminal`}
        data-named={names}
        onClick={(e) => {
          const id = under(e)
          if (names) onMark(id === mark ? undefined : id)
        }}
        onPointerMove={(e) => names && e.pointerType === 'mouse' && onPoint(under(e))}
        onPointerLeave={() => onPoint(undefined)}
      />
      <i style={place(kept.current)} data-on={!lit ? undefined : lit === marked ? 'marked' : 'pointed'} />
      {marks.map(({ text, x, y }) => (
        <span
          key={`${text} ${x} ${y}`}
          aria-hidden="true"
          data-dim={!!lit}
          style={{ left: `${(100 * x) / across}%`, top: `${(100 * y) / down}%` }}
        >
          {text}
        </span>
      ))}
      {lit && !inMargin && (alone || over) && (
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
  if (!framed) return picture
  const aside = things
    .filter((t) => t.aside)
    .map(({ name, box: [x, y, w, h] }) => ({ name, box: [x / across, y / down, w / across, h / down] as Box }))
  return (
    <>
      <Plate
        aside={aside}
        href={href}
        pointed={point}
        marked={mark}
        onPoint={onPoint}
        onMark={onMark}
        onRoom={setBeside}
      >
        {picture}
      </Plate>
      <Caption />
    </>
  )
}
