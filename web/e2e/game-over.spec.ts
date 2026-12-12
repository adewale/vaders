import { test, expect } from '@playwright/test'
import type { GameWindow } from './gameWindow'

test('an active-game forfeit shows the server defeat and final score', async ({ page }) => {
  await page.goto('/solo')
  await page.waitForFunction(() => (window as GameWindow).__VADERS_STATE__?.status === 'playing')
  await page.keyboard.press('x')
  await expect(page.getByTestId('game-over-headline')).toHaveText('GAME OVER')
  await expect(page.getByText(/^Score: 0$/)).toBeVisible()
  await expect(page.getByTestId('replay-button')).toBeVisible()
  expect(await page.evaluate(() => (window as GameWindow).__VADERS_STATE__.result)).toBe('defeat')
})
