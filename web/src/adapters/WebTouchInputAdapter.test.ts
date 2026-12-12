import { it, expect, vi, afterEach } from 'vitest'
import { WebTouchInputAdapter } from './WebTouchInputAdapter'

let detach: (() => void) | undefined
function controls() {
  vi.useFakeTimers()
  const panel = document.createElement('div')
  panel.innerHTML =
    '<button data-action="left"></button><button data-action="right"></button><button data-action="fire"></button>'
  const move = vi.fn()
  const shoot = vi.fn()
  const capture = vi.fn()
  const binding = new WebTouchInputAdapter(move, shoot, 200).attach(panel)
  detach = binding.detach
  function send(action: string, pointerId: number, type = 'pointerdown', clientX = 0) {
    const button = panel.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!
    button.setPointerCapture = capture
    button.dispatchEvent(Object.assign(new MouseEvent(type, { clientX }), { pointerId }))
  }
  return { move, shoot, send, capture, setEnabled: binding.setEnabled }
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
  send('left', 1, 'pointermove', 30)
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
