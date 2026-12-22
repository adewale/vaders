import { expect, it } from 'vitest'
import { heroScale } from './celHeroes'

it('gives way to the menu and always fits beside it', () => {
  // The stylesheet swaps in the small parade below 1080 pixels.
  expect(heroScale(1079, 800)).toBe(0)
  expect(heroScale(390, 844)).toBe(0)
  for (const [width, height] of [
    [1080, 720],
    [1440, 900],
    [3840, 2160],
    [2560, 600],
  ]) {
    const scale = heroScale(width, height)
    expect(scale).toBeGreaterThan(0)
    expect(420 * scale).toBeLessThanOrEqual((width - 740) / 2)
    expect(900 * scale).toBeLessThanOrEqual(height)
  }
  // A full scoreboard is wider, so its flanks shrink or go.
  expect(heroScale(1440, 900, 1000)).toBeLessThan(heroScale(1440, 900))
  expect(heroScale(1280, 720, 1000)).toBe(0)
})
