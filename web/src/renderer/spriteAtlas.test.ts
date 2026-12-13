import { describe, it, expect, beforeEach, vi } from 'vitest'
import { getSpriteImage, _clearAtlasCacheForTests, _getAtlasCacheSizeForTests } from './spriteAtlas'
import { SPRITE_SIZE } from '../../../client-core/src/sprites/bitmaps'
import { CELL_W, CELL_H } from './canvasRenderer'

describe('sprite atlas', () => {
  beforeEach(() => {
    _clearAtlasCacheForTests()
  })

  it.for(['a', 'b'] as const)('clears only eyes and windows in frame %s', (frame, { onTestFinished }) => {
    const ctx = { fillRect: vi.fn(), clearRect: vi.fn() }
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext = () => ctx
      },
    )
    onTestFinished(() => {
      _clearAtlasCacheForTests()
      vi.unstubAllGlobals()
    })

    // Each pixel in the original 14×8 artwork covers 4×4 atlas pixels.
    function check(type: Parameters<typeof getSpriteImage>[0], row = 0, columns: number[] = []) {
      ctx.fillRect.mockClear()
      ctx.clearRect.mockClear()
      getSpriteImage(type, frame, '#ff8888', '#aa1111')
      expect(ctx.fillRect, type).toHaveBeenCalled()
      expect(ctx.clearRect.mock.calls, type).toEqual(columns.map((x) => [x * 4, row * 4, 4, 4]))
    }

    check('squid', 3, [4, 5, 8, 9])
    check('octopus', 2, [4, 5, 8, 9])
    check('crab', 3, [3, 10])
    check('ufo', 2, frame === 'a' ? [4, 5, 8, 9] : [4, 6, 7, 9])
    check('player')
  })

  it('keeps the base opaque and softens only the two bevel corners', ({ onTestFinished }) => {
    const marks = new Set<string>()
    const ctx = {
      globalAlpha: 1,
      clearRect: vi.fn(),
      fillRect(x: number, y: number, w: number, h: number) {
        // Compare every mark relative to its 4×4 cell.
        marks.add(`${w}×${h} at ${x % 4},${y % 4} alpha ${this.globalAlpha}`)
      },
    }
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext = () => ctx
      },
    )
    onTestFinished(() => {
      _clearAtlasCacheForTests()
      vi.unstubAllGlobals()
    })

    getSpriteImage('squid', 'a', '#ff8888', '#aa1111')
    expect(marks).toEqual(new Set(['4×4 at 0,0 alpha 1', '1×1 at 0,0 alpha 0.45', '1×1 at 3,3 alpha 0.45']))
    expect(ctx.globalAlpha).toBe(1)
  })

  it('returns a canvas-like image with dimensions matching sprite * cell', () => {
    const img = getSpriteImage('squid', 'a', '#ff8888', '#aa1111')
    expect(img).not.toBeNull()
    if (!img) return
    const expectedW = SPRITE_SIZE.alien.width * CELL_W
    const expectedH = SPRITE_SIZE.alien.height * CELL_H
    expect(img.width).toBe(expectedW)
    expect(img.height).toBe(expectedH)
  })

  it('produces cached identical output for same inputs', () => {
    const a = getSpriteImage('squid', 'a', '#ff8888', '#aa1111')
    const b = getSpriteImage('squid', 'a', '#ff8888', '#aa1111')
    // Same object reference indicates caching
    expect(a).toBe(b)
  })

  it('different inputs produce different cached entries', () => {
    const a = getSpriteImage('squid', 'a', '#ff8888', '#aa1111')
    const b = getSpriteImage('squid', 'b', '#ff8888', '#aa1111')
    expect(a).not.toBe(b)
  })

  it('evicts LRU entries when cache exceeds 24', () => {
    // Fill past capacity with distinct keys
    const colors: string[] = []
    for (let i = 0; i < 30; i++) {
      const hex = `#${i.toString(16).padStart(2, '0')}0000`
      colors.push(hex)
      getSpriteImage('squid', 'a', hex, '#000000')
    }
    // Cache should cap at 24
    expect(_getAtlasCacheSizeForTests()).toBeLessThanOrEqual(24)
  })

  it('uses different cache entries for different types', () => {
    const squid = getSpriteImage('squid', 'a', '#ff8888', '#aa1111')
    const crab = getSpriteImage('crab', 'a', '#ff8888', '#aa1111')
    expect(squid).not.toBe(crab)
  })
})
