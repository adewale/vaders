// A picture with the names of its parts in the margins, joined to them by lines.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Names, Picked } from './game/talk'
import { leaders } from './leaders'
import { spriteId } from './Name'
import type { Look } from './stage'
import { slug } from './slug'

interface PlateProps {
  aside: Names['aside']
  /** Where a name leads. */
  href: (id: string) => string
  pointed?: string
  marked?: string
  onPoint: (id?: string) => void
  onMark: (id?: string) => void
  /** Whether there is room beside the picture. */
  onRoom: (beside: boolean) => void
  children: React.ReactNode
}
interface Room {
  wide: number
  left: number
  top: number
  width: number
  height: number
}
/** Room for the names on each side. Less than this, and they go beneath. */
const SIDE = 172
const MIN = 480 + 2 * SIDE
const REACH = 30

/** A part of a part has no name of its own in a list, so what it belongs to stands in for it. */
export const standIn = (ids: string[], id = '') =>
  ids.filter((own) => id === own || id.startsWith(`${own}-`)).sort((a, b) => b.length - a.length)[0]

type LinkProps = Pick<PlateProps, 'href' | 'marked' | 'onPoint' | 'onMark'> & {
  id: string
  name: string
  state?: 'marked' | 'pointed'
}
/** A name that lights up what it belongs to, and puts a link to it in the address. */
export function NameLink({
  id,
  name,
  state,
  href,
  marked,
  onPoint,
  onMark,
  ...look
}: LinkProps & Pick<React.ComponentProps<'a'>, 'style'> & { 'data-side'?: string }) {
  return (
    <a
      {...look}
      href={href(id)}
      data-on={state}
      aria-current={id === marked ? 'true' : undefined}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
        e.preventDefault()
        onMark(id === marked ? undefined : id)
      }}
      onPointerEnter={(e) => e.pointerType === 'mouse' && onPoint(id)}
      onPointerLeave={() => onPoint()}
      onFocus={(e) => e.target.matches(':focus-visible') && onPoint(id)}
      onBlur={() => onPoint()}
    >
      {name}
    </a>
  )
}

export function Plate({ aside, href, pointed, marked, onPoint, onMark, onRoom, children }: PlateProps) {
  const box = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState<Room>()
  useLayoutEffect(() => {
    const plate = box.current
    const picture = plate?.querySelector('.frame, .shot')
    if (!plate || !picture) return
    const measure = () => {
      const [a, b] = [plate.getBoundingClientRect(), picture.getBoundingClientRect()]
      setRoom({ wide: a.width, left: b.left - a.left, top: b.top - a.top, width: b.width, height: b.height })
    }
    const watch = new ResizeObserver(measure)
    watch.observe(plate)
    watch.observe(picture)
    return () => watch.disconnect()
  }, [])
  const beside = !room || room.wide >= MIN
  // biome-ignore lint/correctness/useExhaustiveDependencies: only the answer matters
  useEffect(() => onRoom(beside), [beside])
  const [width, height] = [room?.width, room?.height]
  // The game tells its names again and again. Only a change is worth the work.
  const told = JSON.stringify(aside)
  const placed = useMemo(
    () => (width && height && beside ? leaders(JSON.parse(told), width, height) : []),
    [told, width, height, beside],
  )
  const listed = aside.map(({ name }) => slug(name))
  const [over, on] = [standIn(listed, pointed), standIn(listed, marked)]
  const state = (id: string) => (id === on ? 'marked' : id === over ? 'pointed' : undefined)
  const link = { href, marked, onPoint, onMark }
  return (
    <div ref={box} className="plate" data-beside={beside} data-lit={!!(over || on)}>
      {children}
      {room && placed.length > 0 && (
        <section className="names" aria-label="Names in this picture">
          <svg aria-hidden="true">
            {placed.map(({ id, side, y, level, to: [x, down], bracket }) => {
              const out = side === 'left' ? -1 : 1
              const from = room.left + (side === 'left' ? 0 : room.width) + out * REACH
              const [ex, ey] = [room.left + x, room.top + down]
              const [top, bottom] = bracket ?? [0, 0]
              // Level at both ends, and slanted only in the margin.
              const bend = room.left + (side === 'left' ? 0 : room.width) + out * 6
              return (
                <g key={id} data-on={state(id)}>
                  <path d={`M${from} ${room.top + y}H${from - out * 8}L${bend} ${room.top + level}H${ex}V${ey}`} />
                  {bracket ? (
                    <path d={`M${ex - out * 6} ${room.top + top}H${ex}V${room.top + bottom}h${-out * 6}`} />
                  ) : (
                    <circle cx={ex} cy={ey} r="2.5" />
                  )}
                </g>
              )
            })}
          </svg>
          {placed.map(({ id, name, side, y }) => (
            <NameLink
              key={id}
              {...link}
              id={id}
              name={name}
              state={state(id)}
              data-side={side}
              style={{
                top: room.top + y,
                ...(side === 'left'
                  ? { right: room.wide - room.left + REACH + 6 }
                  : { left: room.left + room.width + REACH + 6 }),
              }}
            />
          ))}
        </section>
      )}
      {!beside && aside.length > 0 && (
        <section className="names beneath" aria-label="Names in this picture">
          {aside.map(({ name }) => (
            <NameLink key={name} {...link} id={slug(name)} name={name} state={state(slug(name))} />
          ))}
        </section>
      )}
    </div>
  )
}

const TOUCH = window.matchMedia?.('(hover: none)').matches
/** The same thing on its own, in the sprite sheet. */
export const InSheet = ({ of, look }: { of: string; look?: Look }) => (
  <a href={`#${spriteId(of, look)}`}>Open it in Sprites</a>
)

/** What the address links to. */
export function Linked({ marked, of, lost, look }: { marked?: string; of?: string; lost?: string; look?: Look }) {
  if (!marked)
    return (
      <>
        There is nothing here called <strong>{lost?.replace(/-/g, ' ')}</strong>
      </>
    )
  return (
    <>
      <strong>{marked}</strong>. {of ? <InSheet of={of} look={look} /> : 'The address links to it.'}
    </>
  )
}
/** One line under a picture: how to name things in it, or what was picked. */
export function Caption({ picked, look }: { picked?: Picked; look?: Look }) {
  return (
    <p className="caption">
      {picked ? (
        <>
          <strong>{picked.name}</strong>. {picked.of && <InSheet of={picked.of} look={look} />}
        </>
      ) : TOUCH ? (
        'Tap anything for its name and a link.'
      ) : (
        'Point at anything for its name. Click for a link.'
      )}
    </p>
  )
}

/** A screen can take a moment to show what a link points to. After that, say it is not there. */
export function useLost(mark: string | undefined, names: Names | undefined) {
  const missing = !!mark && !!names && !names.marked
  const [late, setLate] = useState(false)
  useEffect(() => {
    setLate(false)
    if (!missing) return
    const wait = setTimeout(() => setLate(true), 1500)
    return () => clearTimeout(wait)
  }, [missing])
  return missing && late ? mark : undefined
}
