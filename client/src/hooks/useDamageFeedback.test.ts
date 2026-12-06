import { describe, test, expect } from 'bun:test'
import { damageFeedbackFrame, TUI_DAMAGE_SHAKE_PATTERN, TUI_DAMAGE_FLASH_TICKS } from './useDamageFeedback'

describe('damageFeedbackFrame', () => {
  test('no hit, no feedback', () => {
    expect(damageFeedbackFrame(null, false)).toEqual({ shakeDx: 0, flash: false })
  })

  test('shakes one column per tick, then settles', () => {
    const dxs = Array.from({ length: 8 }, (_, t) => damageFeedbackFrame(t, false).shakeDx)
    expect(dxs.slice(0, TUI_DAMAGE_SHAKE_PATTERN.length)).toEqual([...TUI_DAMAGE_SHAKE_PATTERN])
    expect(dxs.slice(TUI_DAMAGE_SHAKE_PATTERN.length).every((d) => d === 0)).toBe(true)
    expect(dxs.every((d) => Math.abs(d) <= 1)).toBe(true)
  })

  test('border flash lasts TUI_DAMAGE_FLASH_TICKS', () => {
    expect(damageFeedbackFrame(0, false).flash).toBe(true)
    expect(damageFeedbackFrame(TUI_DAMAGE_FLASH_TICKS - 1, false).flash).toBe(true)
    expect(damageFeedbackFrame(TUI_DAMAGE_FLASH_TICKS, false).flash).toBe(false)
  })

  test('the flash lasts at least 3 ticks so a terminal draws it', () => {
    expect(TUI_DAMAGE_FLASH_TICKS).toBeGreaterThanOrEqual(3)
  })

  test('reduce-motion removes the shake but keeps the flash', () => {
    for (let t = 0; t < 10; t++) {
      const f = damageFeedbackFrame(t, true)
      expect(Math.abs(f.shakeDx)).toBe(0)
      expect(f.flash).toBe(damageFeedbackFrame(t, false).flash)
    }
  })
})
