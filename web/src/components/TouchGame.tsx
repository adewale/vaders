import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { InputState } from '../../../shared/types'
import { WebTouchInputAdapter } from '../adapters/WebTouchInputAdapter'
import { useArtStyle } from './ArtStyle'
import { CelHeading } from './CelHeading'
import { PlayPrompt, useDevice } from './DeviceGate'

interface TouchGameProps {
  children: ReactNode
  audio: ReactNode
  playing: boolean
  multiplayer: boolean
  confirming: boolean
  /** The menu covers the controls, so a solo match stops while it is open. */
  onMenu: (open: boolean) => void
  onResume: () => void
  onMove: (held: InputState) => void
  onShoot: () => void
  tickMs: number
  cooldownMs: number
  onForfeit: () => void
  onLeave: () => void
}

export function TouchGame({
  children,
  audio,
  playing,
  multiplayer,
  confirming,
  onMenu,
  onResume,
  onMove,
  onShoot,
  tickMs,
  cooldownMs,
  onForfeit,
  onLeave,
}: TouchGameProps) {
  const cel = useArtStyle() === 'cel'
  const [menu, showMenu] = useState(false)
  const setMenu = (open: boolean) => {
    showMenu(open)
    onMenu(open)
    if (!open) onResume()
  }
  useEffect(() => () => onMenu(false), [onMenu])
  const panel = useRef<HTMLDivElement>(null)
  const { blocked } = useDevice()
  const suspended = menu || confirming || blocked
  const binding = useRef<ReturnType<WebTouchInputAdapter['attach']> | null>(null)
  useLayoutEffect(() => {
    if (suspended || !panel.current) return
    const adapter = new WebTouchInputAdapter(onMove, onShoot, cooldownMs, tickMs)
    binding.current = adapter.attach(panel.current, playing)
    return () => {
      binding.current?.detach()
      binding.current = null
    }
  }, [suspended, onMove, onShoot, cooldownMs, tickMs])

  useLayoutEffect(() => {
    binding.current?.setEnabled(playing)
  }, [playing])

  return (
    <>
      <div className="touch-game" ref={panel} style={blocked ? { display: 'none' } : undefined}>
        <div className="touch-move" inert={suspended}>
          <button type="button" data-action="left" aria-label="Move left">
            ◀
          </button>
          <button type="button" data-action="right" aria-label="Move right">
            ▶
          </button>
        </div>
        {children}
        <div className="touch-actions" inert={suspended}>
          <button type="button" className="touch-menu" onClick={() => setMenu(true)}>
            Menu
          </button>
          <button type="button" data-action="fire">
            Fire
          </button>
        </div>
      </div>
      {blocked && !menu && (
        <PlayPrompt>
          <small>{multiplayer ? 'Your team is still playing.' : 'Your game is paused.'}</small>
          <button type="button" onClick={() => setMenu(true)}>
            Menu
          </button>
        </PlayPrompt>
      )}
      {menu && (
        <div className="game-options" inert={confirming}>
          {cel && (
            <h2>
              <CelHeading title="MENU" />
            </h2>
          )}
          <p>{multiplayer ? 'Your team is still playing' : 'Paused'}</p>
          {audio}
          <div className="touch-row">
            <button type="button" onClick={onLeave}>
              Leave
            </button>
            <button type="button" className="danger" onClick={onForfeit}>
              {multiplayer ? 'Forfeit for all' : 'Forfeit'}
            </button>
          </div>
          <button type="button" className="primary" onClick={() => setMenu(false)}>
            Resume
          </button>
        </div>
      )}
    </>
  )
}
