import { CREAM, INK, noise, paint, shape, TAU, YELLOW } from './celEffectsInk'
import { CEL_CHIPS } from './celHudArt'

// A salute for a cleared wave, in the same ink as the explosions: a white
// pop, streaks that taper toward the burst, then embers that fall and wink out.
const LIFE = 36
const shells = [
  { x: 178, y: 128, at: 0, size: 104, hue: '#ffbe39' },
  { x: 786, y: 120, at: 5, size: 112, hue: CEL_CHIPS[1][0] },
  { x: 470, y: 104, at: 10, size: 128, hue: CEL_CHIPS[3][0] },
  { x: 322, y: 92, at: 15, size: 84, hue: CEL_CHIPS[4][0] },
  { x: 634, y: 86, at: 18, size: 88, hue: '#ff8638' },
]
const streak = shape('M0 0 Q0.62 -1 0.93 -0.75 Q1.06 0 0.93 0.75 Q0.62 1 0 0Z')
const pop = shape('M-1 0 L-.24 -.24 0 -1.45 .24 -.24 1 0 .24 .24 0 1.45 -.24 .24Z')

export function drawCelFireworks(ctx: CanvasRenderingContext2D, age: number): void {
  for (const [n, shell] of shells.entries()) {
    const t = (age - shell.at) / LIFE
    if (t <= 0 || t >= 1) continue
    ctx.save()
    // Bursts go off behind the score line.
    ctx.beginPath()
    ctx.rect(0, 30, 960, 546)
    ctx.clip()
    ctx.translate(shell.x, shell.y)
    if (t < 0.16) {
      const flash = shell.size * 0.46 * (1 - t / 0.16)
      ctx.save()
      ctx.rotate(n)
      ctx.scale(flash, flash)
      paint(ctx, pop(), CREAM)
      ctx.restore()
    }
    const count = 17
    for (let i = 0; i < count; i++) {
      const seed = n * 31 + i
      const inner = i % 3 === 0
      const angle = ((i + 0.7 * noise(seed)) * TAU) / count
      const reach = shell.size * (inner ? 0.42 : 0.72 + 0.36 * noise(seed * 3))
      const life = 0.7 + 0.3 * noise(seed * 7)
      const left = 1 - t / life
      if (left <= 0) continue
      const flown = 1 - (1 - t) ** 3.4
      const fall = 58 * t * t
      const x = Math.cos(angle) * reach * flown
      const y = Math.sin(angle) * reach * flown * 0.92 + fall
      // Point along the path, which bends over as the streak falls.
      const speed = reach * 3.4 * (1 - t) ** 2.4
      const heading = Math.atan2(Math.sin(angle) * speed * 0.92 + 116 * t, Math.cos(angle) * speed)
      const length = Math.max(9, speed * 0.24)
      const width = (inner ? 2.4 : 3.6) * Math.min(1, left * 2.2)
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(heading)
      ctx.translate(-length, 0)
      ctx.scale(length, width + 1.4)
      paint(ctx, streak(), INK)
      ctx.scale(1, width / (width + 1.4))
      paint(ctx, streak(), inner ? YELLOW : shell.hue)
      if (t < 0.45) {
        ctx.scale(1, 0.42)
        paint(ctx, streak(), CREAM)
      }
      ctx.restore()
    }
    ctx.restore()
  }
}
