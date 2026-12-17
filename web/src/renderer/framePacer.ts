const FALLBACK_MS = 1000 / 30

// Return the backing scale for this paint, or null to skip it. Measure every
// animation callback, including skipped paints, so we can detect recovery.
export function createFramePacer() {
  let limit = 0
  let density = 1
  let last = 0
  let elapsed = 0
  let frames = 0
  let slowSeconds = 0
  let smoothSeconds = 0
  let nextPaint: number | null = null

  return (requested: number, now: number, playing: boolean) => {
    const gap = now - last
    last = now
    if (limit !== requested || !playing || gap > 250 || gap <= 0) {
      if (limit !== requested) limit = density = requested
      elapsed = frames = slowSeconds = smoothSeconds = 0
      nextPaint = null
      return density
    }

    elapsed += gap
    frames++
    if (elapsed >= 1000) {
      const fps = (1000 * frames) / elapsed
      frames = elapsed = 0
      // Spend fewer pixels first. Classic always starts at native resolution.
      if (fps < 46 && density > 1) {
        density = fps < 32 ? 1 : Math.max(1, density - 0.5)
        slowSeconds = smoothSeconds = 0
      } else if (fps < 40 && nextPaint === null) {
        smoothSeconds = 0
        if (++slowSeconds >= 2) {
          nextPaint = now
          slowSeconds = 0
        }
      } else if (fps >= 57 && (nextPaint !== null || density < limit)) {
        slowSeconds = 0
        if (++smoothSeconds >= 5) {
          if (nextPaint !== null) nextPaint = null
          else density = Math.min(limit, density + 0.25)
          smoothSeconds = 0
        }
      } else {
        slowSeconds = smoothSeconds = 0
      }
    }

    if (nextPaint !== null) {
      // Use display timestamps and advance the deadline by a fixed period.
      // Allow for timer rounding. Never try to make up a missed frame.
      if (now + 1 < nextPaint) return null
      if (now + 1 >= nextPaint + FALLBACK_MS) nextPaint = now
      nextPaint += FALLBACK_MS
    }
    return density
  }
}
