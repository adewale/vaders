// Picks one thing out of the game by dimming the rest, and writes the few letters that stay on.
import type { Part } from './parts'

const GOLD = '#ffeb62'
const INK = '#100e25'
const PAPER = '#fffef1'
const PALE = '#cdd3fb'
const FACE = '"Exo 2", "Liberation Sans", Arial, sans-serif'

export interface Mark {
  text: string
  /** Its middle. */
  x: number
  y: number
}

/** `scale` is how large the page shows the game. The letters have to be readable there. */
export function drawMarks(ctx: CanvasRenderingContext2D, marks: Mark[], scale: number, faint: boolean) {
  const size = (scale < 0.5 ? 9 : 12) / scale
  ctx.save()
  ctx.globalAlpha = faint ? 0.3 : 0.92
  ctx.font = `800 ${size}px ${FACE}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  ctx.lineWidth = size * 0.32
  ctx.strokeStyle = INK
  ctx.fillStyle = PALE
  for (const { text, x, y } of marks) {
    ctx.strokeText(text, x, y)
    ctx.fillText(text, x, y)
  }
  ctx.restore()
}

/** Everything else steps back, as far as `depth`. The edge is soft, so it never reads as a box. */
export function drawSpotlight(
  ctx: CanvasRenderingContext2D,
  { box: [x, y, w, h], lean = 0 }: Pick<Part, 'box' | 'lean'>,
  scale: number,
  depth: number,
) {
  const { innerWidth: wide, innerHeight: high } = window
  // The whole picture has no surroundings.
  if (w * h > wide * high * 0.85) return
  const room = 7 / scale
  ctx.save()
  ctx.fillStyle = `rgb(10 8 32 / ${depth})`
  ctx.fillRect(0, 0, wide, high)
  ctx.globalCompositeOperation = 'destination-out'
  ctx.fillStyle = '#000'
  ctx.shadowColor = '#000'
  ctx.shadowBlur = (12 / scale) * (window.devicePixelRatio || 1)
  // The slant of the thing itself, with round corners from a wide outline.
  const [top, bottom] = [2 * Math.max(0, lean), 2 * Math.max(0, -lean)]
  ctx.beginPath()
  ctx.moveTo(x + top, y)
  ctx.lineTo(x + w - bottom, y)
  ctx.lineTo(x + w - top, y + h)
  ctx.lineTo(x + bottom, y + h)
  ctx.closePath()
  ctx.lineJoin = 'round'
  ctx.lineWidth = 2 * room
  ctx.stroke()
  ctx.fill()
  ctx.restore()
}

/** The name on a slanted plate, like the ones the game puts under its ships. */
export function drawPlate(ctx: CanvasRenderingContext2D, { name, box }: Part, scale: number, marked: boolean) {
  const { innerWidth: wide, innerHeight: high } = window
  const size = (scale < 0.5 ? 12 : 15) / scale
  const [x, y, w, h] = box
  ctx.save()
  ctx.font = `italic 900 ${size}px ${FACE}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const long = ctx.measureText(name).width + size * 1.5
  const tall = size * 1.65
  const gap = size * 0.75
  const edge = 4 / scale
  const over = y - gap - tall >= edge
  const under = y + h + gap + tall <= high - edge
  const middle = Math.max(long / 2 + edge, Math.min(wide - long / 2 - edge, x + w / 2))
  // Inside, if the thing fills the picture from top to bottom.
  const top = over ? y - gap - tall : under ? y + h + gap : y + edge
  const paint = marked ? GOLD : PAPER
  ctx.shadowColor = '#0008'
  ctx.shadowBlur = size * 0.6
  ctx.fillStyle = paint
  const slant = size * 0.28
  ctx.beginPath()
  ctx.moveTo(middle - long / 2 + slant, top)
  ctx.lineTo(middle + long / 2 + slant, top)
  ctx.lineTo(middle + long / 2 - slant, top + tall)
  ctx.lineTo(middle - long / 2 - slant, top + tall)
  if (over || under) {
    // A point towards the thing.
    const tip = Math.max(middle - long / 2 + size, Math.min(middle + long / 2 - size, x + w / 2))
    const [from, to] = over ? [top + tall - 0.5, y - gap * 0.35] : [top + 0.5, y + h + gap * 0.35]
    ctx.closePath()
    ctx.moveTo(tip - size * 0.36, from)
    ctx.lineTo(tip + size * 0.36, from)
    ctx.lineTo(tip, to)
  }
  ctx.fill()
  ctx.shadowColor = 'transparent'
  ctx.fillStyle = INK
  ctx.fillText(name, middle, top + tall * 0.54)
  ctx.restore()
}
