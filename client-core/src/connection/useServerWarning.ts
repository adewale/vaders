import { useEffect, useState } from 'react'

const SHOWN_MS = 4000

/** What the server last objected to, for a few seconds. */
export function useServerWarning(error: string | null): string {
  const [warning, setWarning] = useState('')
  useEffect(() => {
    setWarning(error ?? '')
    if (!error) return
    const timer = setTimeout(() => setWarning(''), SHOWN_MS)
    return () => clearTimeout(timer)
  }, [error])
  return warning
}
