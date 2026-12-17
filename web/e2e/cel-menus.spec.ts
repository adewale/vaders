import { expect, test } from '@playwright/test'
import { createTeamStats } from '../../shared/team'
import { coopState } from '../src/testing/coopFixture'

test('Cel and Classic carry through the keyboard menu, help and return to launch', async ({ page }) => {
  await page.goto('/')
  const logo = page.getByTestId('vaders-logo')
  await expect(logo.locator('canvas')).toHaveAttribute('data-painted', 'true')
  await page.keyboard.press('ArrowDown')
  await expect(page.getByTestId('menu-item').nth(1).getByTestId('player-ship-icon')).toBeVisible()
  await page.keyboard.press('?')
  const help = page.getByTestId('controls-cheatsheet')
  await expect(help.locator('canvas')).toHaveAttribute('data-painted', 'true')
  await page.keyboard.press('Escape')
  await expect(help).toHaveCount(0)
  await page.getByRole('button', { name: /Art Cel/i }).click()
  await page.reload()
  await expect(logo).toHaveClass('vaders-logo')
  await expect(page.getByTestId('menu-background-canvas')).toHaveAttribute('data-art', 'classic')
  await page.keyboard.press('?')
  await expect(help.getByText('CONTROLS')).toBeVisible()
  await expect(help.locator('canvas')).toHaveCount(0)
})

test.describe('Touch menu layouts', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })

  test('selected ink, lobby ships and four-player results survive rotation', async ({ page }) => {
    await page.goto('/')
    const first = page.getByRole('button', { name: 'Solo game' })
    await expect(first).toHaveCSS('color', 'rgb(16, 14, 37)')
    await expect(first).toBeInViewport({ ratio: 1 })
    const state = coopState(4, { status: 'waiting', teamStats: createTeamStats() })
    let sync!: () => void
    await page.routeWebSocket('**/room/TESTCC/ws', (socket) => {
      sync = () => socket.send(JSON.stringify({ type: 'sync', playerId: 'player-1', state }))
      socket.onMessage((message) => {
        if (JSON.parse(message.toString()).type === 'join') sync()
      })
    })
    await page.goto('/room/TESTCC')
    const pilots = page.getByTestId('player-ship-icon')
    await expect(pilots).toHaveCount(4)
    await expect(pilots.first()).toHaveAttribute('width', '112')
    await expect(page.getByRole('button', { name: 'Ready', exact: true })).toBeInViewport({ ratio: 1 })
    state.status = 'game_over'
    state.result = 'defeat'
    state.wave = 7
    for (const player of Object.values(state.players)) {
      player.name = 'A long name for a pilot'
      player.kills = 6
    }
    sync()
    await expect(page.getByTestId('game-over-headline')).toHaveText('GAME OVER')
    await expect(page.getByTestId('leaderboard-row')).toHaveCount(4)
    for (const [width, height] of [
      [390, 844],
      [844, 390],
      [600, 260],
    ]) {
      await page.setViewportSize({ width, height })
      await expect(page.getByTestId('rematch-button')).toBeInViewport({ ratio: 1 })
      await expect(page.getByTestId('share-button')).toBeInViewport({ ratio: 1 })
    }
  })
})
