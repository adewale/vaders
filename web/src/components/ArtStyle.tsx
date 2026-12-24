import { createContext, type ReactNode, useContext, useEffect, useState } from 'react'
import type { ArtStyle } from '../renderer/celScene'

const STORAGE_KEY = 'vaders.artStyle'
const ArtContext = createContext<{ style: ArtStyle; toggle?: () => void }>({ style: 'classic' })

function readStyle(): ArtStyle {
  try {
    if (localStorage.getItem(STORAGE_KEY) === 'classic') return 'classic'
  } catch {
    // In private browsing, keep the choice for this tab.
  }
  return 'cel'
}

export function ArtStyleProvider({ children }: { children: ReactNode }) {
  const [style, setStyle] = useState(readStyle)
  useEffect(() => {
    // Another tab, or the workshop, changed it.
    const follow = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) setStyle(readStyle())
    }
    window.addEventListener('storage', follow)
    return () => window.removeEventListener('storage', follow)
  }, [])
  const toggle = () => {
    const next = style === 'cel' ? 'classic' : 'cel'
    setStyle(next)
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // Storage is optional. Room links and the wire format never carry a style.
    }
  }
  return (
    <ArtContext value={{ style, toggle }}>
      <div className={style === 'cel' ? 'cel-ui' : undefined} style={{ display: 'contents' }}>
        {children}
      </div>
    </ArtContext>
  )
}

export function useArtStyle() {
  return useContext(ArtContext).style
}

export function ArtStyleButton() {
  const { style, toggle } = useContext(ArtContext)
  if (!toggle) return null
  return (
    <button
      type="button"
      className="art-switch"
      onClick={toggle}
      title={style === 'cel' ? 'Switch to classic sprites and music' : 'Switch to cel animation and music'}
    >
      Art <strong>{style === 'cel' ? 'Cel' : 'Classic'}</strong>
    </button>
  )
}
