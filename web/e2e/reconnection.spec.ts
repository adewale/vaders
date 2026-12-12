import { test, expect, type Page } from '@playwright/test'
import type { GameWindow } from './gameWindow'
import { RECONNECT_CLOSE_CODE } from '../../shared/types'

type WithSocket = GameWindow & { gameSocket: WebSocket }

test('a dropped connection resumes the same active seat and clock', async ({ page }) => {
  await checkRejoin(page)
})

test.describe('phone reconnection', () => {
  test.use({ hasTouch: true, viewport: { width: 844, height: 390 } })
  test('restores the same player and touch controls', async ({ page }) => {
    await checkRejoin(page)
    await expect(page.locator('[data-action=fire]')).toBeVisible()
    await page.getByRole('button', { name: 'Menu' }).tap()
    await page.getByRole('button', { name: 'Leave' }).tap()
    await expect(page.getByTestId('vaders-logo')).toBeVisible()
  })
})

async function checkRejoin(page: Page) {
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
  await page.goto('/solo')
  await page.waitForFunction(() => (window as WithSocket).__VADERS_STATE__?.status === 'playing')
  const seat = await page.evaluate((code) => {
    const w = window as WithSocket
    const before = { id: w.__VADERS_PLAYER_ID__, tick: w.__VADERS_STATE__.tick, room: w.__VADERS_STATE__.roomCode }
    w.gameSocket.close(code, 'Heartbeat timeout')
    return before
  }, RECONNECT_CLOSE_CODE)
  expect(seat.id).toBeTruthy()
  await expect(page.getByTestId('loading-spinner')).toContainText('Reconnecting')
  await page.waitForFunction(
    ({ id, tick, room }) => {
      const w = window as WithSocket
      const game = w.__VADERS_STATE__
      return (
        w.__VADERS_CONNECTED__ &&
        w.__VADERS_PLAYER_ID__ === id &&
        game?.roomCode === room &&
        game.tick > tick &&
        game.players[id] &&
        Object.keys(game.players).length === 1
      )
    },
    seat,
    { timeout: 12000 },
  )
  await expect(page.getByTestId('game-canvas')).toBeVisible()
}
