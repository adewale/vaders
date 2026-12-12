import { createTouchTracker, type TouchAction } from '../../../client-core/src/input/touch'
import type { InputState } from '../../../shared/types'

export class WebTouchInputAdapter {
  constructor(
    private move: (held: InputState) => void,
    private shoot: () => void,
    private cooldownMs: number,
    private tickMs: number,
  ) {}

  attach(panel: HTMLElement, enabled = true) {
    const tracker = createTouchTracker()
    const neutral = tracker.read()
    let previous = neutral
    let repeat: ReturnType<typeof setInterval> | undefined
    let stopTimer: ReturnType<typeof setTimeout> | undefined
    let tapUntil = 0
    const events = new AbortController()
    const options = { signal: events.signal }
    const buttons = panel.querySelectorAll<HTMLButtonElement>('button[data-action]')
    const steering = panel.querySelector<HTMLElement>('.touch-move')!

    const stop = () => {
      clearTimeout(stopTimer)
      stopTimer = undefined
      this.move({ left: false, right: false })
    }
    const sync = (lifted = false) => {
      const next = enabled ? tracker.read() : neutral
      if (previous.left !== next.left || previous.right !== next.right) {
        if (next.left || next.right) {
          clearTimeout(stopTimer)
          stopTimer = undefined
          tapUntil = previous.left || previous.right ? 0 : performance.now() + this.tickMs
          this.move({ left: next.left, right: next.right })
        } else {
          // The server samples held movement on ticks. Keep a quick tap
          // visible for one tick, but never delay reversals or cancellation.
          const remaining = tapUntil - performance.now()
          if (lifted && remaining > 0) stopTimer = setTimeout(stop, Math.ceil(remaining))
          else stop()
        }
      }
      if (next.firing && !previous.firing) {
        this.shoot()
        repeat = setInterval(this.shoot, this.cooldownMs)
      }
      if (!next.firing && previous.firing) clearInterval(repeat)
      for (const button of buttons) {
        const action = button.dataset.action as TouchAction
        button.classList.toggle('held', action === 'fire' ? next.firing : next[action])
      }
      previous = next
    }

    const release = (event: PointerEvent) => {
      tracker.release(event.pointerId)
      sync(event.type === 'pointerup')
    }
    const reset = () => {
      tracker.clear()
      if (stopTimer !== undefined) stop()
      sync()
    }
    for (const button of buttons) {
      button.addEventListener(
        'pointerdown',
        (event) => {
          if (event.button !== 0) return
          event.preventDefault()
          button.setPointerCapture(event.pointerId)
          tracker.press(event.pointerId, button.dataset.action as TouchAction)
          sync()
        },
        options,
      )
      // Capture stays on the original button even when a thumb crosses the seam.
      const target = button.dataset.action === 'fire' ? button : steering
      button.addEventListener(
        'pointermove',
        (event) => {
          const rect = target.getBoundingClientRect()
          if (
            event.clientX < rect.left ||
            event.clientX > rect.right ||
            event.clientY < rect.top ||
            event.clientY > rect.bottom
          ) {
            return release(event)
          }
          if (target === steering) {
            const offset = event.clientX - (rect.left + rect.right) / 2
            // Keep the current direction through small movements at the seam.
            if (Math.abs(offset) <= 3) return
            tracker.slide(event.pointerId, offset < 0 ? 'left' : 'right')
            sync()
          }
        },
        options,
      )
      button.addEventListener('pointerup', release, options)
      button.addEventListener('pointercancel', release, options)
      button.addEventListener('lostpointercapture', release, options)
    }
    window.addEventListener('pagehide', reset, options)
    window.addEventListener('blur', reset, options)
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) reset()
      },
      options,
    )
    return {
      // The server clears held movement on respawn and wave transitions.
      // Only replay a direction if a finger is still on the button.
      setEnabled(value: boolean) {
        enabled = value
        if (!enabled && stopTimer !== undefined) stop()
        sync()
      },
      detach() {
        events.abort()
        reset()
      },
    }
  }
}
