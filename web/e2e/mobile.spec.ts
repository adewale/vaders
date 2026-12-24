import { test, expect, type Page } from '@playwright/test'
import type { GameWindow } from './gameWindow'

const landscape = { width: 844, height: 390 }
const portrait = { width: 390, height: 844 }
const phone = { hasTouch: true, viewport: landscape }
test.use({
  ...phone,
  isMobile: async ({ browserName }, use) => {
    await use(browserName !== 'firefox')
  },
})

async function playing(page: Page) {
  await page.waitForFunction(() => (window as GameWindow).__VADERS_STATE__?.status === 'playing')
}

async function player(page: Page) {
  return page.evaluate(() => {
    const w = window as GameWindow
    return w.__VADERS_STATE__.players[w.__VADERS_PLAYER_ID__]
  })
}

test('phone menu, landscape sizing, firing, forfeit and replay work without a keyboard', async ({ page }) => {
  await page.setViewportSize(portrait)
  await page.goto('/')
  await page.getByRole('button', { name: 'Solo game' }).tap()
  await expect(page.getByTestId('device-prompt')).toContainText('Rotate')
  await page.getByRole('button', { name: 'Back to menu' }).tap()
  await expect(page.getByTestId('vaders-logo')).toBeVisible()
  await page.setViewportSize({ width: 570, height: 320 })
  await page.getByRole('button', { name: 'Solo game' }).tap()
  await expect(page.getByTestId('device-prompt')).toContainText('600 × 260')
  await page.setViewportSize(landscape)
  await playing(page)
  await expect(page.getByTestId('hints-bar')).toHaveCount(0)
  const canvas = page.getByTestId('game-canvas')
  for (const size of [landscape, { width: 600, height: 260 }, { width: 1024, height: 768 }]) {
    await page.setViewportSize(size)
    await expect
      .poll(async () => {
        const field = await canvas.boundingBox()
        const right = await page.locator('[data-action=right]').boundingBox()
        const fire = await page.locator('[data-action=fire]').boundingBox()
        return !!(
          field &&
          right &&
          fire &&
          field.width >= 360 &&
          Math.abs(field.width / field.height - 5 / 3) < 0.01 &&
          field.x >= right.x + right.width &&
          field.x + field.width <= fire.x &&
          field.y >= 0 &&
          field.y + field.height <= size.height &&
          fire.x + fire.width <= size.width
        )
      })
      .toBe(true)
  }
  const before = await player(page)
  await page.locator('[data-action=fire]').tap()
  await expect.poll(async () => (await player(page)).lastShotTick).toBeGreaterThan(before.lastShotTick)
  await page.setViewportSize(portrait)
  await expect(canvas).toBeHidden()
  await page.getByRole('button', { name: 'Menu' }).tap()
  await page.getByRole('button', { name: 'Music on' }).tap()
  await expect(page.getByRole('button', { name: 'Music off' })).toBeVisible()
  await page.getByRole('button', { name: 'Forfeit' }).tap()
  await expect(page.getByTestId('game-over-headline')).toHaveText('GAME OVER')
  await page.getByTestId('replay-button').tap()
  await expect(page.getByTestId('device-prompt')).toBeVisible()
  await page.setViewportSize(landscape)
  await expect(canvas).toBeVisible()
  await page.getByRole('button', { name: 'Menu' }).tap()
  await page.getByRole('button', { name: 'Leave' }).tap()
  await expect(page.getByTestId('vaders-logo')).toBeVisible()
})

test('a portrait solo link waits for rotation before creating a room', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/room')) requests.push(request.url())
  })
  await page.setViewportSize(portrait)
  await page.goto('/solo')
  await expect(page.getByTestId('device-prompt')).toContainText('Rotate')
  expect(requests).toHaveLength(0)
  await page.setViewportSize(landscape)
  await expect(page.getByTestId('game-canvas')).toBeVisible()
  expect(requests).toHaveLength(1)
})

test('the code field stays reachable when a landscape keyboard shrinks the window', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Join room' }).tap()
  const code = page.getByLabel('Room code')
  await code.fill('ABC123')
  await page.setViewportSize({ width: landscape.width, height: 180 })
  await expect(code).toBeFocused()
  await expect(code).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: 'Join', exact: true })).toBeInViewport({ ratio: 1 })
})

test('two thumbs steer and fire together, rotation releases inputs and preserves the seat', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Playwright multi-touch injection requires Chromium CDP')
  await page.goto('/solo')
  await playing(page)
  const session = await page.context().newCDPSession(page)
  const point = async (action: string, id: number) => {
    const b = (await page.locator(`[data-action=${action}]`).boundingBox())!
    return { id, x: b.x + b.width / 2, y: b.y + b.height / 2 }
  }
  const first = await player(page)
  const left = await point('left', 1)
  const right = await point('right', 1)
  const fire = await point('fire', 2)
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [left, fire] })
  await expect.poll(async () => (await player(page)).x).toBeLessThan(first.x)
  await expect.poll(async () => (await player(page)).lastShotTick).toBeGreaterThan(first.lastShotTick)
  const shot = (await player(page)).lastShotTick
  const midway = { ...left, x: (left.x + right.x) / 2 }
  await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [midway, fire] })
  await expect(page.locator('[data-action=left]')).toHaveClass(/held/)
  await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [right, fire] })
  await expect.poll(async () => (await player(page)).inputState.right).toBe(true)
  await expect.poll(async () => (await player(page)).lastShotTick).toBeGreaterThan(shot)
  await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [left, fire] })
  await expect.poll(async () => (await player(page)).inputState.left).toBe(true)
  await page.setViewportSize(portrait)
  await expect(page.getByTestId('device-prompt')).toBeVisible()
  await expect.poll(async () => (await player(page)).inputState).toEqual({ left: false, right: false })
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await page.setViewportSize(landscape)
  await expect(page.getByTestId('game-canvas')).toBeVisible()
  await expect(page.getByTestId('device-prompt')).toHaveCount(0)
  // Turning the phone hides the board, which pauses a solo match.
  await page.getByTestId('resume').tap()
  const stopped = await player(page)
  expect(stopped.id).toBe(first.id)
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [await point('right', 3)] })
  await expect.poll(async () => (await player(page)).x).toBeGreaterThan(stopped.x)
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect.poll(async () => (await player(page)).inputState.right).toBe(false)
})

test('a shared link and a typed code connect phones and a desktop to one room', async ({ page, context, browser }) => {
  const desktop = await browser.newPage({ hasTouch: false, isMobile: false, viewport: { width: 1280, height: 720 } })
  try {
    await desktop.goto('/')
    await expect(desktop.getByTestId('vaders-logo')).toBeVisible()
    await desktop.keyboard.press('2')
    await expect(desktop.getByTestId('lobby-player-row')).toHaveCount(1)
    const room = desktop.url()
    await page.setViewportSize(portrait)
    await page.goto(room)
    await expect(page.getByTestId('lobby-player-row')).toHaveCount(2)
    const id = (await player(page)).id
    await page.getByRole('button', { name: 'Ready', exact: true }).tap()
    await expect(page.getByTestId('device-prompt')).toBeVisible()
    await expect(desktop.getByTestId('lobby-ready-ticker')).toContainText('0/2 ready')
    await page.getByRole('button', { name: 'Cancel' }).tap()
    await expect(page.getByRole('button', { name: 'Ready', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Ready', exact: true }).tap()
    await page.setViewportSize(landscape)
    await page.getByRole('button', { name: 'Unready' }).tap()
    expect((await player(page)).id).toBe(id)
    const friend = await context.newPage()
    await friend.setViewportSize({ width: 320, height: 568 })
    await friend.goto('/')
    await friend.getByRole('button', { name: 'Join room' }).tap()
    const code = friend.getByLabel('Room code')
    await code.fill(room.slice(-6))
    // Model a browser that shrinks the layout viewport while the software
    // keyboard is up. The tap blurs the field before the keyboard closes.
    await friend.setViewportSize({ width: 320, height: 248 })
    await expect(code).toBeFocused()
    await expect(code).toBeInViewport({ ratio: 1 })
    await expect(friend.getByRole('button', { name: 'Join', exact: true })).toBeInViewport({ ratio: 1 })
    await friend.getByRole('button', { name: 'Join', exact: true }).tap()
    await friend.setViewportSize(portrait)
    await expect(friend).toHaveURL(room)
    await expect(friend.getByTestId('lobby-player-row')).toHaveCount(3)
    await friend.setViewportSize(landscape)
    for (const phone of [page, friend]) {
      await expect(phone.getByTestId('lobby-player-row')).toHaveCount(3)
      await phone.getByRole('button', { name: 'Ready', exact: true }).tap()
    }
    await desktop.keyboard.press('Enter')
    await Promise.all([page, friend, desktop].map(playing))
    const seats = await Promise.all([page, friend, desktop].map(player))
    expect(new Set(seats.map((p) => p.id)).size).toBe(3)
    for (const client of [page, friend, desktop]) {
      const ids = await client.evaluate(() => Object.keys((window as GameWindow).__VADERS_STATE__.players).sort())
      expect(ids).toEqual(seats.map((p) => p.id).sort())
    }
  } finally {
    await desktop.close()
  }
})

test('a phone can host a room, leave it, and start solo from matchmaking', async ({ page }) => {
  await page.setViewportSize(portrait)
  await page.goto('/')
  await page.getByLabel('Name').fill('Orbit')
  await page.getByRole('button', { name: 'Create Room' }).tap()
  await expect(page.getByTestId('lobby-player-row')).toContainText('Orbit')
  await expect(page.getByRole('button', { name: 'Copy Link' })).toBeVisible()
  await page.getByRole('button', { name: 'Leave' }).tap()
  await page.getByRole('button', { name: 'Matchmaking' }).tap()
  await expect(page.getByTestId('lobby-player-row')).toHaveCount(1)
  await page.getByRole('button', { name: 'Start Solo' }).tap()
  await expect(page.getByTestId('device-prompt')).toBeVisible()
  await page.setViewportSize(landscape)
  await expect(page.getByTestId('game-canvas')).toBeVisible()
})
