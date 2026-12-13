import { useState, useLayoutEffect, type RefObject } from 'react'

export interface CanvasScale {
  scale: number
  offsetX: number
  offsetY: number
}

function computeScale(
  canvasWidth: number,
  canvasHeight: number,
  viewportWidth: number,
  viewportHeight: number,
): CanvasScale {
  const scaleX = viewportWidth / canvasWidth
  const scaleY = viewportHeight / canvasHeight
  const scale = Math.min(scaleX, scaleY)

  const scaledWidth = canvasWidth * scale
  const scaledHeight = canvasHeight * scale
  const offsetX = (viewportWidth - scaledWidth) / 2
  const offsetY = (viewportHeight - scaledHeight) / 2

  return { scale, offsetX, offsetY }
}

export { computeScale as _computeScale }

export function useCanvasScale(
  canvasWidth: number,
  canvasHeight: number,
  stage: RefObject<HTMLElement | null>,
): CanvasScale {
  const [result, setResult] = useState(() =>
    computeScale(canvasWidth, canvasHeight, window.innerWidth, window.innerHeight),
  )

  useLayoutEffect(() => {
    const element = stage.current
    if (!element) return
    // Fit the space left by the desktop shortcuts or touch controls.
    // Keep fractional pixels so the board never rounds into the footer.
    const resize = () => {
      const { width, height } = element.getBoundingClientRect()
      if (width && height) setResult(computeScale(canvasWidth, canvasHeight, width, height))
    }
    resize()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', resize)
      return () => window.removeEventListener('resize', resize)
    }
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    return () => observer.disconnect()
  }, [canvasWidth, canvasHeight, stage])

  return result
}
