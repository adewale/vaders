import { useEffect, useState } from 'react'

/** The player can't see the page, or is typing somewhere else. */
export function useAway() {
  const [hidden, setHidden] = useState(() => document.hidden)
  const [blurred, setBlurred] = useState(false)
  useEffect(() => {
    const events = new AbortController()
    const options = { signal: events.signal }
    document.addEventListener('visibilitychange', () => setHidden(document.hidden), options)
    // An embedded game loses focus to the page around it, which stays in view.
    if (window.parent === window) window.addEventListener('blur', () => setBlurred(true), options)
    window.addEventListener('focus', () => setBlurred(false), options)
    // Coming back is enough. Some browsers show a page before they focus it.
    window.addEventListener('pointerdown', () => setBlurred(false), { ...options, capture: true })
    window.addEventListener('keydown', () => setBlurred(false), { ...options, capture: true })
    return () => events.abort()
  }, [])
  return { hidden, blurred }
}
