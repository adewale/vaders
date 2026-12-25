// A picture with the names of its parts in the margins, joined to them by lines.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Names } from './game/talk'
import { leaders } from './leaders'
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
  /** A part of a part has no name in the margin, so what it belongs to stands in for it. */
  const standIn = (id?: string) =>
    aside
      .map(({ name }) => slug(name))
      .filter((own) => id === own || id?.startsWith(`${own}-`))
      .sort((a, b) => b.length - a.length)[0]
  const [over, on] = [standIn(pointed), standIn(marked)]
  const state = (id: string) => (id === on ? 'marked' : id === over ? 'pointed' : undefined)
  const link = (id: string, name: string) => ({
    href: href(id),
    'data-on': state(id),
    'aria-current': id === marked ? ('true' as const) : undefined,
    children: name,
    onClick: (e: React.MouseEvent) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      e.preventDefault()
      onMark(id === marked ? undefined : id)
    },
    onPointerEnter: (e: React.PointerEvent) => e.pointerType === 'mouse' && onPoint(id),
    onPointerLeave: () => onPoint(),
    onFocus: (e: React.FocusEvent) => e.target.matches(':focus-visible') && onPoint(id),
    onBlur: () => onPoint(),
  })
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
            <a
              key={id}
              {...link(id, name)}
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
            <a key={name} {...link(slug(name), name)} />
          ))}
        </section>
      )}
    </div>
  )
}

const TOUCH = window.matchMedia?.('(hover: none)').matches
/** One line under a picture: how to name things in it, or what the address now links to. */
export function Caption({
  marked,
  pointed,
  lost,
  what = 'anything',
}: {
  marked?: string
  pointed?: string
  /** The id a link asked for, when nothing here goes by it. */
  lost?: string
  what?: string
}) {
  const wanted = lost?.replace(/-/g, ' ')
  if (pointed && pointed !== marked) return <p className="caption">{pointed}</p>
  if (marked || wanted) {
    return (
      <p className="caption">
        {marked ? 'The address links to ' : 'There is nothing here called '}
        <strong>{marked ?? wanted}</strong>
      </p>
    )
  }
  return (
    <p className="caption">
      {TOUCH ? `Tap ${what} for its name and a link.` : `Point at ${what} for its name. Click for a link.`}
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
