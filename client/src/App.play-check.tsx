// Manual-only: bun test ./client/src/App.play-check.tsx
// Plays the real <App> in a terminal that reports key releases. The network is
// the workshop's room, which runs the server's own rules in this process.
import { afterEach, beforeEach, expect, test } from 'bun:test'
import { localSocket, live } from '../../web/src/workshop/game/socket'
import { ME, newMatch, type Match } from '../../web/src/workshop/game/room'
import type { GameState } from '../../shared/types'

Object.assign(process.env, { TERM: 'xterm-kitty', COLORTERM: 'truecolor', LANG: 'en_US.UTF-8' })
for (const name of ['TMUX', 'STY', 'TERM_PROGRAM', 'LC_ALL', 'VADERS_ASCII', 'NO_COLOR']) delete process.env[name]
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { AudioManager, MusicManager } = await import('./audio')
const heard: string[] = []
AudioManager.prototype.play = (sound) => void heard.push(sound)
MusicManager.prototype.start = async () => {}
const { bestStore } = await import('./config/userConfig')
let bests = {}
Object.assign(bestStore, { load: () => bests, save: (b: object) => void (bests = b) })
const { createTestRenderer } = await import('@opentui/core/testing')
const { createRoot } = await import('@opentui/react')
const { act } = await import('react')
const { App } = await import('./App')
const { TerminalSizeProvider } = await import('./hooks/useTerminalSize')

const CODES: Record<string, string> = {
  left: '1;1:?D',
  right: '1;1:?C',
  space: '32;1:?u',
  p: '112;1:?u',
  '?': '63;1:?u',
}
let teardown = () => {}
beforeEach(() => {
  heard.length = 0
  bests = {}
})
afterEach(() => teardown())

async function play(match: Partial<Match> = {}, prepare = (state: GameState) => state) {
  const full: Match = { wave: 1, crew: 1, from: 'start', endless: false, repeat: false, skill: 'novice', ...match }
  globalThis.WebSocket = localSocket(
    { look: 'cel', device: 'desktop', calm: false, match: full },
    { id: 't', name: 't', note: '', shows: '', state: () => prepare(newMatch(full, 7)) },
  ) as never
  const setup = await createTestRenderer({ width: 120, height: 36, targetFps: 1, maxFps: 1, kittyKeyboard: true })
  setup.renderer.pause()
  const root = createRoot(setup.renderer)
  act(() =>
    root.render(
      <TerminalSizeProvider>
        <App roomCode="VADERS" playerName="Pilot" matchmake={false} solo={false} />
      </TerminalSizeProvider>,
    ),
  )
  teardown = () => {
    act(() => root.unmount())
    setup.renderer.destroy()
  }
  const wait = (ms: number) => act(() => new Promise<void>((done) => setTimeout(done, ms)))
  await wait(100)
  const type = (key: string, kind: number) =>
    act(() => void setup.renderer.stdin.emit('data', Buffer.from(`\x1b[${CODES[key].replace('?', String(kind))}`)))
  return {
    wait,
    /** Real time for the trigger's timer, and a tick of the room for each thirtieth of a second. */
    async run(ticks: number) {
      for (let i = 0; i < ticks; i++) {
        live.room!.tick()
        await wait(33)
      }
    },
    down: (key: string) => type(key, 1),
    repeat: (key: string) => type(key, 2),
    up: (key: string) => type(key, 3),
    raw: (text: string) => act(() => void setup.renderer.stdin.emit('data', Buffer.from(text))),
    me: () => live.room!.state.players[ME],
    async frame() {
      await act(() => setup.renderOnce())
      return setup.captureCharFrame()
    },
  }
}

test('Space held down keeps firing at the speed of the gun, and stops when it lifts', async () => {
  const { run, down, up, repeat, me } = await play()
  down('space')
  await run(6)
  repeat('space')
  await run(19)
  expect(me().shots).toBeGreaterThanOrEqual(4)
  expect(heard.filter((s) => s === 'shoot').length).toBeGreaterThanOrEqual(4)
  up('space')
  await run(3)
  const { shots } = me()
  await run(12)
  expect(me().shots).toBe(shots!)
})

test('an arrow held through a lost ship moves the next one at once', async () => {
  const { run, down, me } = await play({}, (state) => {
    Object.assign(state.players[ME], { alive: false, lives: 2, respawnAtTick: state.tick + 10 })
    return state
  })
  await run(3)
  down('left')
  await run(6)
  expect(me().alive).toBe(false)
  const { x } = me()
  await run(6)
  expect(me().alive).toBe(true)
  expect(me().x).toBeLessThan(x - 2)
})

test('the newest arrow wins and letting go returns to the other', async () => {
  const { run, down, up, me } = await play()
  down('left')
  await run(5)
  down('right')
  await run(1)
  let { x } = me()
  await run(4)
  expect(me().x).toBeGreaterThan(x)
  up('right')
  await run(1)
  x = me().x
  await run(4)
  expect(me().x).toBeLessThan(x)
})

test('P, help and another window all stop a solo match, and only the player starts it again', async () => {
  const { run, down, up, raw, frame, wait } = await play()
  const stopped = async () => {
    await wait(20)
    const { tick } = live.room!.state
    await run(3)
    return live.room!.state.tick === tick
  }
  // The trigger is down, and its next shot leaves before the server can answer.
  down('space')
  down('p')
  expect(await stopped()).toBe(true)
  up('space')
  expect(await frame()).toContain('PAUSED')
  down('p')
  expect(await stopped()).toBe(false)
  expect(await frame()).not.toContain('PAUSED')

  down('?')
  expect(await stopped()).toBe(true)
  const help = await frame()
  expect(help).toContain('Hold to keep firing')
  expect(help).not.toContain('PAUSED')
  down('?')
  expect(await stopped()).toBe(true)
  expect(await frame()).toContain('PAUSED')
  down('p')
  expect(await stopped()).toBe(false)

  down('left')
  await run(2)
  raw('\x1b[O')
  expect(await stopped()).toBe(true)
  raw('\x1b[I')
  await wait(20)
  expect(await stopped()).toBe(true)
  down('p')
  await run(2)
  const { x } = live.room!.state.players[ME]
  await run(4)
  expect(live.room!.state.players[ME].x).toBe(x)
})

test('a team match never stops', async () => {
  const { run, down } = await play({ crew: 2 })
  down('p')
  const { tick } = live.room!.state
  await run(3)
  expect(live.room!.state.tick).toBe(tick + 3)
})

test('the last shot keeps the quick-kill note and gives the impact six ticks before the salute', async () => {
  const { run, frame, me } = await play({}, (state) => {
    const [left, right] = state.entities.filter((e) => e.kind === 'alien')
    state.alienShootingDisabled = true
    state.entities = [
      { ...left, x: 30, y: 10 },
      { ...right, x: 80, y: 10 },
      { kind: 'bullet', id: 'first', x: 33, y: 11, dy: -1, ownerId: ME },
      { kind: 'bullet', id: 'last', x: 83, y: 15, dy: -1, ownerId: ME },
    ]
    return state
  })
  for (let i = 0; i < 7 && !live.room!.state.finalHit; i++) await run(1)
  expect(me().kills).toBe(2)
  expect(await frame()).toContain('-=*#*=-')
  expect(heard.filter((s) => s !== 'alien_step')).toEqual(['alien_killed', 'final_hit', 'kill_streak_2'])
  await run(5)
  expect(await frame()).not.toContain('WAVE CLEARED')
  expect(heard).not.toContain('wave_complete')
  await run(1)
  const clear = await frame()
  expect(clear).toContain('WAVE CLEARED')
  expect(clear).toContain('WAVE:1')
  expect(heard.filter((s) => s === 'wave_complete')).toHaveLength(1)
})

test('the results say what hit you and keep the best score', async () => {
  const { run, frame } = await play({}, (state) => ({
    ...state,
    status: 'game_over',
    result: 'defeat',
    ending: 'lives',
    score: 4200,
    wave: 5,
    players: {
      [ME]: { ...state.players[ME], lives: 0, alive: false, lastHit: 'hunter', losses: { hunter: 1, shot: 2 } },
    },
  }))
  await run(1)
  const text = await frame()
  expect(text).toContain('Last ship lost to a Hunter.')
  expect(text).toContain('Ships lost: 2 to alien shots, 1 to a Hunter')
  expect(text).toContain('Saved as your score to beat')
  expect(bests).toEqual({ solo: { score: 4200, wave: 5 } })
})
