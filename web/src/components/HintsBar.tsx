import { useDevice } from './DeviceGate'
import type React from 'react'
import { COLORS } from '../../../client-core/src/sprites/colors'

export type HintsBarScreen = 'lobby' | 'game-over' | 'launch' | 'game' | string

export interface HintsBarProps {
  /** Ordered list of [key, description] tuples. Empty array → renders nothing. */
  hints: Array<[key: string, desc: string]>
  /** Screen/context of the bar, exposed as data-role for tests / styling hooks. */
  screen: HintsBarScreen
}

/**
 * Reusable footer hint strip rendering a single dim line of shortcut hints.
 *
 * Visual style mirrors LaunchScreen's "AUDIO  M Mute SFX  N Mute Music  ? Help"
 * footer so every screen feels uniform. This is a pure presentation component —
 * it does not attach keyboard listeners. Actual key handling lives in the
 * owning screen or App.tsx.
 */
export function HintsBar({ hints, screen }: HintsBarProps): React.ReactElement | null {
  if (useDevice().touch || hints.length === 0) return null
  const results = screen === 'game-over'

  return (
    <footer
      data-testid="hints-bar"
      data-role={screen}
      style={{
        position: results || screen === 'game' ? 'static' : 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        padding: results ? '8px 0' : '8px 16px',
        color: results ? COLORS.ui.label : COLORS.ui.dim,
        fontSize: 14,
        fontFamily: 'var(--font-body)',
        textAlign: 'center',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        pointerEvents: 'none',
      }}
    >
      {hints.map(([key, desc], i) => (
        <span key={`${i}-${key}`} data-testid="hint-item" style={{ marginRight: i === hints.length - 1 ? 0 : 18 }}>
          <span style={{ color: COLORS.ui.hotkey }}>[{key}]</span>
          <span>&nbsp;{desc}</span>
        </span>
      ))}
    </footer>
  )
}
