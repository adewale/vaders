// Most tests step a match by hand. With its timer disarmed, a room falls back
// to the watchdog, so each alarm() call runs exactly one tick.
// tickLoop.test.ts covers the real timer.
import { beforeEach, vi } from 'vitest'
import { GameRoom } from '../GameRoom'

beforeEach(() => {
  vi.spyOn(GameRoom.prototype as unknown as { armTickTimer(delay: number): void }, 'armTickTimer').mockImplementation(
    () => {},
  )
})
