import { PIXEL_ART } from '../../../client-core/src/sprites/bitmaps'
import { COLORS } from '../../../client-core/src/sprites/colors'
import { LAYOUT, type AlienEntity, type Player } from '../../../shared/types'
import type { DrawCommand } from './canvasRenderer'

// These cues depend only on the current snapshot. The renderer holds the
// animation clock at zero for reduced motion, leaving every signal visible.
const BEAM = '#e692ff'
const GOLD = '#ffdf67'

export function emitTractorBeam(
  commands: DrawCommand[],
  alien: AlienEntity,
  tick: number,
  cellW: number,
  cellH: number,
) {
  // Centre on the captor's middle cell. Its entire seven-cell lane is unsafe.
  const x = alien.x * cellW
  const y = (alien.y + LAYOUT.ALIEN_HEIGHT) * cellH
  const width = LAYOUT.ALIEN_WIDTH * cellW
  const height = LAYOUT.PLAYER_Y * cellH - y
  if (height <= 0) return
  commands.push({ type: 'rect', kind: 'tractor-beam', x, y, width, height, fill: BEAM, alpha: 0.22 })
  for (const edge of [x, x + width - 4]) {
    commands.push({
      type: 'rect',
      kind: 'tractor-edge',
      x: edge,
      y,
      width: 4,
      height,
      fill: BEAM,
      alpha: 0.9,
    })
  }
  // Rising scan bars terminate exactly at the emitter and the player row.
  for (let d = (tick * 3) % 32; d + 4 <= height; d += 32) {
    commands.push({
      type: 'rect',
      kind: 'tractor-scan',
      x: x + 6,
      y: y + height - d - 4,
      width: width - 12,
      height: 4,
      fill: '#ffddff',
      alpha: 0.72,
    })
  }
}

export function emitAlienSignals(
  commands: DrawCommand[],
  alien: AlienEntity,
  sprite: Extract<DrawCommand, { type: 'sprite' }>,
  tick: number,
) {
  const cx = sprite.x + sprite.width / 2
  const bottom = sprite.y + sprite.height
  if (alien.flight?.phase === 'warning') {
    // A stepped down arrow fits the 16px gap between rows. The silhouette
    // stays legible even at the dimmest point of the warning.
    const alpha = 0.8 + 0.2 * Math.cos((tick * Math.PI) / 8)
    for (const [i, width] of [32, 22, 12].entries()) {
      commands.push({
        type: 'rect',
        kind: 'dive-warning',
        x: cx - width / 2,
        y: bottom + 1 + i * 5,
        width,
        height: 5,
        fill: i ? '#ff762b' : GOLD,
        alpha,
      })
    }
  }

  if (alien.hp != null && (alien.role === 'core' || alien.role === 'wing')) {
    // One pip per remaining hit. Even the six-hit core fits its own section.
    const count = Math.min(alien.hp, Math.floor(sprite.width / 8))
    for (let i = 0; i < count; i++) {
      commands.push({
        type: 'rect',
        kind: 'flagship-hp',
        x: cx - count * 4 + i * 8 + 1,
        y: bottom + 4,
        width: 6,
        height: 6,
        fill: alien.role === 'core' ? GOLD : '#b1d7ff',
      })
    }
  }

  if (alien.captive != null) {
    // Half-size silhouette and short tether, separate from live ship hulls.
    commands.push(
      { type: 'rect', kind: 'captive-tether', x: cx - 2, y: bottom, width: 4, height: 5, fill: BEAM },
      {
        type: 'sprite',
        kind: 'player-captive',
        x: cx - 14,
        y: bottom + 5,
        width: 28,
        height: 16,
        pixels: PIXEL_ART.player,
        color: COLORS.player[alien.captive],
      },
    )
  }
}

export function emitRescue(commands: DrawCommand[], player: Player, y: number, cellW: number, cellH: number) {
  const cx = (player.x + 0.5) * cellW
  const width = LAYOUT.PLAYER_WIDTH * cellW
  const top = y * cellH
  const color = COLORS.player[player.slot]
  for (const offset of [-12, 0, 12]) {
    commands.push({
      type: 'rect',
      kind: 'rescue-trail',
      x: cx + offset - 2,
      y: top - 18 + Math.abs(offset),
      width: 4,
      height: 14,
      fill: color,
      alpha: 0.55,
    })
  }
  commands.push({
    type: 'sprite',
    kind: 'player-returning',
    x: cx - width / 2,
    y: top,
    width,
    height: LAYOUT.PLAYER_HEIGHT * cellH,
    pixels: PIXEL_ART.player,
    color,
    alpha: 0.8,
  })
}

export function emitLastStand(commands: DrawCommand[], player: Player, tick: number, cellW: number, cellH: number) {
  // A hollow gold pulse leaves the slot colour, local chevron and shield intact.
  const pulse = (1 + Math.sin((tick * Math.PI) / 15)) / 2
  commands.push({
    type: 'radial',
    kind: 'last-stand-pulse',
    cx: (player.x + 0.5) * cellW,
    cy: (LAYOUT.PLAYER_Y + LAYOUT.PLAYER_HEIGHT / 2) * cellH,
    radius: 42 + 8 * pulse,
    stops: [
      { offset: 0.6, color: GOLD, alpha: 0 },
      { offset: 0.8, color: GOLD, alpha: 0.5 + 0.4 * pulse },
      { offset: 1, color: GOLD, alpha: 0 },
    ],
  })
}
