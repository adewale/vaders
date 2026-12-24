import { useLayoutEffect, useRef, useState } from 'react'
import { isTeamGame } from '../../shared/team'
import type { GameState } from '../../shared/types'

export interface Best {
  score: number
  wave: number
}
/** Team scores add up several players, so they are kept apart. */
export interface Bests {
  solo?: Best
  team?: Best
}

export interface BestStore {
  load(): Bests
  save(bests: Bests): void
}

const count = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0

/** Trust nothing in storage. A damaged entry counts as no entry. */
export function readBests(raw: unknown): Bests {
  const bests: Bests = {}
  if (!raw || typeof raw !== 'object') return bests
  for (const kind of ['solo', 'team'] as const) {
    const entry = (raw as Record<string, unknown>)[kind] as Best | undefined
    if (entry && count(entry.score) && count(entry.wave)) bests[kind] = { score: entry.score, wave: entry.wave }
  }
  return bests
}

export interface BestResult {
  /** The figures to beat, before this match. */
  before?: Best
  best: Best
  newScore: boolean
  newWave: boolean
}

export function compareBest(bests: Bests, state: GameState): { bests: Bests; result: BestResult | null } {
  const kind = isTeamGame(state) ? 'team' : 'solo'
  const before = bests[kind]
  if (!state.score) return { bests, result: before ? { before, best: before, newScore: false, newWave: false } : null }
  const newScore = state.score > (before?.score ?? 0)
  const newWave = state.wave > (before?.wave ?? 0)
  const best = { score: Math.max(state.score, before?.score ?? 0), wave: Math.max(state.wave, before?.wave ?? 0) }
  return {
    bests: newScore || newWave ? { ...bests, [kind]: best } : bests,
    result: { before, best, newScore, newWave },
  }
}

/** Compare a finished match with the best so far, once, and keep the better of the two. */
export function useBest(state: GameState | null, store: BestStore): BestResult | null {
  const [result, setResult] = useState<BestResult | null>(null)
  const kept = useRef(false)
  const over = state?.status === 'game_over'
  useLayoutEffect(() => {
    if (!over || !state) {
      kept.current = false
      setResult(null)
    } else if (!kept.current) {
      kept.current = true
      const before = store.load()
      const next = compareBest(before, state)
      if (next.bests !== before) store.save(next.bests)
      setResult(next.result)
    }
  }, [over, state, store])
  return result
}

/** One line for the results screen. */
export function bestLine({ before, best, newScore, newWave }: BestResult): string {
  if (!before) return 'Saved as your score to beat'
  if (newScore) {
    const wave = newWave ? ', and your furthest wave' : ''
    return `New best score${wave}. Before: ${before.score.toLocaleString('en')}`
  }
  if (newWave) return `Your furthest wave yet. Best score: ${best.score.toLocaleString('en')}`
  return `Best: ${best.score.toLocaleString('en')}, wave ${best.wave}`
}

/** One line for the main menu, or nothing before the first match. */
export function bestSummary({ solo, team }: Bests): string {
  const say = (name: string, b?: Best) => b && `${name} ${b.score.toLocaleString('en')}, wave ${b.wave}`
  return [say('Best solo', solo), say('Best team', team)].filter(Boolean).join('  ·  ')
}
