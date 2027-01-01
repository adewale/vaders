import { expect, test } from 'bun:test'
import { createDefaultGameState } from '../../../shared/state-defaults'
import { createTeamStats } from '../../../shared/team'
import { createAlienFormation, type Flight, type GameState, type Player } from '../../../shared/types'
import { detectAudioTriggers } from './triggers'

const pilot: Player = {
  id: 'pilot',
  name: 'P1',
  slot: 1,
  color: 'cyan',
  x: 30,
  alive: true,
  lives: 2,
  kills: 0,
  lastShotTick: 0,
  respawnAtTick: null,
  invulnerableUntilTick: null,
  inputState: { left: false, right: false },
}
const partner: Player = { ...pilot, id: 'partner', slot: 2, color: 'orange', x: 90 }
const state: GameState = {
  ...createDefaultGameState('ABCDEF'),
  mode: 'coop',
  teamStats: createTeamStats(),
  status: 'playing',
  wave: 7,
  tick: 100,
  players: { pilot, partner },
}
const flight: Flight = {
  phase: 'warning',
  start: 101,
  homeX: 22,
  homeY: 5,
  fromX: 22,
  fromY: 5,
  target: 1,
  aim: 27,
  bend: 9,
}
const [leader, escort] = createAlienFormation(2, 1)

test('warn once per raid, even with escorts or overlapping attackers', () => {
  const warning: GameState = {
    ...state,
    tick: 101,
    entities: [
      { ...leader, flight },
      { ...escort, flight },
    ],
  }
  expect(detectAudioTriggers(null, warning, null).sounds).toEqual([])
  expect(detectAudioTriggers(state, warning, null).sounds).toEqual(['dive_warning'])
  const moved = { ...warning, tick: 102, entities: [{ ...leader, x: 31, flight }] }
  expect(detectAudioTriggers(warning, moved, null).sounds).toEqual([])
  expect(detectAudioTriggers(moved, { ...warning, tick: 103 }, null).sounds).toEqual(['dive_warning'])
  const diving: GameState = { ...state, tick: 123, entities: [{ ...leader, flight: { ...flight, phase: 'dive' } }] }
  expect(detectAudioTriggers(warning, diving, null).sounds).toEqual([])
})

test('beam lock has its own cue, silent while sustained or expired', () => {
  const beam = { ...state, tick: 101, entities: [{ ...leader, beamUntil: 137 }] }
  expect(detectAudioTriggers(state, beam, null).sounds).toEqual(['beam_warning'])
  expect(detectAudioTriggers(beam, { ...beam, tick: 105 }, null).sounds).toEqual([])
  expect(detectAudioTriggers(state, { ...beam, tick: 137 }, null).sounds).toEqual([])
  expect(detectAudioTriggers(state, { ...beam, status: 'wipe_exit' }, null).sounds).toEqual([])
})

test('capture, rescue and timeout never play the death effect, even when the captive loses a life', () => {
  const captured: GameState = {
    ...state,
    players: { pilot: { ...pilot, alive: false, captured: true }, partner },
    chapter: { started: 0, notice: { kind: 'capture', until: 160, text: 'captured' } },
  }
  expect(detectAudioTriggers(state, captured, pilot.id).sounds).toEqual(['capture'])
  expect(detectAudioTriggers(state, captured, partner.id).sounds).toEqual(['capture'])
  const loss = { ...state, players: { pilot: { ...pilot, alive: false, lives: 1 }, partner } }
  expect(detectAudioTriggers(captured, loss, pilot.id).sounds).toEqual([])
  expect(detectAudioTriggers(captured, loss, partner.id).sounds).toEqual([])
  expect(detectAudioTriggers(state, loss, pilot.id).sounds).toEqual(['player_died'])
  expect(detectAudioTriggers(state, loss, partner.id).sounds).toEqual([])
  const freed: GameState = {
    ...state,
    score: 100,
    players: { pilot: { ...pilot, alive: false, rescueY: 20 }, partner: { ...partner, rescues: 1 } },
    chapter: { started: 0, notice: { kind: 'rescue', until: 172, text: 'freed' } },
  }
  expect(detectAudioTriggers(captured, freed, partner.id).sounds).toEqual(['rescue'])
  const falling = { ...freed, tick: 113, players: { ...freed.players, pilot: { ...freed.players.pilot, rescueY: 21 } } }
  expect(detectAudioTriggers(freed, falling, pilot.id).sounds).toEqual([])
  expect(detectAudioTriggers(falling, state, pilot.id).sounds).toEqual([])
})

test('intercept replaces the generic kill sound once, including back-to-back bonuses', () => {
  const intercepted: GameState = {
    ...state,
    score: 80,
    chapter: { started: 0, notice: { kind: 'intercept', until: 160, text: 'saved' } },
  }
  expect(detectAudioTriggers(state, intercepted, null).sounds).toEqual(['intercept'])
  expect(detectAudioTriggers(intercepted, structuredClone(intercepted), null).sounds).toEqual([])
  const next = structuredClone(intercepted)
  next.chapter!.notice!.until++
  expect(detectAudioTriggers(intercepted, next, null).sounds).toEqual(['intercept'])
  expect(detectAudioTriggers(state, { ...next, tick: 162 }, null).sounds).toEqual(['alien_killed'])
  const simultaneous = { ...state, players: { pilot: { ...pilot, interceptions: 1 }, partner } }
  expect(detectAudioTriggers(state, simultaneous, pilot.id).sounds).toEqual(['intercept'])
})

test('only a real last stand changes tracks, returning to normal on the clear and next wave', () => {
  const down = { ...state, players: { pilot, partner: { ...partner, alive: false, respawnAtTick: 130 } } }
  const stand = { ...state, players: { pilot, partner: { ...partner, alive: false, lives: 0 } } }
  expect(detectAudioTriggers(state, down, pilot.id).startMusic).toBe(false)
  expect(detectAudioTriggers(state, { ...stand, teamStats: undefined }, null).startMusic).toBe(false)
  expect(detectAudioTriggers(state, stand, pilot.id)).toMatchObject({ startMusic: true, musicTrack: 'last_stand' })
  expect(detectAudioTriggers(null, stand, pilot.id)).toMatchObject({
    startMusic: true,
    musicTrack: 'last_stand',
    sounds: [],
  })
  expect(detectAudioTriggers(stand, { ...stand, tick: 102 }, pilot.id).startMusic).toBe(false)
  const clear: GameState = {
    ...state,
    status: 'wipe_exit',
    wave: 8,
    score: 100,
    chapter: { started: 0, notice: { kind: 'save', text: 'saved', until: 160 } },
  }
  expect(detectAudioTriggers(stand, clear, pilot.id)).toMatchObject({
    startMusic: true,
    musicTrack: 'normal',
    sounds: ['rescue'],
  })
  const next = { ...state, wave: 8 }
  expect(detectAudioTriggers({ ...next, status: 'wipe_reveal' }, next, pilot.id)).toMatchObject({
    startMusic: true,
    musicTrack: 'normal',
  })
  expect(detectAudioTriggers(stand, next, pilot.id)).toMatchObject({ startMusic: true, musicTrack: 'normal' })
  expect(detectAudioTriggers(stand, { ...stand, status: 'game_over' }, pilot.id)).toMatchObject({
    stopMusic: true,
    startMusic: false,
  })
})

test('the last hit and fanfare are separate beats, even across missed and repeated syncs', () => {
  const exit = (age: number): GameState => ({
    ...state,
    status: 'wipe_exit',
    wave: 8,
    score: 100,
    tick: 101 + age,
    wipeTicksRemaining: 45 - age,
    finalHit: { id: 'last', x: 26, y: 19, tick: 101 },
  })
  const sounds = (prev: GameState | null, next: GameState) => detectAudioTriggers(prev, next, null).sounds
  expect(sounds(state, exit(0))).toEqual(['final_hit'])
  expect(sounds(state, exit(3))).toEqual(['final_hit'])
  expect(sounds(null, exit(1))).toEqual([])
  expect(sounds(exit(0), exit(5))).toEqual([])
  expect(sounds(exit(5), exit(6))).toEqual(['wave_complete'])
  expect(sounds(exit(1), exit(8))).toEqual(['wave_complete'])
  expect(sounds(exit(8), exit(8))).toEqual([])
  expect(sounds(state, exit(10))).toEqual(['wave_complete'])
  // A pilot already on the way down holds the wave open, even if someone
  // else takes the last shot. Landing must not replay the hit.
  const landing = { ...exit(0), status: 'playing' as const, wave: 7, wipeTicksRemaining: null }
  expect(sounds({ ...state, wave: 7 }, landing)).toEqual(['final_hit'])
  expect(sounds(landing, { ...exit(0), tick: 122 })).toEqual(['wave_complete'])
  expect(sounds(state, { ...exit(0), finalHit: undefined })).toEqual(['alien_killed', 'wave_complete'])
  const save = { ...exit(6), chapter: { started: 0, notice: { kind: 'save' as const, text: 'saved', until: 161 } } }
  expect(sounds(state, { ...exit(0), chapter: save.chapter })).toEqual(['rescue'])
  expect(sounds({ ...exit(0), chapter: save.chapter }, save)).toEqual([])
})

test('armour knocks once per fresh hit update, including a missed tick but never on join', () => {
  const before = { ...state, wave: 8, chapter: { started: 1 } }
  const hit: GameState = {
    ...before,
    tick: 103,
    entities: [
      { ...leader, role: 'core', hp: 4, hitTick: 101 },
      { ...escort, role: 'wing', hp: 2, hitTick: 102 },
    ],
  }
  expect(detectAudioTriggers(before, hit, null).sounds).toEqual(['armour_hit'])
  expect(detectAudioTriggers(null, hit, null).sounds).toEqual([])
  expect(detectAudioTriggers(hit, hit, null).sounds).toEqual([])
  expect(detectAudioTriggers(hit, { ...hit, tick: 104 }, null).sounds).toEqual([])
  expect(detectAudioTriggers(before, { ...hit, tick: 106 }, null).sounds).toEqual([])
})
