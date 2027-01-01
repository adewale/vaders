import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { expect, test, type Page } from '@playwright/test'
import { RECONNECT_CLOSE_CODE } from '../../shared/types'
import { trackGameSocket, type GameWindow, type WithSocket } from './gameWindow'

function terminalPlayer(room: string, server: string, home: string) {
  // Keep audio settings and terminal detection independent of the developer's machine.
  mkdirSync(`${home}/.config/vaders`, { recursive: true })
  writeFileSync(`${home}/.config/vaders/config.json`, '{"musicMuted":true,"audioMuted":true}')
  const child = spawn('bun', ['run', 'src/App.cross-play.tsx', room], {
    cwd: new URL('../../client/', import.meta.url),
    env: {
      PATH: process.env.PATH,
      HOME: home,
      TERM: 'xterm-256color',
      LANG: 'en_US.UTF-8',
      VADERS_ASCII: process.env.VADERS_ASCII,
      VADERS_DEBUG: '0',
      VADERS_SERVER: server,
    },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  return {
    async frame(key = ''): Promise<string> {
      child.stdin.write(`${key}\n`)
      const line = await lines.next()
      if (line.done) throw new Error('Terminal exited before returning a frame')
      return JSON.parse(line.value)
    },
    stop: () => child.stdin.end(),
  }
}

async function roster(page: Page) {
  return page.evaluate(() =>
    Object.values((window as GameWindow).__VADERS_STATE__.players)
      .sort((a, b) => a.slot - b.slot)
      .map(({ id, slot, color, name }) => ({ id, slot, color, name })),
  )
}

test('Cel, Classic and OpenTUI play, score and rematch in the same room', async ({
  browser,
  page: cel,
  browserName,
}, info) => {
  test.skip(browserName !== 'chromium' || !!process.env.PLAYWRIGHT_BASE_URL, 'Local mixed-client check')
  test.setTimeout(45000)
  await trackGameSocket(cel)
  await cel.goto('/')
  await expect(cel.getByTestId('vaders-logo')).toBeVisible()
  await cel.keyboard.press('2')
  await expect(cel.getByTestId('lobby-player-row')).toHaveCount(1)
  const { room, server } = await cel.evaluate(() => {
    const w = window as WithSocket
    return { room: w.__VADERS_STATE__.roomCode, server: new URL(w.gameSocket.url).origin.replace(/^ws/, 'http') }
  })
  expect(['localhost', '127.0.0.1', '[::1]']).toContain(new URL(server).hostname)
  const classic = await browser.newPage()
  const pages = [cel, classic]
  await trackGameSocket(classic)
  await classic.addInitScript(() => localStorage.setItem('vaders.artStyle', 'classic'))
  await classic.goto(cel.url())
  await expect(classic.getByTestId('lobby-player-row')).toHaveCount(2)
  const tui = terminalPlayer(room, server, info.outputPath('terminal'))
  try {
    await expect.poll(() => tui.frame()).toContain('0/3 ready')
    for (const page of pages) await expect(page.getByTestId('lobby-player-row')).toHaveCount(3)
    const seats = await roster(cel)
    expect(seats.map((p) => p.slot)).toEqual([1, 2, 3])
    expect(seats[2].name).toBe('Terminal')
    await tui.frame('RETURN')
    for (const page of pages) await page.keyboard.press('Enter')
    await Promise.all(
      pages.map((page) => page.waitForFunction(() => (window as GameWindow).__VADERS_STATE__.status === 'playing')),
    )
    await expect(cel.getByTestId('game-canvas')).toHaveAttribute('data-art', 'cel')
    await expect(classic.getByTestId('game-canvas')).toHaveAttribute('data-art', 'classic')
    await expect.poll(() => tui.frame()).toContain('YOU ^P3')

    const id = seats[2].id
    const start = await cel.evaluate((id) => (window as GameWindow).__VADERS_STATE__.players[id].x, id)
    await tui.frame('ARROW_LEFT')
    await tui.frame(' ')
    for (const page of pages) await page.keyboard.press('Space')
    for (const page of pages) {
      await page.waitForFunction(
        ({ id, start }) => {
          const { players } = (window as GameWindow).__VADERS_STATE__
          return players[id].x === start - 2 && Object.values(players).every((p) => (p.shots ?? 0) > 0)
        },
        { id, start },
      )
    }

    // Require a terminal kill so agreement on a zero score cannot pass.
    // Several shots may be needed to get through a bunker.
    await expect
      .poll(
        async () => {
          await tui.frame(' ')
          return cel.evaluate((id) => (window as GameWindow).__VADERS_STATE__.players[id].kills, id)
        },
        { intervals: [180], timeout: 15000 },
      )
      .toBeGreaterThan(0)
    await expect.poll(() => tui.frame()).toMatch(/SCORE:0*[1-9]/)

    await classic.evaluate(
      (code) => (window as WithSocket).gameSocket.close(code, 'Heartbeat timeout'),
      RECONNECT_CLOSE_CODE,
    )
    await expect(cel.getByTestId('reserved-seats')).toContainText(/P2 \d+s/)
    await expect(cel.getByTestId('reserved-seats')).toHaveCount(0, { timeout: 12000 })
    await expect(classic.getByTestId('game-canvas')).toHaveAttribute('data-art', 'classic')
    expect(await roster(classic)).toEqual(seats)

    await cel.keyboard.press('x')
    await cel.getByTestId('confirm-forfeit').click()
    await expect(cel.getByTestId('leaderboard-row')).toHaveCount(3)
    const { score, players, entities } = await cel.evaluate(() => (window as GameWindow).__VADERS_STATE__)
    expect(score).toBeGreaterThan(0)
    for (const page of pages) {
      await expect(page.getByTestId('leaderboard-row')).toHaveCount(3)
      await expect(page.locator('#match-score p').first()).toHaveText(`Score: ${score}`)
      await expect(page.locator('[data-testid="leaderboard-row"][data-slot="3"]')).toHaveAttribute(
        'data-kills',
        String(players[id].kills),
      )
    }
    // Compare the settled state. Live snapshots can legitimately be a tick apart.
    expect(await classic.evaluate(() => (window as GameWindow).__VADERS_STATE__.entities)).toEqual(entities)
    await expect.poll(async () => (await tui.frame()).match(/Final Score: (\d+)/)?.[1]).toBe(String(score))
    await tui.frame('r')
    await expect(classic.getByTestId('rematch-votes')).toContainText('1/3')
    for (const page of pages) await page.getByTestId('rematch-button').click()
    await expect.poll(() => tui.frame()).toContain('0/3 ready')
    for (const page of pages) {
      await expect(page.getByTestId('lobby-player-row')).toHaveCount(3)
      expect(await roster(page)).toEqual(seats)
    }
  } finally {
    tui.stop()
    await classic.close()
  }
})
