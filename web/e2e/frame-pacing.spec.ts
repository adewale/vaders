import { expect, test } from '@playwright/test'
import { compactSync, packSync } from '../../shared/sync'
import { DEFAULT_DIFFICULTY } from '../../shared/types'
import { gameReducer } from '../../worker/src/game/reducer'
import { buildInitialSimState } from '../../worker/src/sim/runner'

// Manual comparison. Loading the browser under other tests would skew timing.
// The same seeded reducer run supplies the packets to both styles.
function replay(wave: number) {
  const players = wave === 1 ? 1 : 2
  let state = buildInitialSimState(DEFAULT_DIFFICULTY, players, 171)
  state.wave = state.wipeWaveNumber = wave
  const frames: string[] = []
  for (let step = 1; step <= 300 && frames.length < 167; step++) {
    for (let slot = 1; step > 90 && slot <= players; slot++) {
      const playerId = `bot-${slot}`
      if (step % 5 === 0) {
        const x = state.players[playerId].x
        const lane = players === 1 ? 60 : slot === 1 ? 38 : 82
        const aim = lane + Math.round(19 * Math.sin(step / 21))
        state = gameReducer(state, { type: 'PLAYER_INPUT', playerId, input: { left: aim < x, right: aim > x } }).state
      }
      if ((step + slot * 3) % 11 === 0) state = gameReducer(state, { type: 'PLAYER_SHOOT', playerId }).state
    }
    state = gameReducer(state, { type: 'TICK' }).state
    if (state.status !== 'playing') continue
    frames.push(
      JSON.stringify(frames.length ? packSync(compactSync(state)) : { type: 'sync', state, playerId: 'bot-1' }),
    )
  }
  return { frames, interval: state.config.tickIntervalMs }
}

if (process.env.VADERS_PROFILE) {
  for (const wave of [1, 5]) {
    for (const style of ['classic', 'cel']) {
      test(`wave ${wave} ${style}`, async ({ page }) => {
        const { frames, interval } = replay(wave)
        expect(frames).toHaveLength(167)
        await page.addInitScript((art) => localStorage.setItem('vaders.artStyle', art), style)
        let send!: (frame: string) => void
        await page.routeWebSocket('**/room/SIM000/ws', (socket) => {
          send = (frame) => socket.send(frame)
          socket.onMessage((data) => {
            const message = JSON.parse(data.toString())
            if (message.type === 'join') send(frames[0])
            if (message.type === 'ping') send('{"type":"pong"}')
          })
        })
        await page.goto('/room/SIM000')
        const board = page.getByTestId('game-canvas')
        await expect(board).toHaveAttribute('data-art', style)
        await page.evaluate(() => document.fonts.ready.then(() => {}))
        const start = performance.now()
        for (let i = 1; i < frames.length; i++) {
          await new Promise((resolve) => setTimeout(resolve, Math.max(0, start + i * interval - performance.now())))
          send(frames[i])
          if (i === 18) {
            await page.evaluate(() => {
              // Count actual game paints. The visibility loop still receives
              // every callback when the renderer falls back to 30 FPS.
              // Classic paints a canvas that is never on the page, so watch them all.
              const { prototype } = CanvasRenderingContext2D
              const { fillRect } = prototype
              const times: number[] = []
              Object.assign(window, { frameTimes: times })
              prototype.fillRect = function (x, y, w, h) {
                if (x === 0 && y === 0 && w === 960 && h === 576) {
                  const t = document.timeline.currentTime
                  if (typeof t === 'number' && t !== times.at(-1)) times.push(t)
                }
                fillRect.call(this, x, y, w, h)
              }
            })
          }
        }
        const times = await page.evaluate(() => (window as Window & { frameTimes: number[] }).frameTimes)
        expect(times.length).toBeGreaterThan(1)
        const gaps = times
          .slice(1)
          .map((time, i) => time - times[i])
          .sort((a, b) => a - b)
        const fps = (1000 * gaps.length) / (times[times.length - 1] - times[0])
        console.log({
          wave,
          style,
          fps: fps.toFixed(1),
          p95Ms: gaps[Math.floor(0.95 * gaps.length)].toFixed(1),
          over25Ms: gaps.filter((n) => n > 25).length,
          over42Ms: gaps.filter((n) => n > 42).length,
          frames: gaps.length,
        })
      })
    }
  }
}
