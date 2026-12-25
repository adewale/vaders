// Where the names beside a picture go, and the way each line takes to the thing it names.
import type { Names } from './game/talk'
import { slug } from './slug'

type Aside = Names['aside'][number]
type Side = 'left' | 'right'
export const LINE = 18
/** A name in the margin wraps at about this many letters. */
const LETTERS = 19
const tall = (name: string) => Math.ceil(name.length / LETTERS) * LINE + 8

export interface Leader {
  id: string
  name: string
  side: Side
  /** The middle of the name. */
  y: number
  /** The height the line comes in at, and the point it ends in. */
  level: number
  to: [x: number, y: number]
  /** A thing made of other named things gets a bracket along its side, from here to here. */
  bracket?: [top: number, bottom: number]
}
interface Thing extends Aside {
  left: number
  top: number
  right: number
  bottom: number
  /** Fills the picture. */
  all: boolean
  group: boolean
}
type Way = Omit<Leader, 'id' | 'name' | 'y'> & { cost: number }

const holds = (a: Thing, b: Thing) =>
  a !== b && a.left <= b.left + 2 && a.top <= b.top + 2 && a.right >= b.right - 2 && a.bottom >= b.bottom - 2

/** Every way worth trying, cheapest first by its own shape. */
function ways(t: Thing, width: number, height: number): Way[] {
  const list: Way[] = []
  const middle = (t.left + t.right) / 2
  for (const side of ['left', 'right'] as const) {
    const out = side === 'left' ? -1 : 1
    const start = side === 'left' ? 0 : width
    const far = (x: number) => (6 * Math.abs(x - start)) / width
    if (t.all) {
      const level = 22 + (t.bottom - t.top) * 0.03
      list.push({ side, level, to: [start - out * 22, level], cost: 0 })
      continue
    }
    const edge = side === 'left' ? t.left : t.right
    const x = Math.max(4, Math.min(width - 4, edge + out * (t.group ? 9 : 6)))
    const high = t.bottom - t.top
    const heights = t.group ? [0.12, 0.3, 0.5, 0.7, 0.88] : high > 40 ? [0.5, 0.25, 0.75] : [0.5]
    for (const [i, part] of heights.entries()) {
      const level = t.top + high * part
      const bracket: Leader['bracket'] = t.group ? [t.top, t.bottom] : undefined
      list.push({ side, level, to: [x, level], bracket, cost: far(x) + i * 0.2 })
    }
    if (t.group) continue
    for (const [level, end] of [
      [t.top - 9, t.top - 2],
      // Between the last thing and the edge of the picture, if there is any room.
      [Math.max(t.bottom + 4, Math.min(t.bottom + 9, height - 4)), t.bottom + 2],
      [t.top - 16, t.top - 2],
      [t.bottom + 16, t.bottom + 2],
    ]) {
      list.push({ side, level, to: [middle, end], cost: far(middle) + 1.6 })
    }
  }
  return list
}

const NEAR = 9
function trouble(t: Thing, way: Way, things: Thing[], taken: Map<Thing, Way>, width: number, height: number) {
  let sum = way.cost
  if (way.level < 3 || way.level > height - 3) sum += 20
  const reach = (w: Way): [number, number] => (w.side === 'left' ? [0, w.to[0]] : [w.to[0], width])
  const [from, to] = reach(way)
  for (const other of things) {
    if (other === t || other.all || holds(other, t)) continue
    const meets = from < other.right && to > other.left && way.level > other.top - 2 && way.level < other.bottom + 2
    if (meets) sum += other.group ? 7 : 30
    // The last bit, up or down to the thing.
    const [high, low] = [Math.min(way.level, way.to[1]), Math.max(way.level, way.to[1])]
    const falls =
      low > high && way.to[0] > other.left && way.to[0] < other.right && low > other.top && high < other.bottom
    if (falls && !other.group) sum += 30
  }
  let load = tall(t.name)
  for (const [other, w] of taken) {
    if (other === t) continue
    if (w.side === way.side) load += tall(other.name)
    // Things in a column keep their names in one.
    else if (Math.abs(other.left - t.left) < 12 && Math.abs(other.right - t.right) < 12) sum += 1
    const [a, b] = reach(w)
    if (a < to && b > from && Math.abs(w.level - way.level) < NEAR) sum += 12
    // Across the last bit of another line, or a bracket.
    const crosses = (one: Way, [near, far]: [number, number], level: number) => {
      const [top, bottom] = one.bracket ?? [Math.min(one.level, one.to[1]), Math.max(one.level, one.to[1])]
      return one.to[0] > near && one.to[0] < far && level > top - 2 && level < bottom + 2
    }
    if (crosses(w, [from, to], way.level)) sum += w.bracket ? 1 : 8
    if (crosses(way, [a, b], w.level)) sum += way.bracket ? 1 : 8
    if (Math.hypot(w.to[0] - way.to[0], w.to[1] - way.to[1]) < 16) sum += 8
  }
  return sum + Math.max(0, load - height) / 6 + load / height
}

/** Each takes the best way past the others, until nobody wants to move. */
function settle(things: Thing[], width: number, height: number) {
  const taken = new Map<Thing, Way>()
  const choices = new Map(things.map((t) => [t, ways(t, width, height)]))
  for (let round = 0; round < 6; round++) {
    let moved = false
    for (const t of things) {
      const was = taken.get(t)
      let best = was
      let least = was ? trouble(t, was, things, taken, width, height) - 0.01 : Number.POSITIVE_INFINITY
      for (const way of choices.get(t)!) {
        const cost = trouble(t, way, things, taken, width, height)
        if (cost < least) [best, least] = [way, cost]
      }
      if (best && best !== was) {
        taken.set(t, best)
        moved = true
      }
    }
    if (!moved) break
  }
  return taken
}

/** No line runs through another named thing if there is a way round, and names never touch. */
export function leaders(aside: Aside[], width: number, height: number): Leader[] {
  const things = aside
    // A page can be longer than its window.
    .filter(({ box: [, y, , h] }) => y + h / 2 > 0 && y + h / 2 < 1)
    .map((part): Thing => {
      const [x, y, w, h] = part.box
      const [left, right] = [Math.max(0, x * width), Math.min(width, (x + w) * width)]
      const [top, bottom] = [Math.max(0, y * height), Math.min(height, (y + h) * height)]
      return { ...part, left, right, top, bottom, all: w * h > 0.85, group: false }
    })
    .sort((a, b) => a.top + a.bottom - b.top - b.bottom)
  for (const t of things) t.group = !t.all && things.filter((other) => holds(t, other)).length > 1
  // Whoever goes first shapes the rest, so let a few orders try and keep the calmest.
  let taken = new Map<Thing, Way>()
  let calmest = Number.POSITIVE_INFINITY
  for (let first = 0; first < Math.min(12, 2 * things.length); first++) {
    const turn = [...things.slice(first % things.length), ...things.slice(0, first % things.length)]
    const tried = settle(first % 2 ? turn.reverse() : turn, width, height)
    const total = [...tried].reduce((sum, [t, way]) => sum + trouble(t, way, things, tried, width, height), 0)
    if (total < calmest) [taken, calmest] = [tried, total]
  }
  const all = [...taken].map(
    ([{ name }, { cost: _, ...way }]): Leader => ({ id: slug(name), name, y: way.level, ...way }),
  )
  for (const side of ['left', 'right']) {
    const list = all.filter((one) => one.side === side).sort((a, b) => a.level - b.level)
    let floor = 0
    for (const one of list) {
      one.y = Math.max(one.y, floor + tall(one.name) / 2)
      floor = one.y + tall(one.name) / 2
    }
    // Back up from the bottom, if they ran past it.
    let ceiling = Math.max(
      height,
      list.reduce((sum, { name }) => sum + tall(name), 0),
    )
    for (const one of [...list].reverse()) {
      one.y = Math.min(one.y, ceiling - tall(one.name) / 2)
      ceiling = one.y - tall(one.name) / 2
    }
  }
  // From top to bottom, for whoever goes through them with a key.
  return all.sort((a, b) => a.side.localeCompare(b.side) || a.y - b.y)
}
