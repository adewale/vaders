import { describe, expect, it } from 'vitest'
import { PIXEL_ART } from '../../../client-core/src/sprites/bitmaps'
import { COLORS } from '../../../client-core/src/sprites/colors'
import { LAYOUT, STANDARD_WIDTH, type GameState } from '../../../shared/types'
import { coopState } from '../testing/coopFixture'
import { CELL_H, CELL_W, type DrawCommand } from './canvasRenderer'
import { emitShipIndicators } from './shipIndicators'

const top = LAYOUT.PLAYER_Y * CELL_H
const hullWidth = LAYOUT.PLAYER_WIDTH * CELL_W
const hullHeight = LAYOUT.PLAYER_HEIGHT * CELL_H
type Sprite = Extract<DrawCommand, { type: 'sprite' }>

function indicators(state: GameState, smallScreen: boolean, reduceMotion?: boolean) {
  const commands: DrawCommand[] = []
  const ships = Object.values(state.players).filter((player) => player.alive)
  emitShipIndicators(commands, state, ships, 'player-2', smallScreen, CELL_W, CELL_H, reduceMotion)
  return commands
}

function rects(commands: DrawCommand[], kind: string) {
  return commands.filter((c): c is Extract<DrawCommand, { type: 'rect' }> => c.type === 'rect' && c.kind === kind)
}

function painted(sprite: Sprite, x: number, y: number) {
  const row = Math.floor(((y - sprite.y) * sprite.pixels.length) / sprite.height)
  const col = Math.floor(((x - sprite.x) * sprite.pixels[0].length) / sprite.width)
  return sprite.pixels[row]?.[col] === 1
}

describe('local cockpit', () => {
  it.each([false, true])('fits the outlined chevron inside the production hull (small screen %s)', (small) => {
    const state = coopState(4)
    for (const player of Object.values(state.players)) player.x = LAYOUT.PLAYER_MAX_X
    const commands = indicators(state, small)
    const sprites = commands.filter((c): c is Sprite => c.type === 'sprite')
    expect(sprites.map((s) => s.kind)).toEqual(['player-local-keyline', 'player-local-marker'])
    const [back, marker] = sprites
    expect(marker.color).toBe('#ffffff')
    expect(back.color).toBe('#070b1c')
    expect(marker.width).toBeGreaterThanOrEqual(small ? 18 : 14)
    expect(marker.height).toBeGreaterThanOrEqual(small ? 10 : 8)
    expect(back.width).toBeLessThanOrEqual(hullWidth / 2)
    expect(back.y).toBeGreaterThanOrEqual(top + hullHeight / PIXEL_ART.player.length)
    expect(back.y + back.height).toBeLessThanOrEqual(top + (5 * hullHeight) / 8)
    const left = (state.players['player-2'].x + 0.5) * CELL_W - hullWidth / 2
    const center = left + hullWidth / 2
    expect(painted(marker, center, marker.y)).toBe(true)
    expect(painted(marker, center, marker.y + marker.height - 1)).toBe(false)
    for (let y = back.y; y < back.y + back.height; y++) {
      for (let x = back.x; x < back.x + back.width; x++) {
        if (painted(back, x, y)) {
          const row = Math.floor(((y - top) * PIXEL_ART.player.length) / hullHeight)
          const col = Math.floor(((x - left) * PIXEL_ART.player[0].length) / hullWidth)
          expect(PIXEL_ART.player[row][col]).toBe(1)
        }
        if (painted(marker, x, y)) {
          expect(painted(back, x - 1, y) && painted(back, x + 1, y)).toBe(true)
          expect(painted(back, x, y - 1) && painted(back, x, y + 1)).toBe(true)
        }
      }
    }
    const badges = rects(commands, 'player-overlap-badge')
    expect(badges.map((c) => c.fill)).toEqual(Object.values(COLORS.player))
    expect(rects(commands, 'player-local-underline')[0].x).toBe(badges[1].x)
  })
})

describe('shield brackets', () => {
  it.each([false, true])('contracts symmetrically over the configured duration (small screen %s)', (small) => {
    const state = coopState(2)
    const local = state.players['player-2']
    state.config = { ...state.config, invulnerabilityTicks: 24 }
    local.invulnerableUntilTick = 124
    local.x = LAYOUT.PLAYER_MIN_X
    const at = (tick: number) => rects(indicators({ ...state, tick }, small), 'player-shield-bubble')
    const full = at(100)
    expect(at(50)).toEqual(full)
    const spans = new Set<number>()
    let previous = hullWidth
    for (let tick = 100; tick < 124; tick++) {
      const brackets = at(tick)
      expect(brackets).toHaveLength(4)
      const left = Math.min(...brackets.map((c) => c.x))
      const right = Math.max(...brackets.map((c) => c.x + c.width))
      expect(left + right).toBe(2 * (local.x + 0.5) * CELL_W)
      expect(right - left).toBeLessThanOrEqual(previous)
      spans.add(right - left)
      previous = right - left
      for (const c of brackets) {
        expect(c.x >= 0 && c.x + c.width <= STANDARD_WIDTH * CELL_W).toBe(true)
        expect(Math.min(c.width, c.height)).toBeGreaterThanOrEqual(small ? 5 : 4)
      }
    }
    expect(spans.size).toBeGreaterThanOrEqual(4)
    expect(at(124)).toEqual([])
    const halfway = at(112)
    state.config = { ...state.config, invulnerabilityTicks: 12 }
    expect(at(112)).toEqual(full)
    expect(at(118)).toEqual(halfway)
  })

  it('holds the full brackets still in reduced motion and clears just the expiring shield in a stack', () => {
    const state = coopState(2)
    const local = state.players['player-2']
    const other = state.players['player-1']
    local.x = other.x
    local.invulnerableUntilTick = 55
    other.invulnerableUntilTick = 60
    const at = (tick: number) => indicators({ ...state, tick }, true, true)
    const start = at(40)
    expect(rects(start, 'player-shield-bubble')).toHaveLength(4)
    expect(rects(start, 'player-shield-tab')).toHaveLength(2)
    expect(at(54)).toEqual(start)
    const expired = at(55)
    expect(rects(expired, 'player-shield-bubble')).toEqual([])
    expect(rects(expired, 'player-shield-tab')).toHaveLength(1)
    expect(expired.some((c) => 'kind' in c && c.kind === 'player-shield-label')).toBe(false)
    expect(expired.filter((c) => c.type === 'sprite')).toEqual(start.filter((c) => c.type === 'sprite'))
  })
})
