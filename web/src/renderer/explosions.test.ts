import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import fc from 'fast-check'
import { PIXEL_ART } from '../../../client-core/src/sprites/bitmaps'
import { createDefaultGameState } from '../../../shared/state-defaults'
import { ALIEN_MOVE_STEP, LAYOUT } from '../../../shared/types'
import { ExplosionSystem } from './explosions'
import { buildDrawCommands, resetEffects, type DrawCommand } from './canvasRenderer'
import { getSchemeOverride, setCurrentScheme } from './colorSchemes'

/** Returns true if all draw commands have finite coordinates, whichever naming they use. */
function allHaveFiniteCoords(cmds: DrawCommand[]): boolean {
  for (const cmd of cmds) {
    const c = cmd as any
    const x = c.x ?? c.cx
    const y = c.y ?? c.cy
    if (typeof x !== 'number' || !Number.isFinite(x)) return false
    if (typeof y !== 'number' || !Number.isFinite(y)) return false
  }
  return true
}

function kindsIn(cmds: DrawCommand[]): Set<string | undefined> {
  return new Set(cmds.map((c) => ('kind' in c ? c.kind : undefined)))
}

function fragments(commands: DrawCommand[]) {
  return commands.filter(
    (cmd): cmd is Extract<DrawCommand, { type: 'rect' }> => cmd.type === 'rect' && cmd.kind === 'explosion-debris',
  )
}

describe('alien death fragments', () => {
  afterEach(() => {
    setCurrentScheme('default')
    resetEffects()
  })

  it.each([
    ['squid', 'a', 'default'],
    ['squid', 'b', 'neon'],
    ['crab', 'a', 'retro'],
    ['crab', 'b', 'phosphor'],
    ['octopus', 'a', 'neon'],
    ['octopus', 'b', 'retro'],
  ] as const)('samples lit pixels from the last visible %s pose %s in %s', (type, pose, scheme) => {
    setCurrentScheme(scheme)
    const prev = createDefaultGameState('TEST01')
    prev.status = 'playing'
    prev.tick = 9
    prev.entities = [
      {
        kind: 'alien',
        id: 'victim',
        type,
        x: LAYOUT.ALIEN_MIN_X + (pose === 'b' ? ALIEN_MOVE_STEP : 0),
        y: LAYOUT.ALIEN_START_Y + LAYOUT.ALIEN_ROW_SPACING,
        row: 1,
        col: 0,
        points: 20,
        alive: true,
        entering: false,
      },
    ]
    const live = buildDrawCommands(prev, null).find((cmd) => cmd.type === 'sprite')
    if (!live?.gradientColors) throw new Error('Expected a live alien')
    expect(live.pixels).toBe(PIXEL_ART[type][pose])

    // With no survivors the current formation defaults to pose A.
    const dead = { ...prev, tick: prev.tick + 1, entities: [] }
    const impact = fragments(buildDrawCommands(dead, null, prev, 0.4))
    expect(impact.length).toBeGreaterThanOrEqual(14)
    expect(impact.length).toBeLessThanOrEqual(18)
    expect(new Set(impact.map((f) => [f.x, f.y].join(','))).size).toBe(impact.length)
    expect(new Set(impact.map((f) => f.fill))).toEqual(new Set(Object.values(live.gradientColors)))
    for (const f of impact) {
      expect(f.width).toBe(live.width / live.pixels[0].length)
      expect(f.height).toBe(live.height / live.pixels.length)
      const col = (f.x - live.x) / f.width
      const row = (f.y - live.y) / f.height
      expect(live.pixels[row]?.[col]).toBe(1)
      expect(f.fill).toBe(row < live.pixels.length / 2 ? live.gradientColors.bright : live.gradientColors.dark)
    }
    expect(fragments(buildDrawCommands(dead, null, prev))).toEqual(impact)
  })

  it('keeps the same flying pixels on replay and suppresses particles for reduced motion', () => {
    const system = new ExplosionSystem()
    const spawn = () => system.spawnAlien(30, 8, PIXEL_ART.crab.b, getSchemeOverride('retro').aliens.crab, 20)
    spawn()
    const start = fragments(system.getDrawCalls(20))
    const later = fragments(system.getDrawCalls(26))
    const last = fragments(system.getDrawCalls(34))
    expect(later.map((f) => f.fill)).toEqual(start.map((f) => f.fill))
    for (const [i, f] of later.entries()) {
      expect([f.x, f.y]).not.toEqual([start[i].x, start[i].y])
      expect(last[i].alpha).toBeLessThan(f.alpha!)
      expect(f).not.toHaveProperty('blur')
    }
    expect(kindsIn(system.getDrawCalls(26, true))).toEqual(new Set(['explosion-flash', 'explosion-fireball']))
    expect(fragments(system.getDrawCalls(37))).toHaveLength(0)
    system.reset()
    spawn()
    expect(fragments(system.getDrawCalls(26))).toEqual(later)
  })

  it('keeps slot-coloured player debris separate during a simultaneous alien kill', () => {
    const system = new ExplosionSystem()
    const playerColor = '#ff8800'
    system.spawn(30, LAYOUT.PLAYER_Y, 7, 2, playerColor, 5)
    const player = system.getDrawCalls(8)
    system.spawnAlien(30, 10, PIXEL_ART.squid.a, getSchemeOverride('phosphor').aliens.squid, 5)
    const combined = system.getDrawCalls(8)
    expect(combined).toEqual(expect.arrayContaining(player))
    expect(fragments(player)).toHaveLength(0)
    expect(fragments(combined).length).toBeGreaterThan(0)
    expect(combined).toContainEqual(
      expect.objectContaining({ type: 'circle', kind: 'explosion-debris', fill: playerColor }),
    )
  })
})

describe('ExplosionSystem', () => {
  let sys: ExplosionSystem

  beforeEach(() => {
    sys = new ExplosionSystem()
  })

  it('spawn adds an explosion to the system', () => {
    expect(sys.getDrawCalls(0)).toEqual([])
    sys.spawn(10, 5, 5, 2, '#ff0000', 0)
    expect(sys.getDrawCalls(0).length).toBeGreaterThan(0)
  })

  it('getDrawCalls at age 0 emits flash, fireball, shockwave, and debris', () => {
    sys.spawn(10, 5, 5, 2, '#ff0000', 0)
    const kinds = kindsIn(sys.getDrawCalls(0))
    expect(kinds.has('explosion-flash')).toBe(true) // soft glow halo
    expect(kinds.has('explosion-fireball')).toBe(true) // new: radial gradient fireball
    expect(kinds.has('explosion-shockwave')).toBe(true)
    expect(kinds.has('explosion-debris')).toBe(true)
    // No embers or smoke yet
    expect(kinds.has('explosion-ember')).toBe(false)
  })

  it('mid-life: emits embers, smoke, and fading debris (no fireball)', () => {
    sys.spawn(10, 5, 5, 2, '#ff0000', 0)
    const kinds = kindsIn(sys.getDrawCalls(14))
    expect(kinds.has('explosion-fireball')).toBe(false) // fireball ends at age 8
    expect(kinds.has('explosion-shockwave')).toBe(false) // shockwave ends at 10
    expect(kinds.has('explosion-debris')).toBe(true)
    expect(kinds.has('explosion-ember')).toBe(true)
    expect(kinds.has('explosion-smoke')).toBe(true)
  })

  it('keeps additive glow and finite gradient stops with no per-particle filters', () => {
    sys.spawn(10, 5, 5, 2, '#ff0000', 0)
    const calls = Array.from({ length: 28 }, (_, age) => sys.getDrawCalls(age)).flat()
    expect(calls).toContainEqual(expect.objectContaining({ kind: 'explosion-flash', compositeOp: 'lighter' }))
    for (const call of calls) {
      expect(call).not.toHaveProperty('blur')
      if (call.type === 'radial') expect(call.stops.every((s) => s.offset >= 0 && s.offset <= 1)).toBe(true)
    }
  })

  it('keeps debris bright until it has left the fireball, and makes the flagship’s blast larger', () => {
    const at = (age: number, power?: number) => {
      const sys = new ExplosionSystem()
      const gradient = { bright: '#ff0000', dark: '#990000' }
      sys.spawnAlien(10, 10, PIXEL_ART.crab.a, gradient, 0, power)
      return sys.getDrawCalls(age)
    }
    const debris = (calls: DrawCommand[]) =>
      calls.filter((c) => c.type === 'rect' && c.kind === 'explosion-debris') as { alpha: number }[]
    expect(debris(at(8)).every((d) => d.alpha === 1)).toBe(true)
    expect(debris(at(16)).every((d) => d.alpha < 0.2)).toBe(true)
    const fire = (calls: DrawCommand[]) =>
      calls.find((c) => c.type === 'radial' && c.kind === 'explosion-fireball') as { radius: number }
    expect(fire(at(4, 2)).radius).toBeCloseTo(2 * fire(at(4)).radius)
    expect(debris(at(4, 2)).length).toBeGreaterThan(debris(at(4)).length)
  })

  it('does not reroll smoke and embers as debris expires', () => {
    sys.spawn(10, 5, 5, 2, '#ff0000', 0)
    const particles = (tick: number) =>
      sys
        .getDrawCalls(tick)
        .filter(
          (c) =>
            (c.type === 'radial' && c.kind === 'explosion-smoke') ||
            (c.type === 'circle' && c.kind === 'explosion-ember'),
        )
    const before = particles(16)
    const after = particles(17)
    expect(after).toHaveLength(before.length)
    expect(after).toEqual(particles(17))
    for (const [i, c] of after.entries()) {
      const prev = before[i]
      if (!('cx' in c && 'cx' in prev)) throw new Error('Expected particles')
      expect(Math.abs(c.cx - prev.cx)).toBeLessThan(2)
      expect(Math.abs(c.cy - prev.cy)).toBeLessThan(6)
    }
  })

  it('limits reduced motion to fading light at a fixed radius', () => {
    sys.spawn(10, 5, 5, 2, '#ff0000', 0)
    const start = sys.getDrawCalls(0, true)
    const later = sys.getDrawCalls(5, true)
    expect(kindsIn(start)).toEqual(new Set(['explosion-flash', 'explosion-fireball']))
    for (const [i, cmd] of start.entries()) {
      const faded = later[i]
      if (cmd.type !== 'radial' || faded.type !== 'radial') throw new Error('Expected radial glow')
      expect(faded.radius).toBe(cmd.radius)
      expect(faded.stops[0].alpha).toBeLessThan(cmd.stops[0].alpha)
    }
  })

  it('emits smoke cloud that lingers', () => {
    sys.spawn(10, 5, 5, 2, '#aa0000', 0)
    // At age 6 smoke is present
    expect(kindsIn(sys.getDrawCalls(6)).has('explosion-smoke')).toBe(true)
    // At age 20 smoke should still be present
    expect(kindsIn(sys.getDrawCalls(20)).has('explosion-smoke')).toBe(true)
    // Past lifetime, nothing
    sys.prune(40)
    expect(sys.getDrawCalls(40)).toEqual([])
  })

  it('getDrawCalls past total lifetime returns empty after prune', () => {
    sys.spawn(10, 5, 5, 2, '#ff0000', 0)
    sys.prune(30)
    expect(sys.getDrawCalls(30)).toEqual([])
  })

  it('prune removes old explosions', () => {
    sys.spawn(10, 5, 5, 2, '#ff0000', 0)
    sys.spawn(20, 10, 5, 2, '#00ff00', 20)
    sys.prune(40)
    const kinds = kindsIn(sys.getDrawCalls(40))
    // First explosion (age 40, past lifetime) gone — no fireball at tick 40
    expect(kinds.has('explosion-fireball')).toBe(false)
  })

  it('reset clears all', () => {
    sys.spawn(10, 5, 5, 2, '#ff0000', 0)
    sys.spawn(20, 10, 5, 2, '#00ff00', 5)
    sys.reset()
    expect(sys.getDrawCalls(0)).toEqual([])
    expect(sys.getDrawCalls(10)).toEqual([])
  })

  it('uses smooth canvas primitives (radial / circle), not just rects', () => {
    // Regression guard: the previous implementation emitted only `type: 'rect'`
    // which looked pixellated. Verify at least one radial or circle command.
    sys.spawn(10, 5, 5, 2, '#ff0000', 0)
    const cmds = sys.getDrawCalls(0)
    const types = new Set(cmds.map((c) => c.type))
    const hasSmoothPrimitive = types.has('radial') || types.has('circle')
    expect(hasSmoothPrimitive).toBe(true)
  })

  it('fireball has a radial gradient with multiple stops (smooth falloff)', () => {
    sys.spawn(10, 5, 5, 2, '#ff0000', 0)
    const cmds = sys.getDrawCalls(0)
    const fireball = cmds.find((c) => 'kind' in c && c.kind === 'explosion-fireball')
    expect(fireball).toBeDefined()
    expect(fireball!.type).toBe('radial')
    const radial = fireball as Extract<DrawCommand, { type: 'radial' }>
    expect(radial.stops.length).toBeGreaterThanOrEqual(4) // hot → cool falloff
    // Alpha in the first stop is bright but never 1.0 (not retina-burn white)
    expect(radial.stops[0].alpha).toBeLessThanOrEqual(0.95)
    // Outer edge fades to 0
    expect(radial.stops[radial.stops.length - 1].alpha).toBe(0)
  })

  it('PBT: for any spawn position, all draw calls have finite coords', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 119 }),
        fc.integer({ min: 0, max: 35 }),
        fc.integer({ min: 0, max: 25 }),
        (x, y, age) => {
          const s = new ExplosionSystem()
          s.spawn(x, y, 5, 2, '#ff00ff', 0)
          const cmds = s.getDrawCalls(age)
          expect(allHaveFiniteCoords(cmds)).toBe(true)
        },
      ),
    )
  })
})
