import { PIXEL_ART } from '../../../client-core/src/sprites/bitmaps'
import { COLORS, GRADIENT_COLORS } from '../../../client-core/src/sprites/colors'
import { beamRemaining, LOCK_Y } from '../../../client-core/src/animation/encounters'
import { batteryPorts, diveLock } from '../../../shared/chapter'
import { LAYOUT, type AlienEntity, type FlagshipSalvo, type Player } from '../../../shared/types'
import type { CelActor } from './celActors'
import type { DrawCommand } from './canvasRenderer'

// These cues depend only on the current snapshot. The renderer holds the
// animation clock at zero for reduced motion, leaving every signal visible.
const BEAM = '#e692ff'
const GOLD = '#ffdf67'

// Brackets show exactly where the hull will cross the player row. They
// close into a solid bar once the alien is on its final straight approach.
export function emitDiveLock(
  commands: DrawCommand[],
  alien: AlienEntity,
  tick: number,
  motionTick: number,
  cellW: number,
  cellH: number,
  cel = false,
) {
  const lock = diveLock(alien, tick)
  if (!lock) return
  const x = lock.x * cellW
  const y = LOCK_Y * cellH
  const width = LAYOUT.ALIEN_WIDTH * cellW
  const fill = alien.role === 'captor' ? BEAM : lock.committed ? '#ff573e' : GOLD
  if (cel) {
    const { committed } = lock
    commands.push({
      type: 'cel',
      kind: 'dive-lock',
      x: x + width / 2,
      y: y + cellH / 2,
      width,
      tint: fill,
      committed,
      tick: motionTick,
    })
    return
  }
  for (const edge of [x, x + width - 5]) {
    commands.push({ type: 'rect', kind: 'dive-bracket', x: edge, y, width: 5, height: cellH, fill })
  }
  const length = lock.committed ? width / 2 : 14
  for (const edge of [x, x + width - length]) {
    commands.push({ type: 'rect', kind: 'dive-lock', x: edge, y: y + cellH - 5, width: length, height: 5, fill })
  }
  commands.push({ type: 'rect', kind: 'dive-aim', x: x + width / 2 - 4, y, width: 8, height: 8, fill })
}

export function emitTractorBeam(
  commands: DrawCommand[],
  alien: AlienEntity,
  tick: number,
  motionTick: number,
  cellW: number,
  cellH: number,
  cel = false,
) {
  // Centre on the captor's middle cell. Its entire seven-cell lane is unsafe.
  const x = alien.x * cellW
  const y = (alien.y + LAYOUT.ALIEN_HEIGHT) * cellH
  const width = LAYOUT.ALIEN_WIDTH * cellW
  const height = LAYOUT.PLAYER_Y * cellH - y
  if (height <= 0 || alien.beamUntil == null) return
  if (cel) {
    commands.push({ type: 'cel', kind: 'beam', x, y, width, height, tick: motionTick })
  } else {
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
    for (let d = (motionTick * 3) % 32; d + 4 <= height; d += 32) {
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
  const left = beamRemaining(alien.beamUntil, tick)
  const row = LOCK_Y * cellH
  if (cel) {
    commands.push({
      type: 'cel',
      kind: 'tractor-time',
      x: x + width / 2,
      y: row + cellH / 2,
      width: width - 2,
      left,
      tint: left > 2 ? '#ffd9ff' : GOLD,
    })
    return
  }
  commands.push({
    type: 'rect',
    kind: 'tractor-meter',
    x: x + 5,
    y: row,
    width: width - 10,
    height: cellH,
    fill: '#37194d',
  })
  for (let i = 0; i < left; i++) {
    commands.push({
      type: 'rect',
      kind: 'tractor-time',
      x: x + (i + 1) * cellW,
      y: row + 3,
      width: cellW - 2,
      height: cellH - 6,
      fill: left > 2 ? '#fff0ff' : GOLD,
    })
  }
}

export function emitAlienSignals(
  commands: DrawCommand[],
  alien: AlienEntity,
  sprite: Extract<DrawCommand, { type: 'sprite' }>,
  tick: number,
  salvo?: FlagshipSalvo,
  captiveActor?: CelActor,
) {
  const cx = sprite.x + sprite.width / 2
  const bottom = sprite.y + sprite.height
  if (sprite.celActor && alien.flight?.phase === 'warning') {
    commands.push({ type: 'cel', kind: 'dive-warning', x: cx, y: bottom, tick })
  } else if (alien.flight?.phase === 'warning') {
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
    // One pip per remaining hit while they fit the section. Heavier armour
    // shares its hits between the pips, so the row still empties steadily.
    // One place stays free, or neighbouring sections would read as one bar.
    const fits = Math.floor(sprite.width / 8) - 1
    const full = alien.maxHp ?? alien.hp
    const count = full > fits ? Math.max(1, Math.ceil((alien.hp / full) * fits)) : alien.hp
    const tint = alien.hp === 1 ? '#ff7559' : alien.role === 'core' ? GOLD : '#b1d7ff'
    if (sprite.celActor) {
      commands.push({ type: 'cel', kind: 'flagship-hp', x: cx, y: bottom + 7, count, tint })
    }
    for (let i = 0; i < count && !sprite.celActor; i++) {
      commands.push({
        type: 'rect',
        kind: 'flagship-hp',
        x: cx - count * 4 + i * 8 + 1,
        y: bottom + 4,
        width: 6,
        height: 6,
        fill: tint,
      })
    }
    // The flagship has an extra gap above the escorts. Put one hot
    // muzzle under each live gun, aligned to the upcoming bullet centre.
    if (salvo) {
      const cell = sprite.width / LAYOUT.ALIEN_WIDTH
      for (const port of batteryPorts(alien, salvo)) {
        const x = sprite.x + (port + 0.5) * cell
        if (sprite.celActor) {
          commands.push({ type: 'cel', kind: 'flagship-charge', x, y: bottom + 19, tick })
          continue
        }
        for (const [i, width] of [20, 12, 6].entries()) {
          commands.push({
            type: 'rect',
            kind: 'flagship-charge',
            x: x - width / 2,
            y: bottom + 16 + i * 5,
            width,
            height: 5,
            fill: i ? '#ff663b' : GOLD,
          })
        }
      }
    }
  }

  if (alien.captive != null) {
    if (captiveActor) {
      commands.push({ type: 'cel', kind: 'snare', x: cx, y: bottom, tint: BEAM, tick })
    }
    // Half-size silhouette and short tether, separate from live ship hulls.
    if (!captiveActor) {
      commands.push({ type: 'rect', kind: 'captive-tether', x: cx - 2, y: bottom, width: 4, height: 5, fill: BEAM })
    }
    commands.push({
      type: 'sprite',
      kind: 'player-captive',
      celActor: captiveActor,
      x: cx - 14,
      y: bottom + 5,
      width: 28,
      height: 16,
      pixels: PIXEL_ART.player,
      color: COLORS.player[alien.captive],
    })
  }
}

export function emitRescue(
  commands: DrawCommand[],
  player: Player,
  y: number,
  cellW: number,
  cellH: number,
  fleetTile?: number,
  celActor?: CelActor,
) {
  const cx = (player.x + 0.5) * cellW
  const width = LAYOUT.PLAYER_WIDTH * cellW
  const top = y * cellH
  const color = COLORS.player[player.slot]
  if (celActor) {
    commands.push(
      { type: 'cel', kind: 'rescue-trail', x: cx, y: top, tint: color },
      { type: 'cel', kind: 'bubble', x: cx, y: top + cellH, radius: 34, tint: color },
    )
  }
  for (const offset of celActor ? [] : [-12, 0, 12]) {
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
    celActor,
    x: cx - width / 2,
    y: top,
    width,
    height: LAYOUT.PLAYER_HEIGHT * cellH,
    pixels: PIXEL_ART.player,
    fleetTile,
    gradientColors: fleetTile === undefined ? undefined : GRADIENT_COLORS.player[player.slot],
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
