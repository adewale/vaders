import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react'
import { CelHeading } from './CelHeading'
import { useArtStyle } from './ArtStyle'
import { AlienParade } from './AlienParade'

const Device = createContext({ touch: false, portrait: false, blocked: false })
export const useDevice = () => useContext(Device)

function getDevice() {
  const touch = !!window.matchMedia?.('(pointer: coarse)').matches && window.matchMedia('(hover: none)').matches
  const portrait = touch && window.innerHeight > window.innerWidth
  const blocked = portrait || window.innerWidth < 600 || (touch && window.innerHeight < 260)
  return { touch, portrait, blocked }
}

export function PlayPrompt({ children }: { children?: ReactNode }) {
  const { touch, portrait } = useDevice()
  const cel = useArtStyle() === 'cel'
  return (
    <div className="device-prompt" data-testid="device-prompt">
      <h1 aria-label="Vaders">{cel ? <CelHeading /> : 'VADERS'}</h1>
      <AlienParade />
      <p>
        {portrait
          ? 'Rotate your device to play in landscape.'
          : touch
            ? 'Play needs at least 600 × 260 pixels. Try full screen.'
            : 'Widen your window to at least 600 pixels.'}
      </p>
      {children}
    </div>
  )
}

export function DeviceGate({ children }: { children: ReactNode }) {
  const [device, setDevice] = useState(getDevice)
  // Touch menus work at any orientation, including a short viewport while
  // typing. Only the desktop layout needs to hide the entire app.
  const hide = !device.touch && device.blocked
  const [started, setStarted] = useState(!hide)
  useLayoutEffect(() => {
    function refresh() {
      const next = getDevice()
      setDevice(next)
      if (next.touch || !next.blocked) setStarted(true)
    }
    const queries = ['(pointer: coarse)', '(hover: none)'].map((query) => window.matchMedia?.(query))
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
        <div className={device.touch ? 'touch-layout' : undefined} style={{ display: hide ? 'none' : 'contents' }}>
          {children}
        </div>
      )}
      {hide && <PlayPrompt>{started && <small>A solo game waits for you. A team game carries on.</small>}</PlayPrompt>}
    </Device.Provider>
  )
}
