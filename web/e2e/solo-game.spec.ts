import { test, expect } from '@playwright/test'
import type { GameWindow } from './gameWindow'

test('solo shots increase both the server score and the score display', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('vaders-logo')).toBeVisible()
  await page.keyboard.press('1')
  await page.waitForFunction(() => (window as GameWindow).__VADERS_STATE__?.status === 'playing')
  const score = page.getByTestId('score')
  await expect(score).toContainText(/SCORE\D*0/i)
  // A central barrier absorbs the opening shots. Fire until a shot reaches an alien.
  await expect
    .poll(
      async () => {
        await page.keyboard.press('Space')
        return page.evaluate(() => (window as GameWindow).__VADERS_STATE__.score)
      },
      { intervals: [180], timeout: 15000 },
    )
    .toBeGreaterThan(0)
  await expect(score).toContainText(/SCORE\D*0*[1-9]/i)
})
