import { expect, test } from '@playwright/test'
import { createTeamStats } from '../../shared/team'
import { createAlienFormation } from '../../shared/types'
import { coopState } from '../src/testing/coopFixture'

for (const touch of [true, false]) {
  test.describe(touch ? 'Minimum phone' : 'Desktop', () => {
    const viewport = touch ? { width: 600, height: 260 } : { width: 1200, height: 720 }
    test.use({ hasTouch: touch, viewport })

    test('chapter callouts leave the board clear and save credit stays with the right player', async ({ page }) => {
      const state = coopState(4, {
        tick: 100,
        wave: 7,
        teamStats: createTeamStats(),
        chapter: { started: 1 },
        entities: createAlienFormation(11, 4),
      })
      let sync!: () => void
      await page.routeWebSocket('**/room/TESTCC/ws', (socket) => {
        sync = () => socket.send(JSON.stringify({ type: 'sync', playerId: 'player-2', state }))
        socket.onMessage((message) => {
          if (JSON.parse(message.toString()).type === 'join') sync()
        })
      })
      await page.goto('/room/TESTCC')
      const canvas = page.getByTestId('game-canvas')
      await expect(canvas).toBeVisible()
      const board = (await canvas.boundingBox())!
      expect(board.width).toBeGreaterThanOrEqual(360)

      state.tick++
      state.chapter!.notice = { text: 'P2 CAPTURED  /  SHOOT THE CAPTOR', kind: 'capture', until: 120 }
      state.entities.push({ ...createAlienFormation(1, 1)[0], id: 'carrier', y: 21, role: 'captor', captive: 2 })
      Object.assign(state.players['player-2'], { alive: false, captured: true })
      sync()
      const banner = page.getByTestId('chapter-banner')
      await expect(banner).toHaveText('P2 CAPTURED / SHOOT THE CAPTOR')
      await expect(banner).toBeInViewport({ ratio: 1 })
      // It scales in, so measure where it comes to rest.
      await expect.poll(async () => (await banner.boundingBox())!.y).toBeGreaterThanOrEqual(board.y + board.height)
      expect(await canvas.boundingBox()).toEqual(board)
      if (!touch) await expect(page.getByTestId('hints-bar')).toBeHidden()
      state.tick = 120
      sync()
      await expect(banner).toHaveText('FREE P2 / SHOOT THE CAPTOR')
      state.tick++
      state.entities = []
      state.status = 'wipe_exit'
      state.wave++
      state.teamStats!.lastAward = { wave: 7, kind: 'save' }
      state.chapter!.notice = { text: 'P3 SAVED THE SQUAD', kind: 'save', until: 181 }
      sync()
      await expect(banner).toHaveCount(0)
      await expect(page.getByTestId('wave-award')).toHaveText('P3 SAVED THE SQUAD')
      if (!touch) await expect(page.getByTestId('hints-bar')).toBeVisible()

      state.tick++
      state.status = 'game_over'
      state.result = 'defeat'
      state.players['player-3'].savedWave = 7
      state.players['player-1'].rescues = 2
      state.players['player-1'].kills = 5
      state.players['player-2'].interceptions = 1
      sync()
      const rows = page.getByTestId('leaderboard-row')
      await expect(rows).toHaveCount(4)
      await expect(rows.first()).toHaveAttribute('data-kills', '5')
      await expect(page.getByTestId('match-highlight')).toHaveCount(3)
      for (const [slot, text] of [
        [1, 'RESCUER x2'],
        [2, 'GUARDIAN x1'],
        [3, 'LAST STAND W7'],
      ] as const) {
        const award = page.locator(`[data-slot="${slot}"]`).getByTestId('match-highlight')
        await expect(award).toHaveText(text)
        await expect(award).toBeInViewport({ ratio: 1 })
      }
      await expect(page.getByTestId('rematch-button')).toBeEnabled()
    })
  })
}
