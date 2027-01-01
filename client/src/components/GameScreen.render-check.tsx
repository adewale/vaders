// Native renderer check, like App.render-check.tsx. Run separately with
// bun test ./client/src/components/GameScreen.render-check.tsx (also with VADERS_ASCII=1).
import { afterAll, expect, spyOn, test } from 'bun:test'
import * as dissolve from '../hooks/useDissolveEffects'
import { createTestRenderer } from '@opentui/core/testing'
import { createRoot } from '@opentui/react'
import { act } from 'react'
import { formationPose } from '../../../client-core/src/animation/formation'
import { GAME_STATE_DEFAULTS } from '../../../shared/state-defaults'
import { chapterBanner } from '../../../shared/chapter'
import { createTeamStats } from '../../../shared/team'
import {
  createAlienFormation,
  LAYOUT,
  PLAYER_COLORS,
  STANDARD_HEIGHT,
  STANDARD_WIDTH,
  type GameState,
  type Player,
} from '../../../shared/types'
import { TerminalSizeProvider } from '../hooks/useTerminalSize'
import { getSprites } from '../sprites'
import { supportsBraille } from '../terminal'
import { alienFrame } from './AlienSprite'

// Reproducible debris across the shots, player and marker. No timer or random scatter.
const debris = spyOn(dissolve, 'useDissolveEffects').mockReturnValue({
  cells: [
    [20, 25],
    [21, 25],
    [22, 25],
    [3, 31],
    [3, 33],
    [0, 34],
  ].map(([x, y]) => ({
    x,
    y,
    char: '#',
    color: '#ffffff',
  })),
})
// App.render-check exercises the real dissolve system in the same process.
afterAll(() => {
  debris.mockRestore()
})
const { GameScreen } = await import('./GameScreen')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function game(x: number): GameState {
  const players: Record<string, Player> = {}
  for (const slot of [4, 3, 2, 1] as const) {
    const id = `p${slot}`
    players[id] = {
      id,
      x,
      slot,
      name: 'LongPlayer12',
      color: PLAYER_COLORS[slot],
      alive: true,
      lives: 5,
      respawnAtTick: null,
      invulnerableUntilTick: null,
      kills: 123,
      lastShotTick: 0,
      inputState: { left: false, right: false },
    }
  }
  return {
    ...GAME_STATE_DEFAULTS,
    roomCode: 'ABC123',
    players,
    mode: 'coop',
    status: 'playing',
    maxLives: 5,
    score: 123,
    tick: 10,
    entities: [
      { kind: 'barrier', id: 'wall', x: 20, segments: [{ offsetX: 0, offsetY: 0, health: 4 }] },
      { kind: 'bullet', id: 'enemy', x: 20, y: 25, dy: 1, ownerId: null },
      { kind: 'bullet', id: 'crossing', x: 20, y: 25, dy: -1, ownerId: 'p1' },
      { kind: 'bullet', id: 'friendly', x: 21, y: 25, dy: -1, ownerId: 'p2' },
      { kind: 'bullet', id: 'past', x, y: 33, dy: 1, ownerId: null },
    ],
  }
}

type Screen = Awaited<ReturnType<typeof createTestRenderer>>

async function withScreen(run: (render: (state: GameState) => Promise<string[]>, screen: Screen) => Promise<void>) {
  const screen = await createTestRenderer({ width: STANDARD_WIDTH, height: STANDARD_HEIGHT })
  const root = createRoot(screen.renderer)
  try {
    await run(async (state) => {
      act(() => {
        root.render(
          <TerminalSizeProvider>
            <GameScreen state={state} currentPlayerId="p2" isMuted isMusicMuted />
          </TerminalSizeProvider>,
        )
      })
      await act(() => screen.renderOnce())
      return screen.captureCharFrame().split('\n')
    }, screen)
  } finally {
    act(() => root.unmount())
    screen.renderer.destroy()
  }
}

test('joining on the last reveal tick shows every alien in position before the first shot', async () => {
  await withScreen(async (render) => {
    const entities = createAlienFormation(11, 5)
    const state = { ...game(60), wave: 4, entities }
    await render({ ...state, status: 'wipe_reveal', wipeTicksRemaining: 1 })
    const frame = await render({ ...state, tick: state.tick + 1 })
    const pose = formationPose(entities)
    for (const alien of entities) {
      for (const [row, line] of alienFrame(alien, pose, supportsBraille()).entries()) {
        // Stars can show through blank cells of an ASCII sprite.
        const actual = frame[alien.y + row + 1].slice(alien.x, alien.x + line.length)
        expect([...line].every((char, i) => char === ' ' || actual[i] === char)).toBe(true)
      }
    }
  })
})

test('at the minimum size, danger wins over effects and friendly fire, four IDs fit and neither HUD row is clipped', async () => {
  for (const x of [LAYOUT.PLAYER_MIN_X, 60, LAYOUT.PLAYER_MAX_X]) {
    await withScreen(async (render, screen) => {
      const lines = await render(game(x))
      expect(lines[0]).toMatch(/VADERS.*4P CO-OP.*YOU \^P2.*SFX OFF.*MUSIC OFF.*SCORE:000123.*WAVE:1.*LIVES/)
      expect(lines[26].slice(20, 23)).toBe(supportsBraille() ? '▼║#' : 'V|#')
      // OpenTUI resolves INVERSE into the actual cell colours. Only the danger cell should light up.
      const { bg, fg } = screen.renderer.currentRenderBuffer.buffers
      const red = 4 * (26 * STANDARD_WIDTH + 20)
      expect(bg[red] - fg[red]).toBeGreaterThan(0.8)
      expect(fg[red + 4] - bg[red + 4]).toBeGreaterThan(0.8)
      expect(lines[33].slice(x - 3, x + 4)).toBe(getSprites().player.a[1])
      expect(lines[34].indexOf('^P2')).toBe(x)
      expect(lines[34].match(/P[1-4]/g)?.sort()).toEqual(['P1', 'P2', 'P3', 'P4'])
      expect(lines[35]).toMatch(/Arrows Move SPACE Shoot.*Q Quit.*P1.* \^P2.* P3.* P4/)
      expect(lines[35].match(/:123 [*♥]5/g)).toHaveLength(4)
      if (process.env.VADERS_ASCII === '1') expect(lines.join('')).not.toMatch(/[^ -~]/)
    })
  }
})

test('respawn, shield and expiry keep a steady marker through a live re-render', async () => {
  await withScreen(async (render) => {
    const state = game(3)
    const me = state.players.p2
    const dead = { ...me, alive: false, respawnAtTick: 40 }
    const shield = { ...me, invulnerableUntilTick: 55 }
    const frame = (tick: number, p2: Player) => render({ ...state, players: { p2 }, tick })
    const waiting = await frame(10, dead)
    expect(waiting[0]).toContain('RESPAWN 1.0s')
    expect(waiting[33]).toContain('- + -')
    expect(waiting[34].indexOf('^P2')).toBe(3)
    for (const tick of [40, 45, 50, 54]) {
      const lines = await frame(tick, shield)
      expect(lines[0]).toContain('SHIELD')
      expect(lines[32].slice(0, 7)).toBe(`[${getSprites().player.a[0].slice(1, -1)}]`)
      expect(lines[34].indexOf('^P2')).toBe(3)
    }
    const active = await frame(55, shield)
    expect(active[0]).not.toContain('SHIELD')
    expect(active[32].slice(0, 7)).toBe(getSprites().player.a[0])
    expect(active[34].indexOf('^P2')).toBe(3)
    const out = await frame(56, { ...me, alive: false, lives: 0 })
    expect(out[0]).toContain('OUT')
    expect(out[34]).not.toContain('P2')
  })
})

test('a raid warns at the attacker and keeps the callout and reserved seats on the border', async () => {
  await withScreen(async (render) => {
    const state = game(60)
    state.players.p4.rejoinUntil = Date.now() + 30_000
    const notice = { kind: 'intercept', text: 'P2 SAVED P1  +50', until: 11 } as const
    state.chapter = { started: 1, notice }
    const [hunter, wing, core] = createAlienFormation(3, 1)
    hunter.role = 'hunter'
    hunter.x = 30
    hunter.flight = {
      phase: 'warning',
      target: 2,
      start: 5,
      aim: 57,
      bend: 9,
      fromX: hunter.x,
      fromY: hunter.y,
      homeX: hunter.x,
      homeY: hunter.y,
    }
    state.entities = [hunter, { ...wing, role: 'wing', hp: 3 }, { ...core, role: 'core', hp: 6 }]
    const lines = await render(state)
    expect(lines[0]).toMatch(/YOU \^P2.*SCORE:000123.*WAVE:1.*LIVES/)
    expect(lines[1]).toContain(notice.text)
    expect(lines[1]).toContain('Seats reserved: P4')
    expect(lines.slice(2).join('')).not.toContain(notice.text)
    const y = hunter.y + 1
    const art = lines.slice(y, y + 2).map((line) => line.slice(hunter.x, hunter.x + 7))
    expect(art).toEqual([...alienFrame(hunter, 'a', supportsBraille())])
    expect(lines[y + 2]).toMatch(/! P2 !.*\[3\].*\[6\]/)
    expect(lines[35]).toMatch(/Arrows Move SPACE Shoot.*Q Quit.*P4/)
    if (!supportsBraille()) expect(lines.join('')).not.toMatch(/[^ -~]/)

    const dive = await render({
      ...state,
      tick: notice.until,
      entities: [
        { ...hunter, y: 20, flight: { ...hunter.flight, phase: 'dive' } },
        { ...core, role: 'core', hp: 1 },
      ],
    })
    expect(dive[1]).not.toContain(notice.text)
    expect(dive[1]).toContain('Seats reserved: P4')
    expect(dive[y + 2]).not.toContain('! P2 !')
    expect(dive[y + 2]).toContain('[1]')
    const attacking = { ...hunter, y: 20, flight: { ...hunter.flight, phase: 'dive' as const } }
    const locked = await render({ ...state, tick: 32, entities: [attacking] })
    expect(locked[30].slice(57, 64)).toBe('[  v  ]')
    const final = await render({ ...state, tick: 46, entities: [attacking] })
    expect(final[30].slice(57, 64)).toBe('[==v==]')
  })
})

test('a seven-cell beam leaves shots visible, then gives way to the captive and falling rescue', async () => {
  await withScreen(async (render) => {
    const state = game(60)
    const captor = { ...createAlienFormation(1, 1)[0], role: 'captor', x: 40, y: 21 } as const
    const beam = { ...captor, beamUntil: 11 }
    const lines = await render({
      ...state,
      entities: [beam, { kind: 'bullet', id: 'shot', x: 43, y: 27, dy: 1, ownerId: null }],
    })
    const rail = supportsBraille() ? '│' : ':'
    for (let y = captor.y + 3; y <= LAYOUT.PLAYER_Y + 1; y++) {
      expect(lines[y][40]).toBe(rail)
      expect(lines[y][46]).toBe(rail)
    }
    expect(lines[28][43]).toBe(getSprites().bullet.alien)
    expect(lines[30].slice(41, 46)).toBe('#----')
    expect(lines[33][40]).not.toBe(rail)
    const expired = await render({ ...state, tick: 11, entities: [beam] })
    expect(expired[24][40]).not.toBe(rail)

    const player = state.players.p2
    const held = await render({
      ...state,
      tick: 12,
      players: { ...state.players, p2: { ...player, captured: true, alive: false } },
      entities: [{ ...captor, captive: 2 }],
    })
    expect(held[0]).toContain('YOU ^P2  CAPTURED')
    expect(held[1]).toContain('FREE P2')
    expect(held[24].slice(40, 47)).toContain('\\P2/')
    expect(held[34]).not.toContain('P2')
    const returning = await render({
      ...state,
      tick: 13,
      players: { ...state.players, p2: { ...player, alive: false, x: 43, rescueY: 24, respawnAtTick: 20 } },
      entities: [],
    })
    expect(returning[0]).toContain('RETURNING')
    expect(returning[1]).not.toContain('FREE P2')
    expect(returning[26].slice(40, 47)).toBe(getSprites().player.a[1])
    expect(returning[33]).not.toContain('- + -')
    expect(returning[34]).not.toContain('P2')
    expect((await render({ ...state, tick: 20 }))[34]).toContain('^P2')
  })
})

test('last stand pulses under the survivor, stays steady with reduced motion and credits the save once', async () => {
  await withScreen(async (render, screen) => {
    const state = game(60)
    state.teamStats = createTeamStats()
    for (const p of Object.values(state.players)) {
      if (p.slot !== 2) Object.assign(p, { alive: false, lives: 0 })
    }
    const shipRed = () => screen.renderer.currentRenderBuffer.buffers.bg[4 * (32 * STANDARD_WIDTH + 60)]
    const stand = await render({ ...state, tick: 0 })
    expect(stand[1]).toContain(chapterBanner(state))
    expect(stand[32].slice(57, 64)).toBe(`>${getSprites().player.a[0].slice(1, -1)}<`)
    const peak = shipRed()
    await render({ ...state, tick: 15 })
    if (process.env.VADERS_REDUCE_MOTION === '1') expect(shipRed()).toBe(peak)
    else expect(shipRed()).toBeLessThan(peak)

    const save = 'P2 SAVED THE SQUAD'
    const exit = await render({
      ...state,
      status: 'wipe_exit',
      wave: 2,
      tick: 16,
      wipeTicksRemaining: 28,
      teamStats: { ...state.teamStats, lastAward: { wave: 1, kind: 'save' } },
      chapter: { started: 0, notice: { kind: 'save', text: save, until: 76 } },
    })
    expect(exit[1]).not.toContain(save)
    expect(exit[18]).toContain('WAVE CLEARED!')
    expect(exit[19]).toContain(save)
    expect(exit.join('')).not.toContain('LAST PLAYER SAVE!')
  })
})

test('flagship muzzle warnings line up with their ports, then give way to the chapter clear', async () => {
  await withScreen(async (render) => {
    const state = game(60)
    const ship = createAlienFormation(5, 1)
    for (const a of ship) {
      a.role = a.col === 2 ? 'core' : 'wing'
      a.hp = a.col === 2 ? 15 : 8
      a.x = 30 + a.col * 7
      for (const row of alienFrame(a, 'a', false)) expect(row).toHaveLength(7)
    }
    state.entities = ship
    state.wave = 8
    state.alienShootingDisabled = false
    state.chapter = { started: 0, salvo: { at: 25, fan: true, outer: true } }
    const lines = await render(state)
    const row = ship[0].y + 4
    expect(lines[row - 1].match(/\[\d+\]/g)).toEqual(['[8]', '[8]', '[15]', '[8]', '[8]'])
    // Unarmed sections can have stars beneath them.
    expect([...lines[row].matchAll(/v/g)].map((m) => m.index)).toEqual([33, 44, 47, 50, 61])
    const fired = await render({ ...state, tick: 25 })
    expect(fired[row].slice(30, 65)).not.toContain('v')
    const exit = await render({ ...state, wave: 9, entities: [], status: 'wipe_exit', wipeTicksRemaining: 25 })
    expect(exit[18]).toContain('CHAPTER 1 CLEAR!')
  })
})

test('the terminal shows a wave clear only during the exit, including with reduced motion', async () => {
  await withScreen(async (render) => {
    const state = game(60)
    const lines = await render({
      ...state,
      status: 'wipe_exit',
      wave: 2,
      wipeWaveNumber: 2,
      wipeTicksRemaining: 28,
      entities: [],
    })
    expect(lines[18]).toContain('WAVE CLEARED!')
    expect(lines[19]).not.toContain('PERFECT WAVE!')
    for (const kind of ['perfect', 'save'] as const) {
      const award = await render({
        ...state,
        status: 'wipe_exit',
        wave: 2,
        wipeTicksRemaining: 28,
        entities: [],
        teamStats: { ...createTeamStats(), lastAward: { wave: 1, kind } },
      })
      expect(award[18]).toContain('WAVE CLEARED!')
      expect(award[19]).toContain(kind === 'perfect' ? 'PERFECT WAVE!' : 'LAST PLAYER SAVE!')
      expect(award[34]).toContain('^P2')
    }
    const sky = lines
      .slice(2, 17)
      .map((line) => line.slice(1, -1))
      .join('')
    if (process.env.VADERS_REDUCE_MOTION === '1') expect(sky).not.toContain('*')
    else expect(sky).toContain('*')
    const active = await render({ ...state, status: 'playing', wave: 2 })
    expect(active.join('')).not.toContain('WAVE CLEARED!')
  })
})

test('the last hit blooms on the alien before the title, without clipping the border or pilot tags', async () => {
  await withScreen(async (render) => {
    const state = {
      ...game(60),
      status: 'wipe_exit' as const,
      tick: 120,
      wave: 2,
      entities: [],
      wipeTicksRemaining: 45,
      finalHit: { id: 'last', x: 52, y: 16, tick: 120 },
    }
    const impact = await render(state)
    expect(impact[0]).toContain('WAVE:1')
    expect(impact[18].slice(52, 59)).toBe('-=*#*=-')
    expect(impact.join('')).not.toContain('WAVE CLEARED!')
    const nearWall = await render({
      ...state,
      tick: 123,
      wipeTicksRemaining: 42,
      finalHit: { ...state.finalHit, x: 2, y: 28 },
    })
    expect(nearWall[30].slice(2, 9)).toBe('-=*#*=-')
    expect(nearWall[30][0]).toBe(impact[30][0])
    expect(nearWall[34]).toContain('^P2')
    const title = await render({ ...state, tick: 126, wipeTicksRemaining: 39 })
    expect(title[18]).toContain('WAVE CLEARED!')
    const after = await render({ ...state, tick: 141, wipeTicksRemaining: 24 })
    expect(after.join('')).not.toContain('-=*#*=-')
  })
})
