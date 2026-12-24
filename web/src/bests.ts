import { type BestStore, readBests } from '../../client-core/src/best'

const KEY = 'vaders:best'

/** Kept in this browser only. */
export const bestStore: BestStore = {
  load() {
    try {
      return readBests(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
    } catch {
      return {}
    }
  },
  save(bests) {
    try {
      localStorage.setItem(KEY, JSON.stringify(bests))
    } catch {
      // Private windows may refuse. The match still counts, just not next time.
    }
  },
}
