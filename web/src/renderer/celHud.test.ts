import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { waveBrief, waveTitle } from '../../../shared/chapter'
import { createDefaultGameState } from '../../../shared/state-defaults'
import { createTeamStats } from '../../../shared/team'
import { coopPlayer, coopState } from '../testing/coopFixture'
import { drawCelAnnouncement, drawCelHud, drawCelLogo } from './celHud'
import { drawCelTitle } from './celHudAnnouncement'

beforeEach(() => {
  vi.stubGlobal('Path2D', class {})
})

afterEach(() => vi.unstubAllGlobals())

function recorder() {
  const labels: string[] = []
  const paints: string[] = []
  const ctx = {
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    rotate: vi.fn(),
    transform: vi.fn(),
    clip: vi.fn(),
    createLinearGradient: () => ({ addColorStop() {} }),
    globalAlpha: 1,
    fillStyle: '',
    fillRect: vi.fn(),
    fill: () => paints.push(ctx.fillStyle),
    stroke: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    lineTo: vi.fn(),
    strokeText: vi.fn(),
    fillText: (text: string) => labels.push(text),
  }
  const canvas = ctx as unknown as CanvasRenderingContext2D
  function balanced() {
    expect(ctx.restore).toHaveBeenCalledTimes(ctx.save.mock.calls.length)
  }
  return { canvas, ctx, labels, paints, balanced }
}

it('uses the solo pilot’s lives during respawn and keeps the complete score', () => {
  const state = createDefaultGameState('SOLO')
  const pilot = coopPlayer(1, { lives: 1, alive: false, respawnAtTick: 45 })
  state.players[pilot.id] = pilot
  state.score = 1234567
  const { canvas, labels, paints, balanced } = recorder()
  drawCelHud(canvas, state, pilot.id, false, true, true)
  expect(labels).toContain('1234567')
  expect(labels).not.toContain('TEAM')
  expect(labels).not.toContain('KO')
  expect(paints.filter((fill) => fill === '#ff434c')).toHaveLength(1)
  balanced()
})

it.each([2, 3, 4] as const)('shows %i players in slot order with personal kills and shared points', (count) => {
  const state = coopState(count, { maxLives: 5, score: 16890 })
  state.players = Object.fromEntries(Object.entries(state.players).reverse())
  state.players['player-1'].kills = 48
  state.players['player-2'].lives = 0
  for (const compact of [true, false]) {
    const { canvas, ctx, labels, paints, balanced } = recorder()
    drawCelHud(canvas, state, 'player-2', compact, true, false)
    expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 960, compact ? 28 : 48)
    expect(labels.filter((text) => /^P\d$/.test(text))).toEqual(['P1', 'P2', 'P3', 'P4'].slice(0, count))
    expect(labels).toEqual(expect.arrayContaining(['048', 'TEAM', '016890', 'KO']))
    const spectator = recorder()
    drawCelHud(spectator.canvas, state, null, compact, true, false)
    // Only the local player's badge gains a white rim, even after knockout.
    expect(paints).toHaveLength(spectator.paints.length + 1)
    balanced()
  }
})

it('keeps team and personal stats distinct when one co-op player remains', () => {
  const pilot = coopPlayer(2, { kills: 6 })
  // The last departure resets mode without discarding the team's history.
  const state = coopState(2, { mode: 'solo', teamStats: createTeamStats(), score: 270, players: { [pilot.id]: pilot } })
  const { canvas, labels } = recorder()
  drawCelHud(canvas, state, null, true, true, false)
  expect(labels).toEqual(expect.arrayContaining(['P2', '006', 'TEAM', '000270']))
  expect(labels).not.toContain('P1')
})

it('announces the chapter encounter and briefing while retaining the absolute wave', () => {
  const { canvas, labels, balanced } = recorder()
  drawCelAnnouncement(canvas, 13, 360, true)
  expect(labels).toEqual(expect.arrayContaining(['WAVE 13', waveTitle(13), waveBrief(13)]))
  balanced()
})

it('allows the launch logo and standalone clear title to share a transformed canvas', () => {
  const { canvas, ctx, labels, balanced } = recorder()
  drawCelLogo(canvas, 550, 80, 812)
  expect(ctx.translate).toHaveBeenCalledWith(550, 80)
  expect(ctx.scale).toHaveBeenCalledWith(2, 2)
  balanced()
  drawCelTitle(canvas, 'CHAPTER 2 CLEAR!', 42)
  expect(new Set(labels)).toEqual(new Set(['CHAPTER 2 CLEAR!']))
  balanced()
})
