import { expect, test } from '@playwright/test'

/** The workshop in a real browser: pictures get painted, buttons make a noise and the game runs. */
test('the workshop paints its pictures and plays its sounds', async ({ page }) => {
  const errors: Error[] = []
  page.on('pageerror', (e) => errors.push(e))
  await page.addInitScript(() => {
    const connect = AudioNode.prototype.connect as (...args: unknown[]) => AudioNode
    AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
      const [to] = args
      if (to instanceof AudioDestinationNode) {
        const w = window as unknown as { tap?: AnalyserNode }
        w.tap ??= to.context.createAnalyser()
        connect.call(this, w.tap)
      }
      return connect.apply(this, args)
    } as typeof AudioNode.prototype.connect
  })
  const audible = () =>
    page.evaluate(() => {
      const { tap } = window as unknown as { tap: AnalyserNode }
      const wave = new Float32Array(tap.fftSize)
      tap.getFloatTimeDomainData(wave)
      return wave.some((x) => Math.abs(x) > 0.002)
    })
  await page.goto('/workshop.html#sounds')

  for (const look of ['Cel', 'Classic', 'Terminal']) {
    await page.getByRole('button', { name: `Play Ship captured, ${look}` }).click()
    await expect.poll(audible, { intervals: [30], message: look }).toBe(true)
    await expect.poll(audible).toBe(false)
  }
  await page.getByRole('button', { name: 'Play Wave 1, Cel' }).click()
  await expect.poll(audible).toBe(true)
  await page.getByRole('button', { name: 'Stop music: Wave 1' }).click()
  await expect.poll(audible).toBe(false)

  await page.getByRole('searchbox').fill('diver')
  await page.getByRole('button', { name: 'Diver, Cel' }).click()
  await page.getByRole('button', { name: 'Pause' }).click()
  const colours = await page.locator('dialog canvas').evaluate((canvas: HTMLCanvasElement) => {
    const data = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data ?? []
    const seen = new Set<string>()
    for (let i = 0; i < data.length; i += 4) seen.add(`${data[i]},${data[i + 1]},${data[i + 2]}`)
    return seen.size
  })
  expect(colours).toBeGreaterThan(50) // A blank picture has one.
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('the workshop plays any wave in the real game', async ({ page }) => {
  const errors: Error[] = []
  page.on('pageerror', (e) => errors.push(e))
  const reads = (name: string) => page.locator('.now div', { hasText: name }).locator('dd')
  await page.goto('/workshop.html')
  await page.getByRole('button', { name: '7 Abduction' }).click()
  await expect(reads('Right now')).toHaveText('Playing')
  await expect(page.getByRole('heading', { name: 'Wave 7: Abduction' })).toBeVisible()
  const score = async () => Number(await reads('Score').textContent())
  await expect.poll(score).toBeGreaterThan(0) // The autopilot shoots.

  await page.getByRole('button', { name: 'Pause' }).click()
  const held = await score()
  await page.waitForTimeout(500)
  expect(await score()).toBe(held)

  // The style changes in the match that is on, and stays on this page.
  await page.getByRole('button', { name: 'Classic' }).click()
  await expect(page.frameLocator('iframe').getByTestId('game-canvas')).toHaveAttribute('data-art', 'classic')
  expect(await score()).toBe(held)
  expect(await page.evaluate(() => localStorage.length)).toBe(0)

  await page.getByRole('button', { name: '1×' }).click()
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByLabel('Autopilot')).not.toBeChecked()

  // Leaving between waves shows the result, not the last title card.
  await page.getByRole('button', { name: 'Title card' }).click()
  await page.getByRole('button', { name: '1', exact: true }).click()
  await expect(page.locator('.frame')).toHaveAttribute('data-ready', 'true')
  await expect(reads('Right now')).toHaveText('Title card')
  await page.keyboard.press('x')
  await expect(page.frameLocator('iframe').getByText('GAME OVER')).toBeVisible()
  expect(errors).toEqual([])
})

test('the workshop opens the screens of the real game', async ({ page }) => {
  const errors: Error[] = []
  page.on('pageerror', (e) => errors.push(e))
  test.setTimeout(150_000)
  await page.goto('/workshop.html#screens')
  const count = await page.locator('.list button').count()
  expect(count).toBeGreaterThan(30)
  for (let i = 0; i < count; i++) {
    const name = await page.locator('.list button').nth(i).textContent()
    await page.locator('.list button').nth(i).click()
    await expect(page.getByRole('heading', { level: 2, name: name!, exact: true })).toBeVisible()
    // The frame says so itself, once the words that belong to the screen are there.
    await expect(page.locator('.frame'), name!).toHaveAttribute('data-shown', 'true', { timeout: 15_000 })
  }
  await page.goBack()
  await expect(page.locator('.list [aria-pressed="true"]')).not.toHaveText('Window too narrow')
  expect(errors).toEqual([])
})
