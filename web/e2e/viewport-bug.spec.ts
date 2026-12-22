import { test, expect } from '@playwright/test'
import { coopState } from '../src/testing/coopFixture'

/**
 * REGRESSION: user reported "only see the top-left quadrant of the screen."
 *
 * Root cause hypothesis: GameScreen applies `transform: scale(N)` with
 * `transformOrigin: 'top left'` on a div inside a flex-centered container.
 * Flex centering positions the unscaled 960x576 box, then the transform
 * scales from top-left, pushing content off-screen bottom-right.
 *
 * Expected: the canvas visual bounds must fit within the viewport.
 */

test.describe('Viewport fit', () => {
  test('desktop shortcuts stay below overlapping player numbers as the window resizes', async ({ page }) => {
    const state = coopState(4, { tick: 100 })
    for (const player of Object.values(state.players)) player.x = 60
    state.players['player-1'].invulnerableUntilTick = 120
    let sync!: () => void
    await page.routeWebSocket('**/room/TESTCC/ws', (socket) => {
      sync = () => socket.send(JSON.stringify({ type: 'sync', playerId: 'player-1', state }))
      socket.onMessage((message) => {
        if (JSON.parse(message.toString()).type === 'join') sync()
      })
    })
    await page.goto('/room/TESTCC')
    const canvas = page.getByTestId('game-canvas')
    const hints = page.getByTestId('hints-bar')
    await expect(canvas).toBeVisible()
    await expect(hints).toBeVisible()

    for (const [width, height] of [
      [1200, 720],
      [600, 640],
      [1280, 480],
    ]) {
      await page.setViewportSize({ width, height })
      await expect(async () => {
        const board = await canvas.boundingBox()
        const bar = await hints.boundingBox()
        if (!board || !bar) throw new Error('Expected the board and keyboard shortcuts to be visible')
        expect(board.y).toBeGreaterThanOrEqual(0)
        expect(board.y + board.height).toBeLessThanOrEqual(bar.y)
        expect(bar.y + bar.height).toBeLessThanOrEqual(height)
        expect(board.width / board.height).toBeCloseTo(5 / 3, 2)
        expect(board.width).toBeCloseTo(Math.min(width, (bar.y * 5) / 3), 1)
      }).toPass({ timeout: 3000 })
    }

    // A seat reservation takes over the shortcut row without moving the ships.
    const before = await canvas.boundingBox()
    state.players['player-4'].rejoinUntil = Date.now() + 60_000
    state.tick++
    sync()
    const seats = page.getByTestId('reserved-seats')
    await expect(seats).toBeVisible()
    await expect(hints).toBeHidden()
    expect((await seats.boundingBox())!.y).toBeGreaterThanOrEqual(before!.y + before!.height)
    expect(await canvas.boundingBox()).toEqual(before)
  })

  test('entire canvas is visible within viewport at default size', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto('/')
    await page.locator('text=SOLO GAME').waitFor({ state: 'visible' })
    await page.click('body', { position: { x: 5, y: 5 } })
    await page.keyboard.press('1')

    const canvas = page.locator('[data-testid="game-canvas"]')
    await expect(canvas).toBeVisible({ timeout: 15000 })

    // Measure the canvas's actual rendered bounding box in the viewport
    const box = await canvas.boundingBox()
    const viewport = page.viewportSize()!
    expect(box).not.toBeNull()

    // The canvas's bounding box must fit entirely within the viewport
    expect(box!.x).toBeGreaterThanOrEqual(0)
    expect(box!.y).toBeGreaterThanOrEqual(0)
    expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 1)
    expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height + 1)
  })

  test('canvas preserves 5:3 aspect ratio', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto('/')
    await page.locator('text=SOLO GAME').waitFor({ state: 'visible' })
    await page.click('body', { position: { x: 5, y: 5 } })
    await page.keyboard.press('1')

    const canvas = page.locator('[data-testid="game-canvas"]')
    await expect(canvas).toBeVisible({ timeout: 15000 })
    const box = await canvas.boundingBox()
    expect(box).not.toBeNull()

    // Aspect ratio tolerance: 960/576 = 1.6667
    const aspect = box!.width / box!.height
    expect(aspect).toBeCloseTo(1.6667, 1)
  })

  test('bottom-right corner of canvas is visible', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.goto('/')
    await page.locator('text=SOLO GAME').waitFor({ state: 'visible' })
    await page.click('body', { position: { x: 5, y: 5 } })
    await page.keyboard.press('1')

    const canvas = page.locator('[data-testid="game-canvas"]')
    await expect(canvas).toBeVisible({ timeout: 15000 })
    const box = await canvas.boundingBox()
    expect(box).not.toBeNull()

    // The bottom-right corner must be inside the viewport
    const viewport = page.viewportSize()!
    const bottomRightX = box!.x + box!.width
    const bottomRightY = box!.y + box!.height
    expect(bottomRightX).toBeLessThanOrEqual(viewport.width)
    expect(bottomRightY).toBeLessThanOrEqual(viewport.height)
  })
})
