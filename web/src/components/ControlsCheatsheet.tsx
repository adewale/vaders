import { useArtStyle } from './ArtStyle'
import { CelHeading } from './CelHeading'
import { useEffect } from 'react'

type ControlSection = { title: string; rows: Array<[string, string]> }

export const CONTROLS: ControlSection[] = [
  {
    title: 'MENU',
    rows: [
      ['↑ ↓', 'Navigate'],
      ['ENTER', 'Select'],
      ['1-4', 'Quick select'],
      ['ESC', 'Back / cancel'],
    ],
  },
  {
    title: 'LOBBY',
    rows: [
      ['ENTER', 'Ready / Unready'],
      ['S', 'Start Solo (when alone)'],
      ['ESC', 'Leave to menu'],
    ],
  },
  {
    title: 'GAME',
    rows: [
      ['← →', 'Move'],
      ['SPACE', 'Shoot. Hold to keep firing'],
      ['P', 'Pause (solo)'],
      ['X', 'Forfeit (confirm in co-op)'],
      ['ESC / Q', 'Quit to menu'],
    ],
  },
  {
    title: 'GAME OVER',
    rows: [
      ['R / ENTER', 'Replay or toggle rematch vote'],
      ['X', 'Share score'],
      ['Q / ESC', 'Quit to menu'],
    ],
  },
  {
    title: 'AUDIO',
    rows: [
      ['M', 'Mute SFX'],
      ['N', 'Mute music'],
    ],
  },
  {
    title: 'HELP',
    rows: [['?', 'Toggle help']],
  },
]

/**
 * Modal cheatsheet of keyboard controls. Toggled with `?`, dismissed with
 * `?` or Escape.
 */
export function ControlsCheatsheet({ open, onToggle }: { open: boolean; onToggle: (open: boolean) => void }) {
  const cel = useArtStyle() === 'cel'

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // Don't let Escape leave the room or X reach gameplay behind help.
      if (open) e.stopImmediatePropagation()
      if (e.key === '?' && !e.repeat) {
        onToggle(!open)
        return
      }
      if (e.key === 'Escape' && open) {
        onToggle(false)
      }
    }
    window.addEventListener('keydown', handler, open)
    return () => window.removeEventListener('keydown', handler, open)
  }, [open, onToggle])

  if (!open) return null

  return (
    <div
      className="controls"
      data-testid="controls-cheatsheet"
      style={
        cel
          ? undefined
          : {
              position: 'fixed',
              inset: 0,
              background: 'rgba(0, 0, 0, 0.75)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 10001,
              fontFamily: 'var(--font-body)',
              fontSize: 18,
              color: '#fff',
            }
      }
    >
      <button
        type="button"
        className="controls-backdrop"
        aria-label="Close controls"
        onClick={() => onToggle(false)}
        style={
          cel
            ? undefined
            : {
                position: 'absolute',
                inset: 0,
                border: 0,
                padding: 0,
                background: 'transparent',
                cursor: 'pointer',
              }
        }
      />
      <div
        className="controls-sheet"
        style={
          cel
            ? undefined
            : {
                position: 'relative',
                background: '#111',
                border: '1px solid #0ff',
                padding: 24,
                minWidth: 320,
                boxSizing: 'border-box',
                maxHeight: '100dvh',
                overflowY: 'auto',
              }
        }
      >
        <h2 style={cel ? undefined : { margin: 0, color: '#0ff', fontSize: 24 }}>
          {cel ? <CelHeading title="CONTROLS" /> : 'CONTROLS'}
        </h2>
        {CONTROLS.map((section) => (
          <div key={section.title} style={cel ? undefined : { marginTop: 16 }}>
            <h3 style={cel ? undefined : { margin: 0, color: '#0ff', fontSize: 14, letterSpacing: '0.15em' }}>
              {section.title}
            </h3>
            <table style={cel ? undefined : { marginTop: 4, borderCollapse: 'collapse' }}>
              <tbody>
                {section.rows.map(([key, desc]) => (
                  <tr key={key}>
                    <td
                      style={
                        cel ? undefined : { color: '#ff0', padding: '2px 16px 2px 0', fontWeight: 'bold', minWidth: 72 }
                      }
                    >
                      {key}
                    </td>
                    <td style={cel ? undefined : { color: '#fff' }}>{desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
        <p style={cel ? undefined : { marginTop: 16, fontSize: 14, color: '#888' }}>Press ? or ESC to close</p>
      </div>
    </div>
  )
}
