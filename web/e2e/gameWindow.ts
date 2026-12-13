import type { Page } from '@playwright/test'
import type { GameState } from '../../shared/types'

/** Dev-only values exposed once the first game sync arrives. */
export interface GameWindow extends Window {
  __VADERS_STATE__: GameState
  __VADERS_CONNECTED__: boolean
  __VADERS_PLAYER_ID__: string
}

export type WithSocket = GameWindow & { gameSocket: WebSocket }

export async function trackGameSocket(page: Page) {
  // Capture only the game socket. Closing it with the watchdog's retry code
  // exercises the normal close, reconnect, token and rejoin path.
  await page.addInitScript(() => {
    const NativeSocket = window.WebSocket
    window.WebSocket = class extends NativeSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols)
        if (this.url.includes('/room/')) {
          const w = window as WithSocket
          w.gameSocket = this
        }
      }
    }
  })
}
