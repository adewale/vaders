import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import { trackGameSocket, type GameWindow, type WithSocket } from './gameWindow'
import { RECONNECT_CLOSE_CODE } from '../../shared/types'

async function playing(page: Page) {
  await page.waitForFunction(() => (window as GameWindow).__VADERS_STATE__?.status === 'playing')
}

async function identity(page: Page) {
  return page.evaluate(() => {
    const w = window as GameWindow
    const { id, slot, color, name } = w.__VADERS_STATE__.players[w.__VADERS_PLAYER_ID__]
    return { id, slot, color, name, room: w.__VADERS_STATE__.roomCode }
  })
}

/**
 * Two-player leaderboard: create-room → join-via-URL → both ready up →
 * team forfeit → results → return to the same room for a second round.
 *
 * Motivation: unit tests render GameOverScreen with a hand-crafted `players`
 * fixture. They cannot prove that a real second WebSocket client registers
 * against the same Durable Object, gets slot=2 assigned, and that both clients
 * see both rows when the match ends. That is what this test locks down.
 *
 * Runs against a local worker (wrangler dev). The DO is shared across the two
 * browser contexts because they hit the same room code.
 */

test.describe('Multiplayer leaderboard', () => {
  // Allow this flow a bit more time: two contexts, two WebSockets, a countdown
  // before play, plus the server-side game_over transition.
  test.setTimeout(60000)

  test('desktop and phone reconnect, review scores, rematch and leave independently', async ({ browser }) => {
    const ctx1 = await browser.newContext()
    const ctx2 = await browser.newContext({ hasTouch: true, viewport: { width: 844, height: 390 } })
    const page1 = await ctx1.newPage()
    const page2 = await ctx2.newPage()

    try {
      // ── Player 1: create a room ─────────────────────────────────────────
      await page1.goto('/')
      await page1.locator('text=SOLO GAME').waitFor({ state: 'visible' })
      // `page.click('body', { position: { x: 5, y: 5 } })` would land on the centred SOLO GAME button and
      // start a solo match — rely on the default keydown target being the
      // document body, which is all LaunchScreen's `window` listener needs.
      await page1.keyboard.press('2') // CREATE ROOM

      // Wait until the URL reflects the newly-minted room code.
      const roomCode = await extractRoomCode(page1)

      // Both pages should land in the lobby. The lobby renders a
      // `lobby-player-row` per occupied seat.
      await expect(page1.locator('[data-testid="lobby-player-row"]')).toHaveCount(1, { timeout: 15000 })

      // ── Player 2: join via the shared URL ───────────────────────────────
      await trackGameSocket(page2)
      await page2.goto(`/room/${roomCode}`)
      // Both clients should now see two rows. Query on either context.
      await expect(page1.locator('[data-testid="lobby-player-row"]')).toHaveCount(2, { timeout: 15000 })
      await expect(page2.locator('[data-testid="lobby-player-row"]')).toHaveCount(2, { timeout: 15000 })

      // The two rows must be distinct slots (cyan = 1, orange = 2) — this is
      // the invariant that proves the server assigned different player slots.
      const slots1 = await page1
        .locator('[data-testid="lobby-player-row"]')
        .evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.slot).sort())
      expect(slots1).toEqual(['1', '2'])

      // ── Both players ready up ───────────────────────────────────────────
      // Clicking the "Ready" button is clearer than the Enter hotkey: it
      // removes any ambiguity about focus or key routing once the game canvas
      // has mounted. This is the same path a real player using a mouse takes.
      await page1.getByRole('button', { name: /^Ready$/ }).click()
      await page2.getByRole('button', { name: /^Ready$/ }).click()

      // Countdown → playing → we render the game canvas on both pages.
      await expect(page1.locator('[data-testid="game-canvas"]')).toBeVisible({ timeout: 20000 })
      await expect(page2.locator('[data-testid="game-canvas"]')).toBeVisible({ timeout: 20000 })

      await Promise.all([playing(page1), playing(page2)])
      const pilot1 = await identity(page1)
      const pilot2 = await identity(page2)
      await page2.evaluate(
        (code) => (window as WithSocket).gameSocket.close(code, 'Heartbeat timeout'),
        RECONNECT_CLOSE_CODE,
      )
      await expect(page1.getByTestId('reserved-seats')).toContainText(/P2 \d+s/)
      await expect(page1.getByTestId('reserved-seats')).toHaveCount(0, { timeout: 12000 })
      await playing(page2)
      expect(await identity(page2)).toEqual(pilot2)

      await page1.keyboard.press('x')
      await expect(page1.getByTestId('cancel-forfeit')).toBeFocused()
      await page1.keyboard.press('Escape')
      await expect(page1.getByTestId('forfeit-dialog')).toHaveCount(0)
      await expect(page2.getByTestId('game-canvas')).toBeVisible()
      await page2.getByRole('button', { name: 'Menu' }).tap()
      await page2.getByRole('button', { name: 'Forfeit for all' }).tap()
      await page2.getByTestId('confirm-forfeit').tap()

      // GameOverScreen renders one `leaderboard-row` per player. We need both
      // rows on both pages; the scoreboard is authoritative, not client-local.
      await expect(page1.locator('[data-testid="leaderboard-row"]')).toHaveCount(2, { timeout: 15000 })
      await expect(page2.locator('[data-testid="leaderboard-row"]')).toHaveCount(2, { timeout: 15000 })

      // Slots on the leaderboard must match the slots seen in the lobby.
      const leaderboardSlots1 = await page1
        .locator('[data-testid="leaderboard-row"]')
        .evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.slot).sort())
      expect(leaderboardSlots1).toEqual(['1', '2'])
      await page2.setViewportSize({ width: 390, height: 844 })
      for (const page of [page1, page2]) {
        await expect(page.getByText(/TEAM ACCURACY/)).toBeVisible()
      }
      await page1.getByTestId('rematch-button').click()
      await expect(page2.getByTestId('rematch-votes')).toContainText('1/2')
      await page1.getByTestId('rematch-button').click()
      await expect(page2.getByTestId('rematch-votes')).toContainText('0/2')
      await page2.getByTestId('rematch-button').tap()
      await expect(page1.getByTestId('rematch-votes')).toContainText('1/2')
      await page1.getByTestId('rematch-button').click()
      for (const page of [page1, page2]) {
        await expect(page.getByTestId('lobby-player-row')).toHaveCount(2)
        await expect(page.getByRole('button', { name: /^Ready$/ })).toBeVisible()
      }
      expect(await identity(page1)).toEqual(pilot1)
      expect(await identity(page2)).toEqual(pilot2)

      await page2.setViewportSize({ width: 844, height: 390 })
      await page1.getByRole('button', { name: /^Ready$/ }).click()
      await page2.getByRole('button', { name: /^Ready$/ }).tap()
      await Promise.all([playing(page1), playing(page2)])
      await page1.keyboard.press('x')
      await page1.getByTestId('leave-game').click()
      await expect(page1.getByTestId('vaders-logo')).toBeVisible()
      await page2.waitForFunction(() => {
        const game = (window as GameWindow).__VADERS_STATE__
        return game?.status === 'playing' && Object.keys(game.players).length === 1
      })
      expect(await identity(page2)).toEqual(pilot2)
      await expect(page2.getByTestId('reserved-seats')).toHaveCount(0)
    } finally {
      await ctx1.close()
      await ctx2.close()
    }
  })
})

/**
 * Wait for the address bar to look like `/room/ABC123` and return the code.
 * This is the public, externally-observable way to discover the assigned
 * room — it's what a real user would copy/paste to a friend.
 */
async function extractRoomCode(page: Page): Promise<string> {
  await expect(async () => {
    const m = new URL(page.url()).pathname.match(/^\/room\/([A-Z0-9]{6})$/i)
    expect(m).not.toBeNull()
  }).toPass({ timeout: 15000 })
  const m = new URL(page.url()).pathname.match(/^\/room\/([A-Z0-9]{6})$/i)
  return m![1].toUpperCase()
}
