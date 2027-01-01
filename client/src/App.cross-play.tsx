// Bun side of web/e2e/cross-play.spec.ts. Run the real app and connection.
// Playwright sends a key (or an empty line) and reads back the terminal cells.
import { createInterface } from 'node:readline'
import { createTestRenderer } from '@opentui/core/testing'
import { createRoot } from '@opentui/react'
import { App } from './App'
import { TerminalSizeProvider } from './hooks/useTerminalSize'

const roomCode = process.argv[2]
if (!roomCode || !process.env.VADERS_SERVER) throw new Error('Use the local cross-play test')

const terminal = await createTestRenderer({ width: 120, height: 36, targetFps: 30, maxFps: 60 })
const root = createRoot(terminal.renderer)
try {
  root.render(
    <TerminalSizeProvider>
      <App roomCode={roomCode} playerName="Terminal" matchmake={false} solo={false} />
    </TerminalSizeProvider>,
  )
  terminal.renderer.start()
  for await (const key of createInterface({ input: process.stdin })) {
    if (key) terminal.mockInput.pressKey(key)
    process.stdout.write(`${JSON.stringify(terminal.captureCharFrame())}\n`)
  }
} finally {
  root.unmount()
  terminal.renderer.destroy()
}
