import { it, expect, vi, afterEach } from 'vitest'
import { WebTouchInputAdapter } from './WebTouchInputAdapter'

let detach: (() => void) | undefined
function controls() {
  vi.useFakeTimers()
  const panel = document.createElement('div')
  panel.innerHTML =
    '<div class="touch-move"><button data-action="left"></button><button data-action="right"></button></div><button data-action="fire"></button>'
  const steering = panel.querySelector('.touch-move')!
  vi.spyOn(steering, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 120, 84))
  const move = vi.fn()
  const shoot = vi.fn()
  const capture = vi.fn()
  const binding = new WebTouchInputAdapter(move, shoot, 200, 33).attach(panel)
  detach = binding.detach
  function send(action: string, pointerId: number, type = 'pointerdown', clientX = 0, clientY = 0) {
    const button = panel.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!
    button.setPointerCapture = capture
    button.dispatchEvent(Object.assign(new MouseEvent(type, { clientX, clientY, bubbles: true }), { pointerId }))
  }
  return { panel, move, shoot, send, capture, setEnabled: binding.setEnabled }
}

afterEach(() => {
  detach?.()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('captures individual fingers, favours the last direction and holds fire at the configured cooldown', () => {
  const { move, shoot, send, capture } = controls()
  send('left', 1)
  send('fire', 2)
  send('right', 3)
  expect(capture).toHaveBeenLastCalledWith(3)
  expect(shoot).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(399)
  expect(shoot).toHaveBeenCalledTimes(2)
  send('right', 3, 'pointercancel')
  send('left', 1, 'pointermove', 121)
  send('fire', 2, 'lostpointercapture')
  vi.advanceTimersByTime(500)
  expect(shoot).toHaveBeenCalledTimes(2)
  expect(move.mock.calls.map(([state]) => state)).toEqual([
    { left: true, right: false },
    { left: false, right: true },
    { left: true, right: false },
    { left: false, right: false },
  ])
})

it.each(['pagehide', 'blur', 'visibilitychange', 'detach'])('releases steering and fire on %s', (event) => {
  const { send, move, shoot } = controls()
  send('right', 1)
  send('fire', 2)
  if (event === 'detach') detach?.()
  else if (event === 'visibilitychange') {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    document.dispatchEvent(new Event(event))
  } else window.dispatchEvent(new Event(event))
  vi.advanceTimersByTime(500)
  expect(shoot).toHaveBeenCalledTimes(1)
  expect(move).toHaveBeenLastCalledWith({ left: false, right: false })
})

it('resumes only buttons still held across a respawn or wave change', () => {
  const { send, move, shoot, setEnabled } = controls()
  send('left', 1)
  send('fire', 2)
  setEnabled(false)
  send('fire', 2, 'pointerup')
  vi.advanceTimersByTime(400)
  expect(move).toHaveBeenLastCalledWith({ left: false, right: false })
  setEnabled(true)
  expect(move).toHaveBeenLastCalledWith({ left: true, right: false })
  expect(shoot).toHaveBeenCalledTimes(1)
})

it('slides in both directions without a stop or interruption to held fire', () => {
  const { panel, send, move, shoot } = controls()
  send('left', 1)
  send('fire', 2)
  send('left', 1, 'pointermove', 62)
  expect(move).toHaveBeenCalledTimes(1)
  send('left', 1, 'pointermove', 90)
  expect(panel.querySelector('[data-action=right]')?.classList.contains('held')).toBe(true)
  send('left', 1, 'pointermove', 59)
  expect(move).toHaveBeenCalledTimes(2)
  vi.advanceTimersByTime(401)
  send('left', 1, 'pointermove', 10)
  send('left', 1, 'pointerup')
  vi.advanceTimersByTime(201)
  expect(shoot).toHaveBeenCalledTimes(4)
  expect(move.mock.calls.map(([state]) => state)).toEqual([
    { left: true, right: false },
    { left: false, right: true },
    { left: true, right: false },
    { left: false, right: false },
  ])
})

it('gives a quick tap one tick and cancels its delayed stop when a new direction is held', () => {
  const { send, move } = controls()
  send('right', 1)
  send('right', 1, 'pointerup')
  send('right', 1, 'lostpointercapture')
  vi.advanceTimersByTime(32)
  expect(move).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(1)
  expect(move).toHaveBeenLastCalledWith({ left: false, right: false })
  send('right', 2)
  send('right', 2, 'pointerup')
  send('left', 3)
  vi.advanceTimersByTime(100)
  expect(move).toHaveBeenLastCalledWith({ left: true, right: false })
  send('left', 3, 'pointerup')
  expect(move).toHaveBeenLastCalledWith({ left: false, right: false })
})

it('clears a pending tap immediately on detach', () => {
  const { send, move } = controls()
  send('right', 1)
  send('right', 1, 'pointerup')
  detach?.()
  expect(move).toHaveBeenLastCalledWith({ left: false, right: false })
  vi.advanceTimersByTime(100)
  expect(move).toHaveBeenCalledTimes(2)
})

it('leaving the steering area releases the thumb and ignores stray captured moves', () => {
  const { send, move } = controls()
  send('right', 1)
  send('right', 1, 'pointermove', 30, 85)
  send('right', 1, 'pointermove', 30, 40)
  send('right', 1, 'pointerup')
  expect(move).toHaveBeenCalledTimes(2)
  expect(move).toHaveBeenLastCalledWith({ left: false, right: false })
})

it('does not let jitter from an older pointer take over steering', () => {
  const { send, move } = controls()
  send('left', 1)
  send('right', 2)
  send('left', 1, 'pointermove', 31)
  expect(move).toHaveBeenCalledTimes(2)
  send('right', 2, 'pointerup')
  expect(move).toHaveBeenLastCalledWith({ left: true, right: false })
})
