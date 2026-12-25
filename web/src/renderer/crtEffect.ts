// web/src/renderer/crtEffect.ts
// CRT post-processing: horizontal scanlines + subtle bloom.
// Applied after all other draw commands to give the rendered frame a CRT feel.
//
// Scanline intensity "breathes" over time — a slow sin(tick * 0.01) modulation
// varies the per-line alpha between ~0.10 and ~0.20 so the CRT feels alive.

let crtEnabled = true

export function setCRTEnabled(enabled: boolean): void {
  crtEnabled = enabled
}

export function isCRTEnabled(): boolean {
  return crtEnabled
}

/**
 * Compute the current scanline alpha for the given tick.
 * Returns a value in ~[0.10, 0.20] following a slow sine wave.
 * Exposed for tests and exploratory tooling.
 */
export function getScanlineAlpha(tick: number): number {
  const base = 0.15
  const amp = 0.05
  return base + Math.sin(tick * 0.01) * amp
}

// How much of the pattern a board of this size can carry, 0 to 1. Two rows
// collapse into one display pixel at half scale. Fade before that, or it bands.
const detailAt = (displayScale: number) => Math.max(0, Math.min(1, displayScale * 2 - 1))

/**
 * Darken every other row. `row` is a grid row's height in screen pixels: the
 * lines then repeat over a whole number of them, so all are equally thick.
 *
 * @param tick Optional game tick used to modulate scanline intensity. When
 *             omitted, a constant mid-intensity is used.
 */
export function drawScanlines(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  tick?: number,
  displayScale = 1,
  row = 1,
): void {
  const detail = detailAt(displayScale)
  if (!crtEnabled || detail === 0) return
  const alpha = (tick !== undefined ? getScanlineAlpha(tick) : 0.15) * detail
  ctx.fillStyle = `rgba(0, 0, 0, ${alpha.toFixed(3)})`
  const period = Math.max(2, Math.round(2 * row))
  for (let y = 0; y < height; y += period) {
    ctx.fillRect(0, y, width, period / 2)
  }
}

/** Soft glow: a blurred copy of the canvas drawn back on top at reduced alpha. */
export function applyBloom(ctx: CanvasRenderingContext2D, displayScale = 1): void {
  if (!crtEnabled) return
  const detail = detailAt(displayScale)
  // Guard against environments without drawImage (most canvas contexts have it,
  // but we still ensure correctness).
  const canvas = (ctx as unknown as { canvas?: HTMLCanvasElement }).canvas
  if (canvas && typeof ctx.drawImage === 'function' && typeof ctx.save === 'function') {
    try {
      ctx.save()
      ctx.globalAlpha = 0.1 + 0.15 * detail
      ctx.filter = detail < 0.5 ? 'blur(2px)' : 'blur(4px)'
      ctx.drawImage(canvas as CanvasImageSource, 0, 0)
      ctx.filter = 'none'
      ctx.globalAlpha = 1
      ctx.restore()
    } catch {
      // Some environments (jsdom) don't fully support drawImage from the same
      // canvas — go without the glow.
    }
  }
}

/** Both, for a picture that is shown as it is painted. */
export function applyCRTEffect(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  tick?: number,
  displayScale = 1,
): void {
  applyBloom(ctx, displayScale)
  drawScanlines(ctx, width, height, tick, displayScale)
}
