import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { InputState } from '../../../shared/types'
import { WebTouchInputAdapter } from '../adapters/WebTouchInputAdapter'
import { useDevice } from './DeviceGate'

interface TouchGameProps {
  children: ReactNode
  audio: ReactNode
  playing: boolean
  countdown: boolean
  multiplayer: boolean
  onMove: (held: InputState) => void
  onShoot: () => void
  cooldownMs: number
  onForfeit: () => void
  onLeave: () => void
}

export function TouchGame({
  children,
  audio,
  playing,
  countdown,
  multiplayer,
  onMove,
  onShoot,
  cooldownMs,
  onForfeit,
  onLeave,
}: TouchGameProps) {
  const [menu, setMenu] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const { blocked } = useDevice()
  const binding = useRef<ReturnType<WebTouchInputAdapter['attach']> | null>(null)
  useLayoutEffect(() => {
    if (menu || blocked || !panel.current) return
    const adapter = new WebTouchInputAdapter(onMove, onShoot, cooldownMs)
    binding.current = adapter.attach(panel.current, playing)
    return () => {
      binding.current?.detach()
      binding.current = null
    }
  }, [menu, blocked, onMove, onShoot, cooldownMs])

  useLayoutEffect(() => {
    binding.current?.setEnabled(playing)
  }, [playing])

  return (
    <div className="touch-game" ref={panel}>
      <div className="touch-move" inert={menu}>
        <button type="button" data-action="left" aria-label="Move left">
          ◀
        </button>
        <button type="button" data-action="right" aria-label="Move right">
          ▶
        </button>
      </div>
      {children}
      <div className="touch-actions" inert={menu}>
        <button type="button" className="touch-menu" onClick={() => setMenu(true)}>
          Menu
        </button>
        <button type="button" data-action="fire">
          Fire
        </button>
      </div>
      {menu && (
        <div className="game-options">
          <p>Game still in progress</p>
          {audio}
          <div className="touch-row">
            <button type="button" onClick={onLeave}>
              Leave
            </button>
            {!countdown && (
              <button type="button" className="danger" onClick={onForfeit}>
                {multiplayer ? 'Forfeit for all' : 'Forfeit'}
              </button>
            )}
          </div>
          <button type="button" className="primary" onClick={() => setMenu(false)}>
            Resume
          </button>
        </div>
      )}
    </div>
  )
}
