import { waveBrief, waveTitle } from '../../../shared/chapter'
import { CEL_TYPE, INK, label, paint, spark, WHITE, YELLOW } from './celHudArt'

/** Burst and title at (0, 0) in 1920-wide art coordinates. The caller places and tilts the card. */
export function drawCelTitle(ctx: CanvasRenderingContext2D, title: string, tick: number): void {
  ctx.save()
  ctx.lineJoin = 'round'
  const glint = Math.cos((tick * Math.PI) / 15)
  const type = { slant: 0.21, stretch: 1.03 }
  const size = 122
  // The flashes belong to the word, so they start where its letters end.
  ctx.font = `italic 900 ${size}px ${CEL_TYPE}`
  const word = Math.min(1120, (ctx.measureText?.(title).width ?? title.length * 68) * type.stretch)
  // One dark brushstroke under everything, torn at both ends.
  ctx.beginPath()
  const torn = [205, 20, 281, 51, 119]
  const rows = [-67, -27, -20, -4, 42]
  for (let i = 0; i < 5; i++) ctx.lineTo(word / 2 + torn[i], rows[i])
  for (let i = 4; i >= 0; i--) ctx.lineTo(-word / 2 - torn[i], rows[i])
  ctx.closePath()
  ctx.strokeStyle = INK
  ctx.lineWidth = 9
  ctx.stroke()
  const ribbon = ctx.createLinearGradient(0, -67, 0, 42)
  ribbon.addColorStop(0, '#4a3a94')
  ribbon.addColorStop(0.5, '#34296f')
  ribbon.addColorStop(0.52, '#291f5a')
  ribbon.addColorStop(1, '#221a4e')
  ctx.fillStyle = ribbon
  ctx.fill()
  for (const side of [-1, 1]) {
    ctx.save()
    ctx.scale(side, 1)
    ctx.translate(word / 2 - 540, 0)
    // Clear of the drop shadow, or the letters would notch it.
    paint(ctx, 'M470 70 L812 47 700 71 500 84Z', '#ff8b16')
    paint(ctx, 'M590 -40 L802 -78 672 -30Z', YELLOW)
    paint(ctx, 'M600 -14 L716 -22 640 -4Z', '#ff8b16')
    spark(ctx, 618, -80, 24 + 5 * glint, WHITE)
    spark(ctx, 760, 18, 16 - 4 * glint, '#64f9ff')
    ctx.restore()
  }

  const gold = ctx.createLinearGradient(0, -80, 0, 38)
  gold.addColorStop(0, WHITE)
  gold.addColorStop(1 / 3, '#fff951')
  gold.addColorStop(2 / 3, '#ffbd2d')
  gold.addColorStop(1, '#ff821d')
  // One solid block of letter, from the ink outline up to the lit face.
  label(ctx, title, 0, 5, size, 1120, { ...type, fill: INK, stroke: 26 })
  for (const [drop, side] of [
    [5, '#8f1c3a'],
    [1, '#c92b34'],
    [-4, '#fa502a'],
  ] as const) {
    label(ctx, title, 0, drop, size, 1120, { ...type, fill: side, stroke: 5, edge: side })
  }
  label(ctx, title, 0, -9, size, 1120, { ...type, fill: gold, stroke: 4, edge: YELLOW })
  ctx.restore()
}

/** `away` runs from -1 (still off to the left) through 0 (in place) to 1 (gone to the right). */
export function drawCelAnnouncement(
  ctx: CanvasRenderingContext2D,
  wave: number,
  tick: number,
  small: boolean,
  away = 0,
  reduced = false,
): void {
  const far = Math.abs(away)
  if (far >= 1) return
  const brief = waveBrief(wave)
  const scale = small ? 0.55 : 0.5
  ctx.save()
  ctx.translate(480, 288)
  ctx.rotate(-0.07)
  // A fast sweep along its own slant, stretched and thinned by the speed.
  if (reduced) ctx.globalAlpha *= 1 - far
  else {
    ctx.translate(Math.sign(away) * far ** 3 * 1250, 0)
    ctx.scale(1 + 0.7 * far ** 2, 1 - 0.55 * far ** 2)
  }
  ctx.scale(scale, scale)
  ctx.lineJoin = 'round'
  drawCelTitle(ctx, waveTitle(wave), tick)

  paint(ctx, 'M-215 -174 H235 L197 -93 H-245Z', '#161233')
  label(ctx, `WAVE ${String(wave).padStart(2, '0')}`, 0, -132, 66, 324, { stroke: 8 })
  for (const side of [-1, 1]) spark(ctx, side * 189, -132, 12, YELLOW)

  const width = Math.min(1420, brief.length * (small ? 40 : 36))
  ctx.save()
  ctx.scale((width + 90) / 1000, 1)
  paint(ctx, 'M-474 90 H525 L479 178 H-520Z', '#161233f5')
  ctx.restore()
  label(ctx, brief, 0, 134, small ? 58 : 51, width, { stroke: 6 })
  ctx.restore()
}
