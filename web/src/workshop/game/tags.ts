// Draws the names of things over the game.
import type { Box, Part } from './parts'

const GOLD = '#ffeb62'
const INK = '#100e25'
const PALE = '#cdd3fb'

/** How much of one lies over the other. */
const shared = ([ax, ay, aw, ah]: Box, [bx, by, bw, bh]: Box) =>
  Math.max(0, Math.min(ax + aw, bx + bw) - Math.max(ax, bx)) *
  Math.max(0, Math.min(ay + ah, by + bh) - Math.max(ay, by))

/** An alien's seat, a player's number, a shot's column or a × where an alien was. */
const short = (tag = '') => /^×?[A-Z]?\d+$/.test(tag)

export interface Tag {
  part: Part
  box: Box
}

/** Says where each name went, so that it can be clicked too. `scale` is how large the page shows the game. The letters have to be readable there. */
export function drawTags(
  ctx: CanvasRenderingContext2D,
  parts: Part[],
  scale: number,
  marked?: Part,
  pointed?: Part,
): Tag[] {
  const written: Tag[] = []
  let size = 0
  const letters = (px: number) => {
    size = px
    ctx.font = `800 ${px}px "Exo 2", "Liberation Sans", Arial, sans-serif`
  }
  const normal = (scale < 0.5 ? 9 : 12) / scale
  letters(normal)
  ctx.textBaseline = 'middle'
  const [wide, high] = [window.innerWidth, window.innerHeight]
  const place = (text: string, x: number, y: number): Box => {
    const w = ctx.measureText(text).width + size * 0.6
    const h = size * 1.3
    return [Math.max(0, Math.min(wide - w, x)), Math.max(0, Math.min(high - h, y)), w, h]
  }
  const write = (text: string, [left, top, w, h]: Box, ink: string, paper: string) => {
    ctx.fillStyle = paper
    ctx.fillRect(left, top, w, h)
    ctx.fillStyle = ink
    ctx.fillText(text, left + size * 0.3, top + h * 0.54)
  }
  // What a long tag should not cover: the other things with one, and the tags written so far.
  // Aliens and shots move past. If those counted, the tags would jump about.
  const taken = parts
    .filter(({ tag, name, box }) => name === 'Score line' || (tag && !short(tag) && box[2] < wide * 0.9))
    .map((part) => part.box)
  /** Beside the thing where there is room, or else where the tag covers the least. */
  const beside = (text: string, own: Box) => {
    const [x, y, w, h] = own
    const [, , long, tall] = place(text, 0, 0)
    const middle = y + (h - tall) / 2
    const spots: [number, number][] = [
      [x, y - tall],
      [x - long, middle],
      [x + w, middle],
      [x + w - long, y - tall],
      [x + w - long, y + h],
      [x, y + h],
      [x, y],
    ]
    const costs = spots.map(([left, top]) => {
      const spot = place(text, left, top)
      return { spot, cost: taken.reduce((sum, other) => sum + shared(spot, other), 4 * shared(spot, own)) }
    })
    return costs.reduce((best, next) => (next.cost < best.cost - 1 ? next : best))
  }
  const ring = ({ box: [x, y, w, h] }: Part, ink: string, line: number) => {
    ctx.strokeStyle = ink
    ctx.lineWidth = line
    ctx.strokeRect(x, y, w, h)
  }
  const others = parts.filter((part) => part.tag && part !== marked && part !== pointed)
  // A short one sits on the thing itself.
  const ships: Box[] = []
  for (const part of others) {
    const { box, tag = '' } = part
    if (!short(tag)) continue
    // On a phone it would cover the thing it names.
    letters(Math.min(normal, Math.max(box[3] * 0.6, 6.5 / scale)))
    const [, , w] = place(tag, 0, 0)
    const spot = place(tag, box[0] + (box[2] - w) / 2, box[1] + box[3] - size * 0.4)
    if (tag[0] === 'P') {
      // Ships can fly in the same place. Their names still go side by side.
      while (ships.some((other) => shared(spot, other) > 0)) spot[0] += w / 4
      ships.push(spot)
    }
    written.push({ part, box: spot })
    write(tag, spot, PALE, '#100e25cc')
  }
  letters(normal)
  // A long one hangs beside it. What holds other things comes last, and goes round their names.
  const area = ({ box }: Part) => box[2] * box[3]
  for (const part of others.filter(({ tag }) => !short(tag)).sort((a, b) => area(a) - area(b))) {
    const { box, tag = '' } = part
    ring(part, '#cdd3fb99', size / 10)
    const { spot, cost } = beside(tag, box)
    // A phone has no room for them all. The rest show when they are touched.
    if (scale < 0.5 && cost > 0.35 * spot[2] * spot[3]) continue
    taken.push(spot)
    written.push({ part, box: spot })
    write(tag, spot, PALE, '#100e25e6')
  }
  letters((scale < 0.5 ? 10 : 12) / scale)
  for (const part of new Set([marked, pointed])) {
    if (!part) continue
    ring(part, part === marked ? GOLD : '#fffef1', size / 5)
    const { spot } = beside(part.name, part.box)
    written.push({ part, box: spot })
    write(part.name, spot, INK, part === marked ? GOLD : '#fffef1')
  }
  return written
}
