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
  await page.getByRole('link', { name: 'Diver', exact: true }).click()
  await page.locator('aside.details').getByRole('button', { name: 'Pause' }).click()
  const colours = await page.locator('aside.details .big canvas').evaluate((canvas: HTMLCanvasElement) => {
    const data = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data ?? []
    const seen = new Set<string>()
    for (let i = 0; i < data.length; i += 4) seen.add(`${data[i]},${data[i + 1]},${data[i + 2]}`)
    return seen.size
  })
  expect(colours).toBeGreaterThan(50) // A blank picture has one.
  expect(errors).toEqual([])
})

test('the quick kill is one entry, and links to its single notes still work', async ({ page }) => {
  await page.goto('/workshop.html#sound-kill-streak-9')
  await expect(page.locator('#sound-kill-streak-9')).toBeInViewport()
  await expect(page.locator('[data-found]')).toHaveAttribute('id', 'sound-kill-streak-9')
  await expect(page.locator('.notes li')).toHaveCount(8)
  // Pressing a note used to leave the style in the address.
  await page.goto('/workshop.html#sound-kill-streak-2-cel')
  await expect(page.locator('[data-found]')).toHaveAttribute('id', 'sound-kill-streak-2')
  await page.goto('/workshop.html#loudness-kill-streak-9')
  await expect(page.locator('[data-found]')).toHaveAttribute('id', 'loudness-kill-streak')

  // A note is lit for a third of a second, so look at every frame.
  const top = page.waitForFunction(() => document.querySelector('#sound-kill-streak-9[data-on]'), null, {
    timeout: 8000,
  })
  await page.getByRole('button', { name: 'Play every note of Quick kill, Cel' }).click()
  await top
  await expect(page.locator('.notes [data-on]')).toHaveCount(0)
})

test('the workshop plays any wave in the real game', async ({ page }) => {
  const errors: Error[] = []
  page.on('pageerror', (e) => errors.push(e))
  const reads = (name: string) => page.locator('.now div', { hasText: name }).locator('dd')
  await page.goto('/workshop.html#play')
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

test('a quick kill plays with the music, and the old bell is there to compare', async ({ page }) => {
  const errors: Error[] = []
  page.on('pageerror', (e) => errors.push(e))
  // The rolled chord at the ninth kill is the only thing that rings for so long.
  await page.addInitScript(() => {
    const { start } = AudioBufferSourceNode.prototype
    AudioBufferSourceNode.prototype.start = function (...when) {
      if (this.buffer?.sampleRate === 22050 && this.buffer.duration === 0.8) document.body.dataset.rolled = 'true'
      start.apply(this, when)
    }
  })
  await page.goto('/workshop.html#sounds')
  await page.getByRole('link', { name: 'Hear them with the music in the Feel room' }).click()
  await expect(page).toHaveURL(/#feel\?trick=rising-pitch$/)
  await expect(page.getByRole('button', { name: 'As in the game' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'The old bell' }).click()
  await expect(page).toHaveURL(/bell=before/)
  await page.getByRole('button', { name: 'As in the game' }).click()
  await expect(page).toHaveURL(/#feel\?trick=rising-pitch$/)
  await expect(page.frameLocator('[data-side="with"] iframe').locator('body[data-rolled]')).toBeAttached({
    timeout: 25_000,
  })
  await expect(page.frameLocator('[data-side="without"] iframe').locator('body[data-rolled]')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('the workshop shows each trick with it and without it', async ({ page }) => {
  const errors: Error[] = []
  page.on('pageerror', (e) => errors.push(e))
  const figure = (side: 'without' | 'with') => page.locator(`[data-side="${side}"] dd`)
  const pick = (name: string) => page.locator('.list').getByRole('button', { name }).click()
  await page.goto('/workshop.html#feel')
  await expect(page.locator('.duel .frame[data-ready="true"]')).toHaveCount(2)

  // The demo holds the fire key in both games.
  await expect.poll(async () => Number(await figure('with').textContent())).toBeGreaterThan(5)
  await expect(figure('without')).toHaveText('1')

  await pick('Held keys carry over')
  await expect(figure('without')).toHaveText('Never', { timeout: 10_000 })
  await expect(figure('with')).toHaveText(/^0\.\d\d s$/)

  await pick('Fair hit area')
  await expect(figure('without')).toHaveText('1')
  await expect(figure('with')).toHaveText('0')
  await page.getByLabel('Hull that can be hit').fill('3')
  await expect(page).toHaveURL(/amount=7/)
  await expect(figure('with')).toHaveText('1', { timeout: 10_000 })

  // The first key takes both ships from the demo, and is not lost on the way.
  await pick('Newest key wins')
  await page.keyboard.down('ArrowLeft')
  await expect(page.getByText('You are flying both ships.')).toBeVisible()
  await page.keyboard.down('ArrowRight')
  await expect(figure('without')).not.toHaveText('0.00 s')
  await expect(figure('with')).toHaveText('0.00 s')
  expect(errors).toEqual([])
})

test('the workshop opens the screens of the real game', async ({ page }) => {
  const errors: Error[] = []
  page.on('pageerror', (e) => errors.push(e))
  test.setTimeout(150_000)
  // Wide enough for the list beside the picture.
  await page.setViewportSize({ width: 1700, height: 900 })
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
  // Names lie over a dialog too, and a click goes to them instead of to the game.
  await page.goto('/workshop.html#screens?show=forfeit&names=true')
  await expect(page.locator('.frame')).toHaveAttribute('data-shown', 'true', { timeout: 15_000 })
  const { x, y, width, height } = (await page.locator('.frame').boundingBox())!
  await page.mouse.click(x + width / 2, y + height * 0.584)
  await expect(page).toHaveURL(/mark=end-game-for-everyone-button/)
  await expect(page.frameLocator('iframe').getByRole('dialog')).toBeVisible()
  // The same thing again takes the mark away, and its name in the margin puts it back.
  await page.mouse.click(x + width / 2, y + height * 0.584)
  await expect(page).not.toHaveURL(/mark=/)
  const name = page.getByRole('link', { name: 'End game for everyone button' })
  await name.click()
  await expect(page).toHaveURL(/mark=end-game-for-everyone-button/)
  await expect(name).toHaveAttribute('aria-current', 'true')
  await expect(page.locator('.stage header p')).toContainText('End game for everyone button')
  await expect(page.locator('.stage header p')).toBeInViewport()
  // A name means the same thing in every style, the terminal's picture included.
  for (const style of ['classic', 'terminal']) {
    await page.goto(`/workshop.html#screens?show=match-team&style=${style}&mark=crab`)
    await expect(page.locator('.stage header p')).toContainText('Crab', { timeout: 15_000 })
  }
  const shot = (await page.locator('.shot').boundingBox())!
  await page.mouse.click(shot.x + (shot.width * 62) / 120, shot.y + (shot.height * 16) / 36)
  await expect(page).toHaveURL(/mark=octopus$/)
  await page.getByRole('link', { name: 'Open it in Sprites' }).click()
  await expect(page).toHaveURL(/#alien-octopus-terminal$/)
  // A terminal menu has the same names, and links from before it did still count its lines.
  await page.goto('/workshop.html#screens?show=main-menu&style=terminal&mark=line-12')
  await expect(page.locator('.stage header p')).toContainText('Line 12')
  await page.getByRole('link', { name: 'Join room button' }).click()
  await expect(page).toHaveURL(/mark=join-room-button/)
  // Three pictures share one list of names, and what is pointed at in one lights up in all.
  await page.goto('/workshop.html#screens?show=main-menu&style=all')
  const join = page.locator('.names').getByRole('link', { name: 'Join room button' })
  await expect(join).toBeVisible({ timeout: 15_000 })
  const picture = (await page.locator('.shot canvas').boundingBox())!
  await page.mouse.move(picture.x + picture.width * 0.2, picture.y + (picture.height * 13.5) / 36)
  await expect(join).toHaveAttribute('data-on', 'pointed')
  await page.goto('/workshop.html#screens')
  await page.getByText('Show names').click()
  await page.locator('.list').getByRole('button', { name: 'Match on a phone' }).click()
  await page.locator('.list').getByRole('button', { name: 'Window too narrow' }).click()

  await page.goBack()
  await expect(page.locator('.list [aria-pressed="true"]')).not.toHaveText('Window too narrow')
  expect(errors).toEqual([])
})

test('everything in the workshop has a name and a link of its own', async ({ page }) => {
  const errors: Error[] = []
  page.on('pageerror', (e) => errors.push(e))
  const all: string[] = []
  const known = (room: string) => (room === 'Sprites' ? 'graphics' : room.toLowerCase())
  await page.goto('/workshop.html')
  for (const room of ['Sprites', 'Sounds', 'Words', 'Difficulty', 'Rules', 'Colours']) {
    await page.locator('.rooms').getByRole('link', { name: room }).click()
    await expect(page.locator('main')).toHaveAttribute('data-room', known(room))
    const { ids, lost } = await page.locator('main').evaluate((main) => ({
      ids: [...main.querySelectorAll('[id]')].map((e) => e.id),
      lost: [...document.querySelectorAll('a.to, .links a')]
        .map((a) => a.getAttribute('href')!)
        .filter((href) => !main.querySelector(`[id="${href.slice(1)}"]`)),
    }))
    expect(lost, `links in ${room} that lead nowhere`).toEqual([])
    all.push(...ids)
    // A fresh visit finds the room again from the last thing in it.
    const last = ids.at(-1)!
    await page.evaluate((id) => {
      location.hash = id
    }, last)
    await expect(page.locator('main')).toHaveAttribute('data-room', known(room))
    await expect(page.locator(`[id="${last}"]`)).toBeInViewport()
  }
  expect(all.length).toBeGreaterThan(400)
  expect(all.filter((id, i) => all.indexOf(id) !== i)).toEqual([])
  expect(errors).toEqual([])
})

test('a sprite opens from its link, and its frames and styles have links too', async ({ page }) => {
  const errors: Error[] = []
  page.on('pageerror', (e) => errors.push(e))
  const side = page.locator('aside.details')
  const title = side.getByRole('heading')
  await page.goto('/workshop.html#alien-weaver')
  await expect(title).toHaveText('Weaver')
  await expect(page.locator('#alien-weaver')).toHaveAttribute('aria-current', 'true')
  const before = await page.evaluate(() => scrollY)
  await page.getByRole('link', { name: 'Captor' }).click()
  await expect(page).toHaveURL(/#alien-captor$/)
  await expect(title).toHaveText('Captor')
  expect(await page.evaluate(() => scrollY)).toBe(before)
  await page.goBack()
  await expect(title).toHaveText('Weaver')

  await side.getByRole('button', { name: 'Frame 2' }).click()
  await expect(page).toHaveURL(/#alien-weaver-cel\?frame=2$/)
  await side.getByRole('link', { name: 'Classic' }).first().click()
  await expect(page).toHaveURL(/#alien-weaver-classic/)

  await page.goto('/workshop.html#blast-alien-cel?frame=9')
  await expect(side.getByText('Frame 9 of 27')).toBeVisible()
  await side.getByRole('button', { name: 'Forward one frame' }).click()
  await expect(page).toHaveURL(/#blast-alien-cel\?frame=10$/)
  await page.getByRole('button', { name: 'Larger' }).click()
  await expect(page.getByRole('dialog').getByText('Frame 10 of 27')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/#blast-alien-cel\?frame=10$/)
  expect(errors).toEqual([])
})

test('search works from a picked sprite, and links keep the style', async ({ page }) => {
  await page.goto('/workshop.html#alien-crab')
  const cells = page.locator('.cell')
  for (const words of ['explosion', 'hearts']) {
    await page.getByRole('searchbox').click()
    await page.getByRole('searchbox').fill('')
    await page.keyboard.type(words)
    await expect(page.getByRole('searchbox')).toHaveValue(words)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect.poll(async () => (await cells.first().locator('canvas').boundingBox())!.width).toBeGreaterThan(60)
  }
  await page.getByRole('link', { name: 'Lives', exact: true }).click()
  await expect(page.locator('aside.details').getByRole('heading')).toHaveText('Lives')

  await page.getByRole('button', { name: 'Classic' }).click()
  await expect(page).toHaveURL(/#score-lives-classic$/)
  await page.reload()
  await expect(page.locator('.sheet')).toHaveAttribute('data-look', 'classic')
})

test('something picked in a match opens in the sheet', async ({ page }) => {
  await page.goto('/workshop.html#play?wave=8&names=true&speed=0')
  await expect(page.locator('.frame[data-ready="true"]')).toBeVisible()
  // The second barrier is always in the same place.
  const { x, y, width, height } = (await page.locator('.frame').boundingBox())!
  await page.mouse.click(x + width * 0.42, y + height * 0.69)
  await expect(page.locator('.caption')).toContainText('Barrier, undamaged')
  // The address stays the match's own. What it links to is in the sheet.
  await expect(page).toHaveURL(/#play\?wave=8&speed=0&names=true$/)
  await page.getByRole('link', { name: 'Open it in Sprites' }).click()
  await expect(page).toHaveURL(/#barrier-4$/)
  await expect(page.locator('aside.details').getByRole('heading')).toHaveText('Barrier, undamaged')
  await page.goBack()
  await expect(page.locator('.frame[data-ready="true"]')).toBeVisible()
})

test.describe('on a phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 360, height: 660 } })
  test('the picture of a screen comes before its settings', async ({ page, browserName }) => {
    test.skip(browserName === 'firefox', 'Playwright does not emulate a phone in Firefox')
    await page.goto('/workshop.html#screens')
    await expect(page.locator('.frame')).toHaveAttribute('data-shown', 'true', { timeout: 20_000 })
    const box = (await page.locator('.frame').boundingBox())!
    expect(box.y + box.height).toBeLessThan(660)
    // The title opens the list of screens.
    await page.getByRole('combobox', { name: 'Screen' }).selectOption('lobby-team')
    await expect(page.getByRole('heading', { level: 2, name: 'Lobby, four players' })).toBeVisible()
    await page.getByRole('button', { name: 'Next' }).tap()
    await expect(page).toHaveURL(/show=countdown/)
  })
  test('a sprite opens over the sheet, and closes', async ({ page, browserName }) => {
    test.skip(browserName === 'firefox', 'Playwright does not emulate a phone in Firefox')
    await page.goto('/workshop.html')
    await page.getByRole('link', { name: 'Diver', exact: true }).tap()
    await expect(page.getByRole('dialog').getByRole('heading')).toHaveText('Diver')
    await page.getByRole('button', { name: 'Close' }).tap()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    // Nothing is wider than the phone.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  })
  test('taking over brings both games, their results and the buttons into view', async ({ page, browserName }) => {
    test.skip(browserName === 'firefox', 'Playwright does not emulate a phone in Firefox')
    await page.goto('/workshop#feel')
    await expect(page.locator('.duel .frame[data-ready="true"]')).toHaveCount(2, { timeout: 20_000 })
    await page.getByRole('button', { name: 'Right, in both games' }).tap()
    await expect(page.getByText('You are flying both ships.')).toBeVisible()
    await expect(async () => {
      const bar = (await page.locator('nav').boundingBox())!
      const pad = (await page.locator('.pad').boundingBox())!
      for (const part of await page.locator('.duel :is(figcaption, .frame, .score)').all()) {
        const box = (await part.boundingBox())!
        expect(box.y).toBeGreaterThanOrEqual(bar.y + bar.height)
        expect(box.y + box.height).toBeLessThanOrEqual(pad.y)
      }
    }).toPass()
  })
})
