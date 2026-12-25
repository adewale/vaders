// Classic is painted on its own 960×576 grid. A window is rarely a whole number
// of times larger, and stretching the grid to fit makes some pixels wider than
// others. So enlarge it a whole number of times first, then shrink it to fit.

/** Beyond this a stretched pixel is off by too little to see, and more would cost a lot. */
export const MOST_DENSE = 4

let enlarged: CanvasRenderingContext2D | null | undefined

/** How many times to enlarge the grid before it is fitted to `density` times its size. */
export const wholeSteps = (density: number) => Math.min(3, Math.max(1, Math.ceil(density - 0.001)))

/** Show a finished grid on a canvas that is as large as the window needs. */
export function showGrid(ctx: CanvasRenderingContext2D, grid: HTMLCanvasElement): void {
  const { width, height } = ctx.canvas
  const density = width / grid.width
  const steps = wholeSteps(density)
  let source = grid
  if (steps > 1 && Math.abs(density - steps) > 0.001) {
    enlarged ??= document.createElement('canvas').getContext('2d')
    if (enlarged) {
      source = enlarged.canvas
      if (source.width !== grid.width * steps || source.height !== grid.height * steps) {
        source.width = grid.width * steps
        source.height = grid.height * steps
      }
      enlarged.imageSmoothingEnabled = false
      enlarged.drawImage(grid, 0, 0, source.width, source.height)
    }
  }
  // Cel leaves the canvas scaled when the style is changed.
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  // A whole number of times needs no smoothing.
  ctx.imageSmoothingEnabled = source !== grid || density < 1
  ctx.drawImage(source, 0, 0, width, height)
}
