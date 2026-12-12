export type TouchAction = 'left' | 'right' | 'fire'

// Insertion order gives the most recent direction priority. Releasing it
// restores the other thumb without interrupting a held fire button.
export function createTouchTracker() {
  const held = new Map<number, TouchAction>()
  return {
    press(id: number, action: TouchAction) {
      held.delete(id)
      held.set(id, action)
    },
    release(id: number) {
      held.delete(id)
    },
    clear() {
      held.clear()
    },
    read() {
      let direction: 'left' | 'right' | undefined
      let firing = false
      for (const action of held.values()) {
        if (action === 'fire') firing = true
        else direction = action
      }
      return { left: direction === 'left', right: direction === 'right', firing }
    },
  }
}
