import { describe, expect, test } from 'bun:test'
import { WIPE_TIMING } from '../../../shared/types'
import { StarfieldSystem } from './starfield'
import { createDefaultGameState } from '../../../shared/state-defaults'
import { finalHitFrame } from './finalHit'
import { clearCountdown, WAVE_COLORS, waveClearFrame, waveColors } from './waveTheme'

describe('wave colours and clear', () => {
  test('the impact leads the salute without extending the wipe or restarting after a rescue', () => {
    const hit = { id: 'last', x: 33, y: 10, tick: 70 }
    const exit = (age: number) => ({
      ...createDefaultGameState('MIX123'),
      status: 'wipe_exit' as const,
      wave: 9,
      finalHit: hit,
      tick: hit.tick + age,
      wipeTicksRemaining: WIPE_TIMING.EXIT_TICKS - age,
    })
    const frame = finalHitFrame(exit(0), false)!
    expect(frame).toMatchObject({ x: 36.5, y: 11, color: waveColors(8)[1] })
    expect(finalHitFrame(exit(0), false, 0.5)!.radius).toBeGreaterThan(frame.radius)
    expect(finalHitFrame(exit(5), true)).toEqual(finalHitFrame(exit(0), true))
    expect(finalHitFrame(exit(6), true)).toBeNull()
    expect(clearCountdown(exit(5))).toBeNull()
    expect(clearCountdown(exit(6))).toBe(WIPE_TIMING.EXIT_TICKS)
    expect(clearCountdown(exit(WIPE_TIMING.EXIT_TICKS))).toBe(0)
    const rescued = { ...exit(0), tick: hit.tick + 24 }
    expect(clearCountdown(rescued)).toBe(WIPE_TIMING.EXIT_TICKS)
    expect(finalHitFrame(rescued, false)).toBeNull()
    expect(finalHitFrame({ ...exit(0), status: 'playing', wave: 8 }, false)).toEqual(frame)
  })
  test('the eight tints cycle without displacing stars or dropping the slow-tick cache', () => {
    const stars = new StarfieldSystem()
    const palettes = new Set<string>()
    const first = stars.getCells(1, 1)
    for (let wave = 1; wave <= 8; wave++) {
      const cells = stars.getCells(1, wave)
      expect(cells).toBe(stars.getCells(2, wave))
      expect(cells.map(({ x, y }) => [x, y])).toEqual(first.map(({ x, y }) => [x, y]))
      palettes.add(cells.map((s) => s.color).join())
      expect(waveColors(wave)).toEqual(WAVE_COLORS[wave - 1])
    }
    expect(palettes.size).toBe(8)
    expect(stars.getCells(1, 9)).toEqual(first)
    expect(waveColors(9)).toBe(waveColors(1))
    expect(stars.getCells(42, 9)).not.toEqual(first)
  })
  test('chapter salutes use all eight colours, stay above the barriers and finish inside the exit', () => {
    const colors = new Set<string>()
    for (let ticks = WIPE_TIMING.EXIT_TICKS; ticks >= 0; ticks--) {
      const frame = waveClearFrame(9, ticks, false)
      expect(frame).toEqual(waveClearFrame(9, ticks, false))
      expect(frame.sparks.length).toBeLessThanOrEqual(48)
      for (const s of frame.sparks) {
        expect(s.x > 0 && s.x < 1 && s.y > 0 && s.y < 25 / 36).toBe(true)
        colors.add(s.color)
      }
    }
    expect(colors).toEqual(new Set(WAVE_COLORS.flat()))
    const regular = waveClearFrame(8, WIPE_TIMING.EXIT_TICKS - 15, false)
    expect(new Set(regular.sparks.map((s) => s.color))).toEqual(new Set([...waveColors(7), ...waveColors(8)]))
    expect(waveClearFrame(9, 1, false).sparks).toHaveLength(0)
    expect(waveClearFrame(9, 30, true)).toEqual({ sparks: [], alpha: 1, color: waveColors(8)[1] })
  })
})
