import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react'
import { AlienParade } from './AlienParade'

const Device = createContext({ touch: false, blocked: false })
export const useDevice = () => useContext(Device)

function getDevice() {
  const touch = !!window.matchMedia?.('(pointer: coarse)').matches && window.matchMedia('(hover: none)').matches
  const rotate = touch && window.innerHeight > window.innerWidth
  // Android's software keyboard can temporarily shrink the layout viewport.
  // Hiding the focused name/code field would immediately dismiss the keyboard.
  const typing = document.activeElement instanceof HTMLInputElement
  const blocked = rotate || window.innerWidth < 600 || (touch && window.innerHeight < 260 && !typing)
  return { touch, rotate, blocked }
}

export function DeviceGate({ children }: { children: ReactNode }) {
  const [device, setDevice] = useState(getDevice)
  const { touch, rotate, blocked } = device
  // Don't auto-start a /solo URL behind the prompt. Once mounted, keep the
  // room connection alive even when a rotation hides the controls.
  const [started, setStarted] = useState(!blocked)
  useLayoutEffect(() => {
    function refresh() {
      const next = getDevice()
      setDevice(next)
      if (!next.blocked) setStarted(true)
    }
    const queries = ['(pointer: coarse)', '(hover: none)'].map((query) => window.matchMedia?.(query))
    // A tap on Join blurs the code field before the click fires. Wait for
    // the keyboard's resize instead of hiding the button on focusout.
    window.addEventListener('resize', refresh)
    for (const query of queries) query?.addEventListener?.('change', refresh)
    return () => {
      window.removeEventListener('resize', refresh)
      for (const query of queries) query?.removeEventListener?.('change', refresh)
    }
  }, [])

  return (
    <Device.Provider value={device}>
      {started && (
        <div className={touch ? 'touch-layout' : undefined} style={{ display: blocked ? 'none' : 'contents' }}>
          {children}
        </div>
      )}
      {blocked && (
        <div className="device-prompt" data-testid="device-prompt">
          <h1>VADERS</h1>
          <AlienParade />
          <p>
            {rotate
              ? 'Rotate your device to play in landscape.'
              : touch
                ? 'Vaders needs at least 600 × 260 pixels. Try full screen.'
                : 'Widen your window to at least 600 pixels.'}
          </p>
          {started && <small>Live games continue while this screen is open.</small>}
        </div>
      )}
    </Device.Provider>
  )
}
