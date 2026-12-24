/**
 * Hold to fire. A press shoots at once, then as often as the gun allows until
 * it is released. Tapping still works and is never slower than holding.
 */
export function createAutoFire(shoot: () => void, intervalMs: () => number) {
  let timer: ReturnType<typeof setInterval> | undefined

  function start() {
    clearInterval(timer)
    timer = setInterval(shoot, intervalMs())
    shoot()
  }

  return {
    press() {
      if (timer === undefined) start()
    },
    release() {
      clearInterval(timer)
      timer = undefined
    },
    /** The gun works again, after a respawn or a title card. Don't wait for the next beat. */
    ready() {
      if (timer !== undefined) start()
    },
    get held() {
      return timer !== undefined
    },
  }
}
