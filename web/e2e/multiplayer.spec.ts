import { test, expect } from '@playwright/test'

for (const [shortcut, action] of [
  ['2', 'Create Room'],
  ['4', 'Matchmaking'],
]) {
  test(`${action} after solo waits for a friend and starts co-op`, async ({ page, context }) => {
    await page.goto('/')
    await expect(page.getByTestId('vaders-logo')).toBeVisible()
    await page.keyboard.press('1')
    await expect(page.getByTestId('game-canvas')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('vaders-logo')).toBeVisible()
    await page.keyboard.press(shortcut)
    await expect(page).toHaveURL(/\/room\/[A-Z0-9]{6}$/)
    await expect(page.getByTestId('lobby-player-row')).toHaveCount(1)
    const friend = await context.newPage()
    await friend.goto(page.url())
    for (const client of [page, friend]) {
      await expect(client.getByTestId('lobby-player-row')).toHaveCount(2)
      await client.keyboard.press('Enter')
    }
    for (const client of [page, friend]) {
      await expect(client.getByTestId('game-canvas')).toBeVisible()
    }
  })
}

test('Back leaves the lobby and Forward returns without creating another room', async ({ page }) => {
  let creations = 0
  page.on('request', (req) => {
    if (req.method() === 'POST' && new URL(req.url()).pathname === '/room') creations++
  })
  await page.goto('/')
  await expect(page.getByTestId('vaders-logo')).toBeVisible()
  await page.keyboard.press('2')
  const seats = page.getByTestId('lobby-player-row')
  await expect(seats).toHaveCount(1)
  const room = page.url()
  await page.goBack()
  await expect(page.getByTestId('vaders-logo')).toBeVisible()
  await expect(seats).toHaveCount(0)
  await page.goForward()
  await expect(page).toHaveURL(room)
  await expect(seats).toHaveCount(1)
  expect(creations).toBe(1)
})
