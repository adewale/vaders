import { waveClearFrame, waveColors } from '../../../client-core/src/animation/waveTheme'
import { clearTitle, COMMIT_TICKS } from '../../../shared/chapter'
import { WIPE_TIMING, type AlienEntity, type GameState } from '../../../shared/types'
import { drawCelBackdrop } from './celBackdrop'
import { drawCelBarriers } from './celBarriers'
import { drawCelBeam, drawCelBolt, drawCelExplosion } from './celEffects'
import { glow } from './celEffectsInk'
import { drawCelFireworks } from './celFireworks'
import { drawCelAnnouncement, drawCelHud } from './celHud'
import { drawCelTitle } from './celHudAnnouncement'
import { paint, spark } from './celHudArt'
import { type CelSignal, drawCelSignal } from './celSignals'

export type ArtStyle = 'classic' | 'cel'

// Only the paint instructions differ. The shared builder still positions the
// ships, interpolates shots, tracks kills and decides when to show warnings.
export type CelCommand = { type: 'cel' } & (
  | { kind: 'sky'; wave: number; tick: number; lean: number }
  | { kind: 'bunkers'; state: GameState }
  | { kind: 'bolt'; x: number; y: number; tint: string | null; heavy: boolean; small: boolean; tick: number }
  | { kind: 'burst'; x: number; y: number; progress: number; radius: number; seed: number; tint: string }
  | { kind: 'glint'; x: number; y: number; size: number; color: string }
  | { kind: 'beam'; x: number; y: number; width: number; height: number; tick: number }
  | { kind: 'wake'; x: number; y: number; tilt: number; tint: string; returning: boolean }
  | { kind: 'thrusters'; x: number; y: number; tick: number; tint: string; firing: boolean; bank: number }
  | { kind: 'player-local-marker'; x: number; y: number; small: boolean }
  | { kind: 'bubble'; x: number; y: number; radius: number; tint: string }
  | { kind: 'flagship-charge' | 'dive-warning'; x: number; y: number; tick: number }
  | { kind: 'impact'; x: number; y: number; tint: string }
  | { kind: 'hud'; state: GameState; local: string | null; compact: boolean; small: boolean; bump: boolean }
  | { kind: 'announce'; wave: number; tick: number; small: boolean; away: number; reduced: boolean }
  | { kind: 'clear'; wave: number; remaining: number | null; reduced: boolean }
  | { kind: 'wipe'; wave: number; progress: number }
  | CelSignal
)

// The worker promises a straight approach once committed. Ease the bank
// out before that point. Never move the sprite away from the server lane.
export function diveBank(a: AlienEntity, tick: number): number {
  const f = a.flight
  if (!f || f.phase !== 'dive' || a.beamUntil != null) return 0
  const u = Math.max(0, Math.min(1, (tick - f.start) / COMMIT_TICKS))
  if (u >= 1) return 0
  const slope = (f.aim - f.fromX) * 6 * u * (1 - u) + Math.PI * f.bend * Math.cos(Math.PI * u)
  return Math.sin(Math.PI * u) * Math.tanh(slope / 30) * 0.32
}

function drawClear(ctx: CanvasRenderingContext2D, wave: number, remaining: number | null, reduced: boolean) {
  const clear = waveClearFrame(wave, remaining, reduced)
  const age = WIPE_TIMING.EXIT_TICKS - (remaining ?? WIPE_TIMING.EXIT_TICKS)
  if (!reduced) drawCelFireworks(ctx, age)
  const size = reduced ? 1 : 1 - 0.65 * Math.max(0, 1 - age / 6) ** 2
  ctx.globalAlpha = clear.alpha
  ctx.translate(480, 270)
  ctx.rotate(-0.07)
  ctx.scale(size / 2, size / 2)
  ctx.lineJoin = 'round'
  drawCelTitle(ctx, clearTitle(wave), reduced ? 0 : age)
}

// Slanted speed lines close over the outgoing sky, then open on the next
// wave during the hold. No new timer or delay before play resumes.
function drawWipe(ctx: CanvasRenderingContext2D, wave: number, progress: number) {
  ctx.translate((progress - 1) * 1560 - 16, 0)
  ctx.transform(1, 0, -0.49, 1, 0, 0)
  ctx.fillStyle = waveColors(wave)[1]
  for (let i = 0; i < 55; i++) {
    const overhang = 28 + ((i * 113) % 139)
    ctx.fillRect(-overhang, i * 11, 1280 + 2 * overhang, 12)
  }
  ctx.fillStyle = '#100e25'
  ctx.fillRect(0, 0, 1280, 576)
  for (let i = 0; i < 64; i++) {
    ctx.fillStyle = i % 4 ? '#4952ab' : '#fffdf1'
    const x = ((i * 173 + progress * 420) % 890) + 20
    const y = (i * 73) % 576
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + 35 + ((i * 187) % 300), y + 1)
    ctx.lineTo(x + 70, y + 3)
    ctx.fill()
  }
}

export function paintCel(ctx: CanvasRenderingContext2D, c: CelCommand) {
  ctx.save()
  switch (c.kind) {
    case 'sky':
      drawCelBackdrop(ctx, c.wave, c.tick, c.lean)
      break
    case 'bunkers':
      drawCelBarriers(ctx, c.state)
      break
    case 'beam':
      drawCelBeam(ctx, c.x, c.y, c.width, c.height, c.tick)
      break
    case 'bolt':
      // Pass out of sight under the score line, not through it.
      ctx.globalAlpha = Math.max(0, Math.min(1, (c.y - 14) / 26))
      drawCelBolt(ctx, c.x, c.y, c.tint, c.heavy, c.small, c.tick)
      break
    case 'burst':
      drawCelExplosion(ctx, c.x, c.y, c.progress, c.radius, c.seed, c.tint)
      break
    case 'impact':
      spark(ctx, c.x, c.y, 13, c.tint)
      ctx.translate(c.x, c.y)
      ctx.rotate(0.72)
      spark(ctx, 0, 0, 9, '#fffde4')
      break
    case 'wake': {
      ctx.translate(c.x, c.y)
      if (c.returning) ctx.scale(1, -1)
      const trail = ctx.createLinearGradient(0, -6, 0, -62)
      trail.addColorStop(0, c.tint)
      trail.addColorStop(1, 'transparent')
      ctx.strokeStyle = trail
      ctx.lineWidth = 1.4
      for (const x of [-13, -8, 8, 13]) {
        ctx.beginPath()
        ctx.moveTo(x, -6)
        ctx.quadraticCurveTo(x - 14 * c.tilt, -28, x - 120 * c.tilt, -62)
        ctx.stroke()
      }
      break
    }
    case 'player-local-marker': {
      ctx.translate(c.x, c.y)
      if (c.small) ctx.scale(1.25, 1.25)
      ctx.lineJoin = 'round'
      paint(ctx, 'M-9 0 L0 -5 9 0 9 5 0 1 -9 5Z', '#fffef1', 2.4)
      break
    }
    case 'bubble':
      ctx.translate(c.x, c.y)
      ctx.scale(c.radius / 32, c.radius / 32)
      ctx.fillStyle = `${c.tint}20`
      ctx.strokeStyle = c.tint
      ctx.lineWidth = 2.4
      ctx.beginPath()
      ctx.ellipse(0, 0, 32, 24, 0, 0, 2 * Math.PI)
      ctx.fill()
      ctx.stroke()
      paint(ctx, 'M-25 -11 Q-15 -23 2 -21 Q-15 -19 -25 -11Z', '#fffef1')
      break
    case 'flagship-charge':
      ctx.translate(c.x, c.y)
      glow(ctx, 0, 0, 23, '#ff4516', 0.88)
      spark(ctx, 0, 0, 9 + 2 * Math.cos(c.tick), '#ffcc45')
      spark(ctx, 0, 0, 5, '#fffef1')
      paint(ctx, 'M-7 6 L0 9 7 6 7 10 0 14 -7 10Z', '#ff663b', 1.6)
      break
    case 'dive-warning':
      ctx.translate(c.x, c.y)
      ctx.globalAlpha = 0.87 + 0.13 * Math.cos(c.tick * 0.4)
      paint(ctx, 'M-12 0 L0 3 12 0 12 5 0 9 -12 5Z', '#ffef66', 1.6)
      paint(ctx, 'M-10 7 L0 10 10 7 10 11 0 15 -10 11Z', '#ff663b', 1.6)
      break
    case 'thrusters': {
      ctx.translate(c.x, c.y)
      ctx.rotate(c.bank)
      for (const x of [-10, 10]) {
        const length = 13 + 3 * Math.cos(Math.floor(c.tick / 2) * 2.1 + x)
        ctx.fillStyle = c.tint
        ctx.beginPath()
        ctx.moveTo(x - 4, 11)
        ctx.lineTo(x, 14 + length)
        ctx.lineTo(x + 4, 11)
        ctx.fill()
        spark(ctx, x, 15, 4, '#fffef1')
      }
      if (c.firing) {
        spark(ctx, 0, -17, 10, c.tint)
        spark(ctx, 0, -17, 6, '#fffef1')
      }
      break
    }
    case 'hud':
      drawCelHud(ctx, c.state, c.local, c.compact, c.small, c.bump)
      break
    case 'announce':
      drawCelAnnouncement(ctx, c.wave, c.tick, c.small, c.away, c.reduced)
      break
    case 'glint':
      spark(ctx, c.x, c.y, c.size, c.color)
      break
    case 'clear':
      drawClear(ctx, c.wave, c.remaining, c.reduced)
      break
    case 'wipe':
      drawWipe(ctx, c.wave, c.progress)
      break
    default:
      drawCelSignal(ctx, c)
  }
  ctx.restore()
}
