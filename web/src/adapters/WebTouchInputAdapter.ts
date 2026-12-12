import { createTouchTracker, type TouchAction } from '../../../client-core/src/input/touch'
import type { InputState } from '../../../shared/types'

export class WebTouchInputAdapter {
  constructor(
    private move: (held: InputState) => void,
    private shoot: () => void,
    private cooldownMs: number,
  ) {}

  attach(panel: HTMLElement, enabled = true) {
    const tracker = createTouchTracker()
    const neutral = tracker.read()
    let previous = neutral
    let repeat: ReturnType<typeof setInterval> | undefined
    const events = new AbortController()
    const options = { signal: events.signal }
    const buttons = panel.querySelectorAll<HTMLButtonElement>('button[data-action]')

    const sync = () => {
      const next = enabled ? tracker.read() : neutral
      if (previous.left !== next.left || previous.right !== next.right) {
        this.move({ left: next.left, right: next.right })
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
      sync()
    }
    const reset = () => {
      tracker.clear()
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
      // Captured fingers don't emit pointerleave when sliding off the key.
      button.addEventListener(
        'pointermove',
        (event) => {
          const rect = button.getBoundingClientRect()
          if (
            event.clientX < rect.left ||
            event.clientX > rect.right ||
            event.clientY < rect.top ||
            event.clientY > rect.bottom
          )
            release(event)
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
        sync()
      },
      detach() {
        events.abort()
        reset()
      },
    }
  }
}
