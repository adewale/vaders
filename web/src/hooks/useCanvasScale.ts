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
  stage?: RefObject<HTMLElement | null>,
): CanvasScale {
  const [result, setResult] = useState(() =>
    computeScale(canvasWidth, canvasHeight, window.innerWidth, window.innerHeight),
  )

  useLayoutEffect(() => {
    const element = stage?.current
    if (element) {
      // Measure the safe area left by the touch controls. Ignore hidden
      // frames while the orientation prompt covers an active match.
      const resize = () => {
        const { clientWidth, clientHeight } = element
        if (clientWidth && clientHeight) setResult(computeScale(canvasWidth, canvasHeight, clientWidth, clientHeight))
      }
      resize()
      const observer = new ResizeObserver(resize)
      observer.observe(element)
      return () => observer.disconnect()
    }
    const handler = () => {
      setResult(computeScale(canvasWidth, canvasHeight, window.innerWidth, window.innerHeight))
    }
    handler()
    window.addEventListener('resize', handler)
    return () => window.removeEventListener('resize', handler)
  }, [canvasWidth, canvasHeight, stage])

  return result
}
