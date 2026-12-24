import { test, expect, type Page } from '@playwright/test'
import { trackGameSocket, type WithSocket } from './gameWindow'
import { RECONNECT_CLOSE_CODE } from '../../shared/types'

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
  await trackGameSocket(page)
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
        // A lost connection pauses a solo match, so nothing is missed.
        game.paused &&
        game.tick >= tick &&
        game.players[id] &&
        Object.keys(game.players).length === 1
      )
    },
    seat,
    { timeout: 12000 },
  )
  await expect(page.getByTestId('game-canvas')).toBeVisible()
  const paused = await page.evaluate(() => (window as WithSocket).__VADERS_STATE__.tick)
  await page.getByTestId('resume').click()
  await page.waitForFunction((tick) => (window as WithSocket).__VADERS_STATE__.tick > tick, paused)
}
