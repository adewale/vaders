import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { PIXEL_ART } from '../../../client-core/src/sprites/bitmaps'
import { COLORS } from '../../../client-core/src/sprites/colors'
import { LAYOUT, STANDARD_HEIGHT, STANDARD_WIDTH } from '../../../shared/types'
import { coopBullet, coopState } from '../testing/coopFixture'
import { buildDrawCommands, CELL_H, CELL_W, resetEffects, setReduceMotion, type DrawCommand } from './canvasRenderer'

beforeEach(() => resetEffects())
afterEach(() => setReduceMotion(false))

function rects(commands: DrawCommand[], kind: string) {
  return commands.filter((c): c is Extract<DrawCommand, { type: 'rect' }> => c.type === 'rect' && c.kind === kind)
}

function find(commands: DrawCommand[], kind: string) {
  return commands.find((c) => 'kind' in c && c.kind === kind)
}

function shipSprites(commands: DrawCommand[]) {
  return commands.filter(
    (c): c is Extract<DrawCommand, { type: 'sprite' }> => c.type === 'sprite' && Object.is(c.pixels, PIXEL_ART.player),
  )
}

function expectLabelsFit(commands: DrawCommand[], count: number) {
  const labels = rects(commands, 'player-label-back')
  expect(labels).toHaveLength(count)
  let right = 0
  for (const label of labels) {
    expect(label.x).toBeGreaterThan(right)
    expect(label.y).toBeGreaterThan((LAYOUT.PLAYER_Y + LAYOUT.PLAYER_HEIGHT) * CELL_H)
    expect(label.y + label.height).toBeLessThanOrEqual(STANDARD_HEIGHT * CELL_H)
    right = label.x + label.width
  }
  expect(right).toBeLessThan(STANDARD_WIDTH * CELL_W)
}

describe('live projectile and ship visibility', () => {
  it('draws opaque enemy cores over debris, following interpolation and clearing adjacent fins', () => {
    const shot = coopBullet(1, { id: 'enemy', ownerId: null, dy: 1, x: 24, y: 30 })
    const prev = coopState(2, { tick: 9, entities: [shot] })
    const state = coopState(2, {
      tick: 10,
      entities: [
        { ...shot, y: 31 },
        { ...shot, id: 'next', x: 25, y: 31 },
      ],
    })
    state.players['player-1'].alive = false
    const commands = buildDrawCommands(state, 'player-2', prev, 0.4, 0.75)
    const cores = rects(commands, 'bullet-enemy-core')
    expect(cores).toHaveLength(2)
    const core = cores[0]
    expect(core.x + core.width / 2).toBe(24.5 * CELL_W)
    expect(core.y + core.height / 2).toBe(31.25 * CELL_H)
    expect(core.alpha ?? 1).toBe(1)
    expect(core.fill).toBe('#fff9bc')
    expect(rects(commands, 'bullet-enemy-outline')[0].fill).toBe('#170616')
    expect(find(commands, 'explosion-debris')).toBeDefined()
    for (const [i, c] of commands.entries()) {
      if ('kind' in c && (c.kind?.startsWith('explosion-') || c.kind === 'bullet-enemy-fin')) {
        expect(i).toBeLessThan(commands.indexOf(core))
      }
    }
    const desktop = buildDrawCommands(state, 'player-2', prev, 1, 0.75)
    expect(core.width).toBeGreaterThan(rects(desktop, 'bullet-enemy-core')[0].width)
    expect(rects(buildDrawCommands({ ...state, tick: 11 }, null, prev, 0.4, 0.75), 'bullet-enemy-core')).toEqual(cores)
  })

  it.each([2, 3, 4] as const)('identifies all %i stacked ships at either edge, without displacing hulls', (count) => {
    for (const x of [LAYOUT.PLAYER_MIN_X, 60, LAYOUT.PLAYER_MAX_X]) {
      const state = coopState(count)
      for (const player of Object.values(state.players)) player.x = x
      const commands = buildDrawCommands(state, 'player-1', null, 0.38)
      expectLabelsFit(commands, count)
      const hulls = shipSprites(commands)
      expect(hulls).toHaveLength(count)
      for (const hull of hulls) expect(hull).toMatchObject({ x: (x - 3) * CELL_W, width: 7 * CELL_W })
      expect(hulls.at(-1)).toMatchObject({ color: COLORS.player[1] })
      const badges = rects(commands, 'player-overlap-badge')
      expect(badges.map((c) => c.fill)).toEqual(Object.values(COLORS.player).slice(0, count))
      const digits = commands.filter((c) => c.type === 'text' && c.kind === 'player-overlap-number')
      expect(digits).toHaveLength(count)
      for (const [i, digit] of digits.entries()) {
        expect(digit).toMatchObject({ text: String(i + 1), x: badges[i].x + badges[i].width / 2 })
      }
      expect(find(commands, 'player-local-underline')).toMatchObject({ x: badges[0].x })
      const marker = find(commands, 'player-local-marker')
      if (marker?.type !== 'sprite') throw new Error('Missing chevron')
      expect(Math.abs(marker.x + marker.width / 2 - (x + 0.5) * CELL_W)).toBeLessThanOrEqual(0.5)
      const reversed = Object.fromEntries(Object.entries(state.players).reverse())
      const again = buildDrawCommands({ ...state, players: reversed, tick: 9 }, 'player-1', null, 0.38)
      expect(find(again, 'player-local-marker')).toEqual(marker)
      expect(rects(again, 'player-overlap-badge')).toEqual(badges)
    }
  })

  it('handles separate clusters and partial overlap, suppressing badges for clear or dead ships', () => {
    const state = coopState(4)
    const players = Object.values(state.players)
    players.forEach((p, i) => {
      p.x = [3, 9, 116, 116][i]
    })
    const commands = buildDrawCommands(state, null, null, 0.4)
    expectLabelsFit(commands, 4)
    expect(find(commands, 'player-local-marker')).toBeUndefined()
    players[1].x++
    players[2].alive = false
    const clear = buildDrawCommands(state, players[2].id)
    expect(find(clear, 'player-overlap-badge')).toBeUndefined()
    expect(find(clear, 'player-local-marker')).toBeUndefined()
    expect(find(clear, 'player-respawn-label')).toBeUndefined()
  })

  it('uses the local respawn deadline and the exclusive shield deadline, even in a stack', () => {
    const state = coopState(4, { tick: 40 })
    state.config = { ...state.config, tickIntervalMs: 50 }
    for (const player of Object.values(state.players)) player.x = LAYOUT.PLAYER_MAX_X
    const local = state.players['player-3']
    local.alive = false
    local.respawnAtTick = 53
    const render = (tick: number) => buildDrawCommands({ ...state, tick }, local.id, null, 0.4)
    const waiting = render(40)
    expectLabelsFit(waiting, 4)
    expect(find(waiting, 'player-respawn-label')).toMatchObject({ text: 'RESPAWN 0.7s' })
    expect(find(waiting, 'player-local-marker')).toBeUndefined()
    expect(find(buildDrawCommands(state, 'player-1'), 'player-respawn-label')).toBeUndefined()
    expect(find(render(52), 'player-respawn-label')).toMatchObject({ text: 'RESPAWN 0.1s' })
    local.alive = true
    local.respawnAtTick = null
    local.invulnerableUntilTick = 68
    const shielded = render(67)
    expectLabelsFit(shielded, 4)
    expect(find(shielded, 'player-shield-label')).toMatchObject({ text: 'SHIELD' })
    expect(find(shielded, 'player-respawn-label')).toBeUndefined()
    expect(find(shielded, 'player-local-marker')).toBeDefined()
    expect(rects(shielded, 'player-shield-tab')).toHaveLength(1)
    const normal = render(68)
    expect(find(normal, 'player-shield-label')).toBeUndefined()
    expect(find(normal, 'player-shield-bubble')).toBeUndefined()
    expect(find(normal, 'player-local-marker')).toEqual(find(shielded, 'player-local-marker'))
    expect(shipSprites(normal).at(-1)?.gradientColors).not.toEqual(shipSprites(shielded).at(-1)?.gradientColors)
  })

  it('keeps a stacked teammate’s shield on that slot, away from the vulnerable local hull', () => {
    const state = coopState(2)
    state.players['player-1'].x = state.players['player-2'].x
    state.players['player-2'].invulnerableUntilTick = 15
    const commands = buildDrawCommands(state, 'player-1')
    expect(find(commands, 'player-shield-bubble')).toBeUndefined()
    expect(find(commands, 'player-shield-label')).toBeUndefined()
    expect(find(commands, 'player-shield-tab')).toMatchObject({ x: rects(commands, 'player-overlap-badge')[1].x })
  })

  it('re-arms death feedback after respawn without needing a match reset', () => {
    const alive = coopState(2, { tick: 5 })
    const dead = coopState(2, { tick: 6 })
    dead.players['player-1'].alive = false
    buildDrawCommands(dead, 'player-1', alive)
    const back = { ...alive, tick: 36 }
    expect(find(buildDrawCommands(back, 'player-1', dead), 'explosion-fireball')).toBeUndefined()
    const hit = buildDrawCommands({ ...dead, tick: 55 }, 'player-1', back)
    expect(find(hit, 'explosion-fireball')).toBeDefined()
  })

  it('keeps shield, hull and shot cues steady with reduced motion', () => {
    setReduceMotion(true)
    const state = coopState(2, { entities: [coopBullet(1, { id: 'a', ownerId: null, dy: 1 })] })
    state.players['player-2'].invulnerableUntilTick = 55
    const cues = (tick: number) =>
      buildDrawCommands({ ...state, tick }, 'player-2').filter(
        (c) => c.type === 'sprite' || ('kind' in c && (c.kind?.startsWith('player-') || c.kind?.startsWith('bullet-'))),
      )
    const start = cues(10)
    expect(find(start, 'bullet-enemy-core')).toBeDefined()
    expect(find(start, 'player-shield-bubble')).toBeDefined()
    expect(find(start, 'bullet-ember')).toBeUndefined()
    expect(cues(21)).toEqual(start)
  })
})
