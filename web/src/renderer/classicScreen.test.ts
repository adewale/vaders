import { afterEach, describe, expect, it, vi } from 'vitest'
import { drawScanlines } from './crtEffect'
import { showGrid, wholeSteps } from './classicScreen'

type Drawn = [source: { width: number }, smooth: boolean, ...size: number[]]
function screen(width: number, height: number) {
  const drawn: Drawn[] = []
  const ctx = {
    canvas: { width, height },
    imageSmoothingEnabled: true,
    setTransform: vi.fn(),
    drawImage(source: HTMLCanvasElement, _x: number, _y: number, w: number, h: number) {
      drawn.push([{ width: source.width }, this.imageSmoothingEnabled, w, h])
    },
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, drawn }
}
const grid = { width: 960, height: 576 } as HTMLCanvasElement

describe('Classic on the screen', () => {
  afterEach(() => vi.restoreAllMocks())

  it('enlarges by the whole number above, so the last step only ever shrinks', () => {
    expect([0.4, 1, 1.07, 1.6, 2, 2.6, 3, 3.6].map(wholeSteps)).toEqual([1, 1, 2, 2, 2, 3, 3, 3])
  })

  it('goes by way of hard pixels for a size in between, and straight there otherwise', () => {
    const between = screen(0, 0)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(between.ctx as never)
    const wide = screen(1157, 694)
    showGrid(wide.ctx, grid)
    expect(between.drawn).toEqual([[{ width: 960 }, false, 1920, 1152]])
    expect(wide.drawn).toEqual([[{ width: 1920 }, true, 1157, 694]])

    const double = screen(1920, 1152)
    showGrid(double.ctx, grid)
    expect(double.drawn).toEqual([[{ width: 960 }, false, 1920, 1152]])
    expect(double.ctx.setTransform).toHaveBeenCalledWith(1, 0, 0, 1, 0, 0)

    const small = screen(480, 288)
    showGrid(small.ctx, grid)
    expect(small.drawn).toEqual([[{ width: 960 }, true, 480, 288]])
  })

  it('draws scan lines a whole number of screen pixels apart', () => {
    for (const [row, period] of [
      [1, 2],
      [1.2, 2],
      [1.3, 3],
      [1.6, 3],
      [2.6, 5],
    ]) {
      const lines: number[][] = []
      const ctx = { fillRect: (...line: number[]) => lines.push(line) } as unknown as CanvasRenderingContext2D
      drawScanlines(ctx, 100, 30, 0, 1, row)
      expect(lines.map(([, y]) => y)).toEqual(Array.from({ length: Math.ceil(30 / period) }, (_, i) => i * period))
      expect(new Set(lines.map(([, , , h]) => h))).toEqual(new Set([period / 2]))
    }
  })
})
