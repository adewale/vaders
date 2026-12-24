// Writes what the terminal game shows on each screen of the workshop page, for
// the page to draw. Run it after changing a terminal screen:
//   cd web && bun run capture:terminal
// The real <App> runs in OpenTUI's headless renderer against the workshop's own
// room, so both games are shown at exactly the same moment.
import { createTestRenderer } from '@opentui/core/testing'
import { createRoot } from '@opentui/react'
import { act } from 'react'
import { type GameScreen, SCREENS } from '../../web/src/workshop/game/screens'
import { localSocket } from '../../web/src/workshop/game/socket'
import { STANDARD_HEIGHT, STANDARD_WIDTH } from '../../shared/types'

// The best terminal there is, wherever this runs.
Object.assign(process.env, { TERM: 'xterm-256color', COLORTERM: 'truecolor', LANG: 'en_US.UTF-8', VADERS_DEBUG: '0' })
for (const name of [
  'TMUX',
  'STY',
  'LC_ALL',
  'LC_CTYPE',
  'VADERS_ASCII',
  'VADERS_REDUCE_MOTION',
  'NO_COLOR',
  'VADERS_SERVER',
]) {
  delete process.env[name]
}
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
// The dissolve effects scatter at random. Nothing here should differ from run to run.
let dice = 1
Math.random = () => {
  dice = (dice * 16807) % 2147483647
  return dice / 2147483647
}

const { AudioManager, MusicManager } = await import('./audio')
AudioManager.prototype.play = () => {}
const { bestStore } = await import('./config/userConfig')
Object.assign(bestStore, { load: () => ({}), save: () => {} })
for (const name of Object.getOwnPropertyNames(MusicManager.prototype)) {
  if (/^(start|play)/.test(name)) (MusicManager.prototype as never as Record<string, () => void>)[name] = () => {}
}
const { App } = await import('./App')
const { TerminalSizeProvider } = await import('./hooks/useTerminalSize')

const palette: string[] = []
const hex = (channel: number) =>
  Math.round(Math.min(1, Math.max(0, channel)) * 255)
    .toString(16)
    .padStart(2, '0')
function ink(buffer: Float32Array, cell: number) {
  const [r, g, b, a] = buffer.subarray(cell * 4, cell * 4 + 4)
  const color = a < 0.02 ? '' : `#${hex(r)}${hex(g)}${hex(b)}`
  if (!palette.includes(color)) palette.push(color)
  return palette.indexOf(color)
}

// Half a minute of retries, without the wait.
const later = globalThis.setTimeout
let hurry = false
globalThis.setTimeout = ((fn: () => void, ms = 0) => later(fn, hurry && ms >= 1000 ? 5 : ms)) as never
const wait = (ms: number) => act(() => new Promise<void>((done) => setTimeout(done, ms)))

async function capture(screen: GameScreen) {
  hurry = screen.trouble === 'gone'
  globalThis.WebSocket = localSocket(
    { look: 'cel', device: 'desktop', calm: false, screen: screen.id },
    screen,
  ) as never
  globalThis.fetch = (async () =>
    screen.trouble === 'busy'
      ? new Response(null, { status: 503 })
      : Response.json({ roomCode: 'VADERS' })) as unknown as typeof fetch
  const [width, height] = screen.id === 'too-narrow' ? [100, 30] : [STANDARD_WIDTH, STANDARD_HEIGHT]
  const setup = await createTestRenderer({ width, height, targetFps: 1, maxFps: 1 })
  setup.renderer.pause()
  const root = createRoot(setup.renderer)
  act(() =>
    root.render(
      <TerminalSizeProvider>
        <App roomCode={screen.path ? undefined : 'VADERS'} playerName="Pilot" matchmake={false} solo={false} />
      </TerminalSizeProvider>,
    ),
  )
  await wait(150)
  for (const key of screen.press ?? []) {
    act(() => setup.mockInput.pressKey(key))
    await wait(60)
  }
  if (screen.trouble === 'gone') await wait(400)
  await act(() => setup.renderOnce())
  // The cells hold some characters by number only, so take the letters from the text.
  const letters = setup
    .captureCharFrame()
    .split('\n')
    .map((line) => [...line])
  const { fg, bg, attributes } = setup.renderer.currentRenderBuffer.buffers
  const rows: string[] = []
  const runs: number[] = []
  let last = ''
  for (let y = 0; y < height; y++) {
    let row = ''
    for (let x = 0; x < width; x++) {
      const cell = y * width + x
      const letter = letters[y]?.[x] ?? ' '
      row += letter
      const [paper, attribute] = [ink(bg, cell), attributes[cell] & 0xff]
      // A blank has no ink, so it can join the run before it.
      const front = letter === ' ' && runs.length ? runs[runs.length - 3] : ink(fg, cell)
      const key = `${front} ${paper} ${letter === ' ' && runs.length ? runs[runs.length - 1] : attribute}`
      if (key === last) runs[runs.length - 4]++
      else runs.push(1, ...key.split(' ').map(Number))
      last = key
    }
    if (letters[y].length !== width) throw new Error(`${screen.id}, line ${y + 1}: a character is not one cell wide`)
    rows.push(row)
  }
  act(() => root.unmount())
  setup.renderer.destroy()
  return { rows, runs }
}

const wanted = process.argv.slice(2)
const screens: Record<string, { rows: string[]; runs: number[] }> = {}
for (const screen of SCREENS.flatMap((group) => group.list)) {
  if (screen.browserOnly || (wanted.length && !wanted.includes(screen.id))) continue
  const shot = await capture(screen)
  const text = shot.rows.join('\n')
  if (wanted.length) console.log(`── ${screen.id}\n${text}`)
  if (!text.toLowerCase().includes((screen.terminalShows ?? screen.shows).toLowerCase())) {
    console.error(
      `${screen.id}: no “${screen.terminalShows ?? screen.shows}” in\n${text.replace(/\n\s*(?=\n)/g, '').replace(/ {3,}/g, '  ')}`,
    )
    process.exitCode = 1
  }
  screens[screen.id] = shot
}
if (!wanted.length && !process.exitCode) {
  const file = new URL('../../web/src/workshop/terminal.json', import.meta.url)
  await Bun.write(file, `${JSON.stringify({ palette, screens })}\n`)
  console.log(`Wrote ${Object.keys(screens).length} screens to web/src/workshop/terminal.json`)
}
process.exit()
