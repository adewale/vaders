import { waveBrief, waveTitle } from '../../../shared/chapter'
import { label, paint, spark, WHITE, YELLOW } from './celHudArt'

/** Burst and title at (0, 0) in 1920-wide art coordinates. The caller places and tilts the card. */
export function drawCelTitle(ctx: CanvasRenderingContext2D, title: string, tick: number): void {
  ctx.save()
  ctx.lineJoin = 'round'
  const glint = Math.cos((tick * Math.PI) / 15)
  for (const side of [-1, 1]) {
    ctx.save()
    ctx.scale(side, 1)
    paint(ctx, 'M0 -59 L745 -67 560 -27 821 -20 591 -4 659 42 0 59Z', '#101027')
    paint(ctx, 'M356 48 L745 39 657 56 383 60Z', '#ff8b16')
    paint(ctx, 'M583 -45 L802 -88 664 -39Z', YELLOW)
    spark(ctx, 602, -75, 24 + 5 * glint, WHITE)
    spark(ctx, 747, 21, 16 - 4 * glint, '#64f9ff')
    ctx.restore()
  }

  const gold = ctx.createLinearGradient(0, -80, 0, 38)
  gold.addColorStop(0, WHITE)
  gold.addColorStop(1 / 3, '#fff951')
  gold.addColorStop(2 / 3, '#ffbd2d')
  gold.addColorStop(1, '#ff821d')
  const type = { slant: 0.21, stretch: 1.03 }
  label(ctx, title, 0, 4, 122, 1120, { ...type, fill: '#b52338', stroke: 26 })
  label(ctx, title, 0, -3, 122, 1120, { ...type, fill: '#fa502a', stroke: 7 })
  label(ctx, title, 0, -9, 122, 1120, { ...type, fill: gold, stroke: 4, edge: YELLOW })
  ctx.restore()
}

export function drawCelAnnouncement(ctx: CanvasRenderingContext2D, wave: number, tick: number, small: boolean): void {
  const brief = waveBrief(wave)
  const scale = small ? 0.55 : 0.5
  ctx.save()
  ctx.translate(480, 288)
  ctx.rotate(-0.07)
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
