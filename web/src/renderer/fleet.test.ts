import { afterEach, expect, it, vi } from 'vitest'
import { PIXEL_ART } from '../../../client-core/src/sprites/bitmaps'
import { compactSync, decodeCompactSync, packSync } from '../../../shared/sync'
import { createAlienFormation, type AlienEntity, type GameState } from '../../../shared/types'
import { createWave } from '../../../worker/src/game/chapter'
import { getScaledConfig } from '../../../worker/src/game/scaling'
import { coopState } from '../testing/coopFixture'
import { buildDrawCommands, resetEffects, setReduceMotion } from './canvasRenderer'
import { setCurrentScheme } from './colorSchemes'
import { alienTile, preloadFleet, saucerTile } from './fleet'
import { _clearAtlasCacheForTests, getBitmapImage, getFleetMask } from './spriteAtlas'

afterEach(() => {
  setCurrentScheme('default')
  setReduceMotion(false)
  resetEffects()
  _clearAtlasCacheForTests()
  vi.unstubAllGlobals()
})

function hulls(state: GameState) {
  return buildDrawCommands(state, 'player-1')
    .filter((c) => c.type === 'sprite')
    .filter((s) => s.gradientColors)
}

it('increases the pre-rendered share of real formations, persists across chapters and resets for a rematch', () => {
  for (const count of [1, 2, 3, 4] as const) {
    let fraction = 0
    for (let wave = 1; wave <= 16; wave++) {
      const state = coopState(count === 1 ? 2 : count, { wave, tick: wave * 100 })
      if (count === 1) {
        state.mode = 'solo'
        state.players = { 'player-1': state.players['player-1'] }
      }
      state.entities = createWave(state, getScaledConfig(count, wave, state.difficulty))
      const before = JSON.stringify(state)
      const ships = hulls(state)
      expect(ships).toHaveLength(state.entities.length + count)
      const tiles = ships.map((s) => s.fleetTile)
      const share = tiles.filter((t) => t !== undefined).length / ships.length
      if (wave <= 3) expect(share).toBe(0)
      else if (wave <= 8) expect(share).toBeGreaterThan(fraction)
      if (wave >= 8) expect(share).toBe(1)
      fraction = share
      expect(JSON.stringify(state)).toBe(before)
      const joined = decodeCompactSync(JSON.parse(JSON.stringify(packSync(compactSync(state)))), state)
      expect(hulls(joined).map((s) => s.fleetTile)).toEqual(tiles)
    }
    expect(
      hulls(coopState(2, { wave: 1, entities: createAlienFormation(7, 5) })).every((s) => s.fleetTile == null),
    ).toBe(true)
  }
})

it('keeps role and formation slot through dives, both poses and missing sections of the flagship', () => {
  const alien = createAlienFormation(1, 1)[0]
  expect(alienTile(4, alien, 'a')).toBeUndefined()
  // @ts-expect-error A newer server can send roles unknown to this client.
  expect(alienTile(8, { ...alien, role: 'future-role' }, 'b')).toBeUndefined()
  expect(alienTile(4, { ...alien, role: 'diver' }, 'b')).toBe(32)
  expect(alienTile(5, { ...alien, role: 'shard' }, 'a')).toBe(13)
  expect(alienTile(8, { ...alien, role: 'core', col: 0 }, 'a')).toBeUndefined()
  expect(alienTile(8, { ...alien, role: 'wing', col: 2 }, 'a')).toBeUndefined()
  expect(alienTile(8, { ...alien, role: 'wing', col: 1.5 }, 'a')).toBeUndefined()
  expect(saucerTile(4, 1)).toBeUndefined()
  expect(saucerTile(5, 1)).toBe(31)
  const weaver = { ...alien, role: 'weaver' as const }
  expect(alienTile(6, { ...weaver, y: 28 }, 'a')).toBeUndefined()
  expect(alienTile(6, { ...weaver, row: 1, y: 6 }, 'a')).toBe(11)
  for (const col of [0, 2, 3, 4]) {
    const part: AlienEntity = { ...alien, role: col === 2 ? 'core' : 'wing', col }
    expect(alienTile(8, part, 'a')).toBe(16 + col)
    expect(alienTile(8, part, 'b')).toBe(40 + col)
  }
})

it('upgrades all pilot slots on reveal, keeping shields, hit flashes and palette overrides', () => {
  const state = coopState(4, { wave: 7, tick: 120, status: 'wipe_exit', wipeTicksRemaining: 5 })
  expect(hulls(state).every((s) => s.fleetTile === undefined)).toBe(true)
  state.status = 'wipe_reveal'
  expect(
    hulls(state)
      .map((s) => s.fleetTile)
      .sort(),
  ).toEqual([0, 1, 2, 3])
  state.status = 'playing'
  state.wave = 8
  state.players['player-1'].invulnerableUntilTick = 150
  state.entities = [{ ...createAlienFormation(1, 1)[0], role: 'core', col: 2, hitTick: 120 }]
  const visible = hulls(state)
  expect(visible[0].fleetFlash).toBe(0.85)
  expect(visible.find((s) => s.fleetTile === 0)?.fleetFlash).toBe(0.45)
  setReduceMotion(true)
  expect(hulls(state)[0].fleetFlash).toBeUndefined()
  expect(hulls(state).find((s) => s.fleetTile === 0)?.fleetFlash).toBe(0.25)
  Object.assign(state.players['player-2'], { alive: false, rescueY: 23 })
  expect(hulls(state).find((s) => s.kind === 'player-returning')?.fleetTile).toBe(1)
  setCurrentScheme('phosphor')
  expect(hulls(state).every((s) => s.fleetTile === undefined)).toBe(true)
})

it('keeps the bitmap on a failed decode and caches the correct tile and tint after a retry', async () => {
  const decode = vi
    .fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockRejectedValueOnce(new Error('slow failure'))
    .mockResolvedValue(undefined)
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 448
      naturalHeight = 192
      decode = decode
    },
  )
  const drawImage = vi.fn()
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext = () => ({ drawImage, fillRect: vi.fn() })
    },
  )
  const image = (tile?: number, flash?: number) => getBitmapImage(PIXEL_ART.player, '#44ffff', '#116666', tile, flash)
  await preloadFleet()
  const classic = image()
  expect(classic).toBeTruthy()
  expect(image(0)).toBe(classic)
  await Promise.all([preloadFleet(), preloadFleet()])
  expect(decode).toHaveBeenCalledTimes(3)
  const first = image(0)
  expect(first).not.toBe(classic)
  expect(image(0)).toBe(first)
  expect(image(0, 0.45)).not.toBe(first)
  expect(image(3)).not.toBe(first)
  expect(drawImage).toHaveBeenCalledTimes(3)
  expect(drawImage.mock.lastCall?.slice(1)).toEqual([168, 0, 56, 32, 0, 0, 56, 32])
  drawImage.mockImplementationOnce(() => {
    throw new Error('Unavailable image')
  })
  expect(image(2)).toBe(classic)
  const mask = getFleetMask(0, '#ff2222')
  expect(mask).toBeTruthy()
  expect(mask).not.toBe(first)
  expect(getFleetMask(0, '#ff2222')).toBe(mask)
  expect(image()).toBe(classic)
})
