import { COLORS } from '../../../client-core/src/sprites/colors'
import { LAYOUT, STANDARD_HEIGHT, STANDARD_WIDTH, type GameState, type Player } from '../../../shared/types'
import { canvasFont, canvasFontBold, FONT_DISPLAY } from '../typography'
import type { DrawCommand } from './canvasRenderer'
import { CEL_CHIPS } from './celHudArt'

const INK = '#070b1c'
const SHIELD = '#abfaff'
const CHEVRON = [
  [0, 0, 1, 0, 0],
  [0, 1, 1, 1, 0],
  [1, 1, 0, 1, 1],
]
const CHEVRON_BACK = [
  [0, 0, 1, 1, 0, 0],
  [0, 1, 1, 1, 1, 0],
  [1, 1, 1, 1, 1, 1],
  [1, 1, 1, 1, 1, 1],
]

interface Label {
  player: Player
  x: number
  width: number
  numbered: boolean
  status: string
  shield: boolean
}

// Pack labels below the exhaust, never shifting the hulls. Average left-
// and right-packed positions to centre a stack, then fit it to the board.
function placeLabels(labels: Label[], boardWidth: number): void {
  labels.sort((a, b) => a.player.x - b.player.x || a.player.slot - b.player.slot)
  const gap = 4
  let right = Number.POSITIVE_INFINITY
  const leftPacked: number[] = []
  for (let i = labels.length - 1; i >= 0; i--) {
    const label = labels[i]
    leftPacked[i] = Math.min(label.x, right - label.width)
    right = leftPacked[i] - gap
  }
  let left = Number.NEGATIVE_INFINITY
  let minX = gap
  let maxX = boardWidth - labels.reduce((total, label) => total + label.width + gap, 0)
  for (const [i, label] of labels.entries()) {
    const x = Math.max(left, label.x)
    left = x + label.width + gap
    // Leave room for every other label, even for a pile at each edge.
    label.x = Math.min(maxX, Math.max(minX, Math.round((x + leftPacked[i]) / 2)))
    minX += label.width + gap
    maxX += label.width + gap
  }
}

export function emitShipIndicators(
  commands: DrawCommand[],
  state: GameState,
  ships: Player[],
  playerId: string | null,
  smallScreen: boolean,
  cellW: number,
  cellH: number,
  reduceMotion = false,
  fightAlpha = 0,
  cel = false,
): void {
  const top = LAYOUT.PLAYER_Y * cellH
  const labels: Label[] = []
  const size = smallScreen ? 30 : 24
  const local = playerId === null ? undefined : state.players[playerId]

  for (const player of ships) {
    const cx = (player.x + 0.5) * cellW
    const shieldTicks = player.invulnerableUntilTick === null ? 0 : player.invulnerableUntilTick - state.tick
    const shield = shieldTicks > 0
    const numbered = ships.some((other) => other !== player && Math.abs(player.x - other.x) < LAYOUT.PLAYER_WIDTH)
    // In a stack, teammates' shields belong on their own numbered tabs.
    // Brackets around the shared silhouette would imply everyone is safe.
    const showShield = shield && (!numbered || player === local)
    if (cel && showShield) {
      commands.push({ type: 'cel', kind: 'bubble', x: cx, y: top + cellH, radius: 34, tint: SHIELD })
    } else if (showShield) {
      // Pull both corners in towards the shoulders in whole pixels. Keep
      // the stroke solid through the final protected tick, even on phones.
      const duration = Math.max(1, state.config.invulnerabilityTicks)
      const inset = reduceMotion ? 0 : Math.round(6 * (1 - Math.min(1, shieldTicks / duration)))
      const arm = 14 - inset
      const leg = 11 - inset
      const y = top - 4 + Math.round(inset / 2)
      const thickness = smallScreen ? 5 : 4
      const style = { type: 'rect', kind: 'player-shield-bubble', fill: SHIELD, alpha: 0.95 } as const
      for (const side of [-1, 1]) {
        const edge = cx + side * ((LAYOUT.PLAYER_WIDTH * cellW) / 2 - 1 - inset)
        commands.push(
          { ...style, x: side < 0 ? edge : edge - arm, y, width: arm, height: thickness },
          { ...style, x: side < 0 ? edge : edge - thickness, y: y + thickness, width: thickness, height: leg },
        )
      }
    }
    if (numbered || (shield && player === local)) {
      const status = shield && player === local ? 'SHIELD' : ''
      const width = (numbered ? size : 0) + (status ? 4 * size : 0)
      labels.push({ player, x: cx - width / 2, width, numbered, status, shield })
    }
  }

  if (cel && local?.alive) {
    // The lower fuselage leaves the canopy and both thrusters visible.
    commands.push({
      type: 'cel',
      kind: 'player-local-marker',
      x: (local.x + 0.5) * cellW,
      y: top + 22,
      small: smallScreen,
    })
  } else if (local?.alive) {
    // Start one bitmap row below the nose. The stepped canopy fits inside
    // the upper hull, leaving the slot-coloured wings and engines exposed.
    const unit = smallScreen ? 4 : 3
    const left = Math.round((local.x + 0.5) * cellW - 3 * unit)
    const y = top + Math.round(cellH / 4)
    const border = Math.floor(unit / 2)
    commands.push(
      {
        type: 'sprite',
        kind: 'player-local-keyline',
        x: left,
        y,
        width: unit * 6,
        height: unit * 4,
        pixels: CHEVRON_BACK,
        color: INK,
      },
      {
        type: 'sprite',
        kind: 'player-local-marker',
        x: left + border,
        y: y + border,
        width: unit * 5,
        height: unit * 3,
        pixels: CHEVRON,
        color: '#ffffff',
      },
    )
  } else if (local && local.lives > 0) {
    let status = ''
    if (local.rescueY != null) status = 'RETURNING'
    else if (local.captured) status = 'CAPTURED'
    else if (local.respawnAtTick !== null && local.respawnAtTick > state.tick) {
      const ms = (local.respawnAtTick - state.tick) * state.config.tickIntervalMs
      status = `RESPAWN ${(Math.ceil(ms / 100) / 10).toFixed(1)}s`
    }
    if (status) {
      const width = Math.ceil(status.length * size * 0.62) + 8
      labels.push({
        player: local,
        x: (local.x + 0.5) * cellW - width / 2,
        width,
        numbered: false,
        status,
        shield: false,
      })
    }
  }

  if (!labels.length && !fightAlpha) return
  const boardWidth = STANDARD_WIDTH * cellW
  placeLabels(labels, boardWidth)
  const y = STANDARD_HEIGHT * cellH - size - 6
  // Once play starts, even the brief opening flash belongs below the
  // firing line. Leave priority to stacked ship numbers and respawn timers.
  if (fightAlpha) {
    const fontSize = smallScreen ? 26 : 20
    const half = 3 * fontSize + 10
    const middle = boardWidth / 2
    // Cel keeps as near the middle as the labels let it, not off in a corner.
    const spots = cel
      ? [middle, ...labels.flatMap((l) => [l.x - half - 12, l.x + l.width + half + 12])]
          .filter((cx) => cx >= half && cx <= boardWidth - half)
          .sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))
      : [middle, half, boardWidth - half]
    const x = spots.find((cx) => labels.every((l) => cx + half < l.x || cx - half > l.x + l.width))
    if (x !== undefined && cel) {
      commands.push({
        type: 'cel',
        kind: 'wave-flash-fight',
        x,
        y: y + size / 2,
        width: 5.4 * fontSize,
        size: fontSize + 6,
        text: 'FIGHT!',
        tint: '#ffeb62',
        dark: false,
        alpha: fightAlpha,
      })
    } else if (x !== undefined) {
      commands.push({
        type: 'text',
        kind: 'wave-flash-fight',
        text: 'FIGHT!',
        centered: true,
        x,
        y: y + size / 2,
        font: canvasFontBold(fontSize, FONT_DISPLAY),
        color: `rgba(255, 255, 0, ${fightAlpha})`,
        shadowBlur: 8,
      })
    }
  }
  for (const { player, x, width, numbered, status, shield } of labels) {
    const fill = COLORS.player[player.slot]
    const localBadge = player === local
    const kind = shield
      ? 'player-shield-label'
      : player.rescueY != null
        ? 'player-returning-label'
        : player.captured
          ? 'player-captured-label'
          : 'player-respawn-label'
    if (cel) {
      const sign = { type: 'cel', y: y + size / 2 - 2, size: size - 2 } as const
      const tint = CEL_CHIPS[player.slot][0]
      if (status) {
        const left = x + (numbered ? size + 2 : 0)
        const right = x + width
        commands.push({
          ...sign,
          kind,
          x: (left + right) / 2,
          width: right - left - 6,
          text: status,
          tint: shield ? SHIELD : tint,
          dark: true,
        })
      }
      if (numbered) {
        const rim = shield ? SHIELD : localBadge ? '#fffef1' : undefined
        commands.push({
          ...sign,
          kind: 'player-overlap-number',
          x: x + size / 2,
          width: size,
          text: String(player.slot),
          tint,
          dark: false,
          rim,
        })
      }
      continue
    }
    commands.push({
      type: 'rect',
      kind: 'player-label-back',
      x: x - 1,
      y: y - 1,
      width: width + 2,
      height: size + 2,
      fill: INK,
    })
    if (numbered) {
      commands.push(
        { type: 'rect', kind: 'player-overlap-badge', x, y, width: size, height: size, fill },
        {
          type: 'text',
          kind: 'player-overlap-number',
          x: x + size / 2,
          y: y + size / 2,
          centered: true,
          text: String(player.slot),
          color: INK,
          font: canvasFont(size - 10, FONT_DISPLAY),
        },
      )
      if (localBadge) {
        commands.push({
          type: 'rect',
          kind: 'player-local-underline',
          x,
          y: y + size,
          width: size,
          height: 4,
          fill: '#ffffff',
        })
      }
      if (shield) {
        commands.push({ type: 'rect', kind: 'player-shield-tab', x, y: y - 4, width: size, height: 4, fill: SHIELD })
      }
    }
    if (status) {
      commands.push({
        type: 'text',
        kind,
        x: x + (width + (numbered ? size : 0)) / 2,
        y: y + size / 2,
        centered: true,
        text: status,
        font: canvasFontBold(size),
        color: shield ? SHIELD : fill,
      })
    }
  }
}
