import { COLORS } from '../../../client-core/src/sprites/colors'
import { type Brush, CREAM, MILK, ORANGE, paint, RED, shape, stamp, stroke, YELLOW } from './celEffectsInk'

export { drawCelBeam } from './celEffectsBeam'
export { drawCelExplosion } from './celEffectsExplosion'

// film.cjs bolt() and lance(), in the artist's original coordinates.
const needle = shape('M-6 0 L0 -17 7 0 4 42 0 75 -4 43Z')
const needleLight = shape('M-3 2 L0 -11 3 2 0 54Z')
const speedLines = shape('M-8 16 L-9 31 M8 22 L9 44 M8 28 L9 57')

const flame = shape('M0 -22 L11 -7 9 2 15 13 7 9 6 31 2 21 -2 49 -5 22 -13 31 -9 7 -15 12 -12 -6Z')
const flameLick = shape('M0 -22 L11 -7 10 3 13 20 6 11 3 25 5 42 -3 27 -6 38 -7 13 -13 21 -10 5 -15 6 -12 -6Z')
const flameLickLight = shape('M0 -18 L10 -2 5 9 4 20 0 13 -4 22 -6 9 -10 1Z')
const flameLight = shape('M0 -18 L10 -2 4 12 2 7 -2 24 -4 12 -10 1Z')
const diamond = shape('M0 -13 L5 0 0 9 -5 -2Z')

const lance = shape('M-3 -220 L-14 -132 -9 -117 -19 -22 -13 7 0 36 14 4 12 -7 21 -26 10 -139 7 -114Z')
const lanceLight = shape('M0 -220 L-13 -21 -9 -26 -13 -9 -3 24 4 20 17 -19 9 -13Z')
const lanceGold = shape('M0 -220 L-8 -28 -6 3 0 19 10 -15 6 -51 3 -54Z')
const lanceCore = shape('M0 -198 L-4 -18 0 9 6 -24Z')
const lanceRails = shape('M-14 -15 L-18 -106 -13 -143 M14 -15 L18 -106 13 -143')
const glint = shape('M-22 -16 L-3 -19 0 -48 3 -19 22 -16 3 -13 0 16 -3 -13Z')

/** Two flat steps of light around a shape. A blurred halo would not belong beside the ink. */
function aura(ctx: Brush, path: Path2D, color: string, wide: number, near: number): void {
  stroke(ctx, path, `${color}26`, wide)
  stroke(ctx, path, `${color}4d`, near)
}

function drawHero(ctx: Brush, rim: string, highlight: string): void {
  aura(ctx, needle(), rim, 24, 12)
  paint(ctx, needle(), highlight, 2.4, rim)
  paint(ctx, needleLight(), CREAM)
  stroke(ctx, speedLines(), highlight, 2.1)
}

function hero(rim: string, highlight: string) {
  return stamp(26, -34, 92, (ctx) => drawHero(ctx, rim, highlight))
}

const heroes = new Map<string, ReturnType<typeof hero>>([
  [COLORS.player[1], hero('#16beff', '#79fafa')],
  [COLORS.player[2], hero(COLORS.player[2], '#ffec55')],
  [COLORS.player[3], hero(COLORS.player[3], '#ffadff')],
  [COLORS.player[4], hero(COLORS.player[4], '#deff73')],
])

const drawEnemy = stamp(30, -38, 64, (ctx) => {
  drawFlame(ctx, flame(), flameLight())
})

const drawEnemyFlicker = stamp(30, -35, 62, (ctx) => {
  drawFlame(ctx, flameLick(), flameLickLight())
})

function drawFlame(ctx: Brush, body: Path2D, light: Path2D): void {
  aura(ctx, body, '#ff2a3c', 20, 10)
  paint(ctx, body, RED, 3.4, '#521334')
  paint(ctx, light, ORANGE)
  paint(ctx, diamond(), CREAM, 1, MILK)
}

const drawSalvo = stamp(53, -250, 58, (ctx) => {
  aura(ctx, lance(), '#ff2a3c', 34, 17)
  paint(ctx, lance(), RED, 3.6, '#941c3d')
  paint(ctx, lanceLight(), ORANGE)
  paint(ctx, lanceGold(), YELLOW)
  paint(ctx, lanceCore(), CREAM)
  stroke(ctx, lanceRails(), MILK, 2.4)
  paint(ctx, glint(), CREAM)
})

/** Anchor the hot head to the 8×16 cell. Extra length trails behind the shot. */
export function drawCelBolt(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string | null,
  heavy: boolean,
  small: boolean,
  tick = 0,
): void {
  ctx.save()
  try {
    ctx.translate(x, y)
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'medium'
    if (color !== null) {
      ctx.scale(small ? 0.68 : 0.56, 0.46)
      const draw = heroes.get(color)
      if (draw) draw(ctx)
      else drawHero(ctx, color, color)
    } else if (heavy) {
      ctx.scale(small ? 0.52 : 0.44, 0.34)
      ctx.translate(0, -10)
      drawSalvo(ctx)
    } else {
      ctx.scale(small ? 0.61 : 0.52, -0.48)
      ctx.translate(0, 3)
      if (Math.floor(tick / 3) % 2) drawEnemyFlicker(ctx)
      else drawEnemy(ctx)
    }
  } finally {
    ctx.restore()
  }
}
