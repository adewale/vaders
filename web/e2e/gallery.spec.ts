import { expect, test } from '@playwright/test'

/** The preview page in a real browser: pictures get painted and buttons make a noise. */
test('the sound and graphics page paints its pictures and plays its sounds', async ({ page }) => {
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
  await page.goto('/gallery.html')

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
