import { useEffect, useRef } from 'react'
import { useArtStyle } from './ArtStyle'
import { CelHeading } from './CelHeading'
import { useDevice } from './DeviceGate'

/** A solo match has stopped on the server. The board stays in view, to plan the next move. */
export function PauseOverlay({ onResume, onLeave }: { onResume: () => void; onLeave: () => void }) {
  const cel = useArtStyle() === 'cel'
  const { touch } = useDevice()
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => button.current?.focus({ preventScroll: true }), [])

  return (
    <div className="pause-overlay" data-testid="pause-overlay" data-art={cel ? 'cel' : 'classic'}>
      <h2 aria-label="Paused">{cel ? <CelHeading title="PAUSED" /> : 'PAUSED'}</h2>
      <div className="pause-actions">
        <button type="button" ref={button} className="primary" data-testid="resume" onClick={onResume}>
          Resume{!touch && <kbd>P</kbd>}
        </button>
        <button type="button" onClick={onLeave}>
          Leave{!touch && <kbd>Esc</kbd>}
        </button>
      </div>
    </div>
  )
}
