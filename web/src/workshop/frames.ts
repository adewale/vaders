// The different pictures a moving sprite is made of.
import type { View } from './stage'

const known = new WeakMap<View, number[]>()
/** Long enough for anything that repeats by itself: the slowest is the flagship's gear. */
const WATCH = 60
/** More than this and it is not a set of frames but something that never repeats. */
const TOO_MANY = 20
const DIFFERENT = 40

/** Whether more than a flicker of light has changed. */
function changed(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  let count = 0
  for (let i = 0; i < a.length; i += 4) {
    const by = Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])
    if (by > DIFFERENT && ++count > 6) return true
  }
  return false
}

/** The ticks at which each different picture first shows. None if it has no frames to speak of. */
export function framesOf(view: View): number[] {
  const was = known.get(view)
  if (was) return was
  const { width, height, loop, still, message } = view
  const all = Array.from({ length: loop ?? WATCH }, (_, i) => i)
  let found: number[] = []
  if (still || message) found = []
  else if (width * height > 200_000) found = loop ? all : []
  else {
    const canvas = Object.assign(document.createElement('canvas'), {
      width: Math.ceil(width),
      height: Math.ceil(height),
    })
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const seen: Uint8ClampedArray[] = []
    for (const tick of ctx ? all : []) {
      view.paint(ctx!, tick)
      let data: Uint8ClampedArray
      try {
        data = ctx!.getImageData(0, 0, canvas.width, canvas.height).data
      } catch {
        // Some hosts let nobody read a picture's pixels.
        found = loop ? all : []
        break
      }
      if (seen.some((other) => !changed(data, other))) continue
      seen.push(data)
      found.push(tick)
      if (!loop && found.length > TOO_MANY) {
        found = []
        break
      }
    }
  }
  known.set(view, found)
  return found
}
