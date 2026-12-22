import { type GameState, getUFOs, LAYOUT, type Player, type PlayerSlot, STANDARD_WIDTH } from '../../../shared/types'
import { artwork, CEL_CHIPS as chips, drawCelLogo, INK, label, paint, spark, WHITE, YELLOW } from './celHudArt'

export { drawCelLogo }
export { drawCelAnnouncement } from './celHudAnnouncement'

interface HudLayout {
  compact: boolean
  small: boolean
  bump: boolean
}

function badge(ctx: CanvasRenderingContext2D, slot: PlayerSlot, x: number, y: number, scale: number, local: boolean) {
  const [face, shade] = chips[slot]
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(scale, scale)
  ctx.translate(-42, -24)
  paint(ctx, 'M8 2 L88 2 73 47 -4 47Z', face, 5)
  paint(ctx, 'M1 40 L74 40 71 44 0 44Z', shade)
  if (local) paint(ctx, 'M8 1 H89 L73 47 H-4Z M14 7 L4 41 H68 L80 7Z', WHITE)
  label(ctx, `P${slot}`, 42, 24, 36, 55, { fill: INK, slant: 0.16, stretch: 0.96 })
  ctx.restore()
}

function heart(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, full: boolean) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(scale, scale)
  const shape = 'M0 16 Q-27 -2 -14 -12 Q-6 -17 0 -9 Q9 -17 15 -10 Q25 -2 0 16Z'
  if (full) {
    paint(ctx, shape, '#ff434c', 3.5)
    paint(ctx, 'M-14 -2 Q-9 6 3 6 Q13 4 16 -5 Q16 2 0 13Z', '#bb234d')
    paint(ctx, 'M-11.87 -6.36 a4.2 2.7 -23 1 0 7.74 -3.28 a4.2 2.7 -23 1 0 -7.74 3.28Z', '#fff8db')
  } else {
    paint(ctx, shape, INK, 3, '#997087')
  }
  ctx.restore()
}

function health(
  ctx: CanvasRenderingContext2D,
  lives: number,
  max: number,
  x: number,
  y: number,
  pitch: number,
  numeric: boolean,
) {
  const remaining = Math.max(0, Math.min(lives, max))
  if (!remaining) {
    label(ctx, 'KO', x, y, pitch, pitch * 1.8, { fill: '#ff737a', stroke: 4 })
  } else if (numeric || max > 5) {
    heart(ctx, x - pitch * 0.5, y, pitch / 40, true)
    label(ctx, String(remaining), x + pitch * 0.48, y, pitch, pitch * 0.86, { stroke: 3 })
  } else {
    for (let i = 0; i < max; i++) {
      heart(ctx, x + (i - (max - 1) / 2) * pitch, y, pitch / 42, i < remaining)
    }
  }
}

function digits(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  width: number,
  bump = false,
) {
  const stretch = 1.04
  label(ctx, text, x, y + size / 12, size, width, { fill: '#632644', stroke: size * 0.15, stretch })
  const face = bump ? YELLOW : WHITE
  label(ctx, text, x, y, size, width, { fill: face, stroke: size * 0.022, edge: face, stretch })
}

function playerStats(
  ctx: CanvasRenderingContext2D,
  player: Player,
  max: number,
  x: number,
  local: boolean,
  { compact, small }: HudLayout,
) {
  const out = player.lives <= 0
  ctx.save()
  if (out || !player.alive || player.rejoinUntil != null) ctx.globalAlpha *= out ? 0.62 : 0.8
  badge(ctx, player.slot, x - (compact ? 48 : 51), compact ? 13 : 14, compact ? 0.44 : 0.51, local)
  ctx.restore()
  // Kills are the leaderboard stat. GameState only records points for the team.
  const kills = String(player.kills).padStart(3, '0')
  if (compact) {
    digits(ctx, kills, x - 2, 12, 23, 46)
    health(ctx, player.lives, max, x + 48, 13, 22, true)
  } else {
    digits(ctx, kills, x + 4, 13, small ? 30 : 28, 50)
    label(ctx, player.kills === 1 ? 'KILL' : 'KILLS', x + 56, 15, small ? 19 : 16, 42, {
      stroke: 3,
      fill: chips[player.slot][0],
    })
    health(ctx, player.lives, max, x - 24, 37, 22, false)
  }
}

// During the victory card the server has advanced already, but the sky and
// ships still belong to the wave that just ended.
export function displayedWave(state: GameState) {
  return Math.max(1, state.wave - Number(state.status === 'wipe_exit'))
}

/** On a phone the saucer flies through the score line. Whatever it passes steps back. */
function giveWay(ctx: CanvasRenderingContext2D, state: GameState, small: boolean, x: number, reach: number) {
  if (!small) return
  const cell = 960 / STANDARD_WIDTH
  for (const ufo of getUFOs(state.entities)) {
    if (!ufo.alive) continue
    const gap = Math.abs((ufo.x + LAYOUT.ALIEN_WIDTH / 2) * cell - x) - reach
    ctx.globalAlpha *= Math.max(0.22, Math.min(1, gap / 50))
  }
}

function waveMark(ctx: CanvasRenderingContext2D, wave: number, x: number, y: number, size: number, flanks: boolean) {
  const text = `WAVE ${String(wave).padStart(2, '0')}`
  label(ctx, text, x, y, size, size * 4.6, { stroke: size * 0.16 })
  if (!flanks) return
  // The logo's own wings, small enough to stay out of the fight.
  for (const side of [-1, 1]) {
    ctx.save()
    ctx.translate(x + side * size * 2.55, y)
    ctx.scale((side * size) / 23, size / 23)
    paint(ctx, 'M0 -5 L46 -6 12 -1.6Z', '#ffbe27')
    paint(ctx, 'M-3 2 L30 .6 -5 6.4Z', '#ff8638')
    ctx.restore()
  }
}

function solo(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  player: Player | undefined,
  { compact, small, bump }: HudLayout,
) {
  const y = compact ? 13 : 24
  const size = compact ? 25 : small ? 40 : 34
  const score = String(state.score).padStart(6, '0')
  if (player) badge(ctx, player.slot, compact ? 40 : 52, y, compact ? 0.46 : 0.64, false)
  ctx.save()
  giveWay(ctx, state, small, 140, 130)
  // A bump lights the figures. Growing them would shove the line about.
  digits(ctx, score, compact ? 118 : 168, y - 1, size, compact ? 112 : 166, bump)
  ctx.restore()
  ctx.save()
  giveWay(ctx, state, small, 856, 80)
  health(ctx, player?.lives ?? state.lives, state.maxLives, compact ? 880 : 856, y, compact ? 25 : 34, false)
  ctx.restore()
  ctx.save()
  giveWay(ctx, state, small, 480, 150)
  waveMark(ctx, displayedWave(state), 480, y, compact ? 23 : small ? 34 : 28, true)
  ctx.restore()
}

function team(ctx: CanvasRenderingContext2D, state: GameState, { compact, small, bump }: HudLayout, spare: boolean) {
  const points = String(state.score).padStart(6, '0')
  const tag = { fill: YELLOW, stroke: 3 }
  const wave = displayedWave(state)
  // An odd roster leaves one free seat for the total, balancing the two flanks.
  if (spare) {
    waveMark(ctx, wave, 480, compact ? 13 : 24, compact ? 23 : small ? 34 : 28, true)
    label(ctx, 'TEAM', compact ? 832 : 872, compact ? 13 : 11, compact ? 20 : 22, compact ? 46 : 70, tag)
    digits(ctx, points, compact ? 906 : 872, compact ? 12 : 31, compact ? 23 : 28, compact ? 92 : 140, bump)
    return
  }
  if (compact) {
    waveMark(ctx, wave, 392, 13, 23, false)
    spark(ctx, 455, 13, 4, YELLOW)
    label(ctx, 'TEAM', 493, 13, 20, 46, tag)
    digits(ctx, points, 568, 12, 23, 92, bump)
    return
  }
  waveMark(ctx, wave, 480, 13, small ? 26 : 23, true)
  label(ctx, 'TEAM', 432, 37, small ? 22 : 20, 49, tag)
  digits(ctx, points, 515, 36, 24, 100, bump)
}

/**
 * 960 logical pixels across. Desktop screens use one slim row for the whole
 * game, so nothing jumps when the saucer flies under it. Phones need larger
 * figures. They get two rows, and the saucer passes in front.
 */
export function drawCelHud(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  playerId: string | null,
  compact: boolean,
  small: boolean,
  bump: boolean,
): void {
  ctx.save()
  ctx.lineJoin = 'round'
  const height = compact ? 28 : 48
  // Cap even a tall fallback font at the start of the action.
  ctx.clip(artwork(`M0 0 H960 V${height} H0Z`))
  const shade = ctx.createLinearGradient(0, 0, 0, height)
  shade.addColorStop(0, '#090821bd')
  shade.addColorStop(0.8, '#09082188')
  shade.addColorStop(1, '#09082100')
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, 960, height)

  const players = Object.values(state.players).sort((a, b) => a.slot - b.slot)
  const layout = { compact, small, bump }
  if (players.length <= 1 && state.mode === 'solo' && !state.teamStats) {
    solo(ctx, state, players[0], layout)
  } else {
    const centers = players.length <= 2 ? [100, 860] : compact ? [74, 226, 732, 884] : [88, 260, 700, 872]
    team(ctx, state, layout, players.length % 2 === 1)
    for (const [i, player] of players.entries()) {
      playerStats(ctx, player, state.maxLives, centers[i], player.id === playerId, layout)
    }
  }
  ctx.restore()
}
