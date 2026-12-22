import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'

vi.mock('../renderer/celHudAnnouncement', () => ({ drawCelTitle: vi.fn() }))
vi.mock('../renderer/celHeroes', () => ({
  preloadCelHeroes: () => Promise.resolve(),
  drawCelPortrait: vi.fn(),
  drawCelHeroes: vi.fn(),
  heroScale: () => 1,
}))
vi.mock('../renderer/celBackdrop', () => ({
  preloadCelBackdrop: () => Promise.resolve(),
  drawCelBackdrop: vi.fn(),
}))

import { drawCelBackdrop } from '../renderer/celBackdrop'
import { drawCelHeroes, drawCelPortrait } from '../renderer/celHeroes'
import { drawCelTitle } from '../renderer/celHudAnnouncement'
import { ArtStyleProvider } from './ArtStyle'
import { CelHeading } from './CelHeading'
import { MenuBackground } from './MenuBackground'
import { MenuHeroes } from './MenuHeroes'
import { PilotPortrait } from './PilotPortrait'

// Nothing moves, so only the reset itself can bring a picture back.
const ctx = { clearRect: vi.fn(), save: vi.fn(), restore: vi.fn(), translate: vi.fn(), setTransform: vi.fn() }
beforeEach(() => {
  vi.stubGlobal('Path2D', class {})
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as never)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
const settle = () => new Promise((resolve) => setTimeout(resolve, 60))

it.each([
  ['title', <CelHeading key="t" title="LOBBY" />, drawCelTitle],
  ['parked ship', <PilotPortrait key="p" slot={1} />, drawCelPortrait],
  ['menu cast', <MenuHeroes key="h" />, drawCelHeroes],
  ['sky', <MenuBackground key="b">menu</MenuBackground>, drawCelBackdrop],
])('paints the %s again after a graphics reset, and stops listening once gone', async (_, element, draw) => {
  const { container, unmount } = render(<ArtStyleProvider>{element}</ArtStyleProvider>)
  await settle()
  const canvas = container.querySelector('canvas') as HTMLCanvasElement
  expect(draw).toHaveBeenCalled()

  vi.mocked(draw).mockClear()
  ctx.setTransform.mockClear()
  canvas.dispatchEvent(new Event('contextrestored'))
  await settle()
  expect(draw).toHaveBeenCalled()
  // A reset forgets the scale too.
  if (draw === drawCelBackdrop) expect(ctx.setTransform).toHaveBeenCalled()

  unmount()
  vi.mocked(draw).mockClear()
  canvas.dispatchEvent(new Event('contextrestored'))
  await settle()
  expect(draw).not.toHaveBeenCalled()
})
