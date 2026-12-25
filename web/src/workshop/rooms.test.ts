// What the workshop's other rooms claim about the game, held against the game.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { ServerMessage } from '../../../shared/protocol'
import { DEFAULT_DIFFICULTY, type GameState } from '../../../shared/types'
import { FEEL } from '../../../shared/feel'
import { HITBOX, LAYOUT } from '../../../shared/types'
import { FIRST_FEEL } from './FeelRoom'
import { drop, stage, trickById, TRICKS } from './game/tricks'
import {
  feelAddress,
  feelChoice,
  playAddress,
  playSetup,
  screenAddress,
  screenChoice,
  spotAddress,
  spotAt,
} from './address'
import { gliding } from './game/boxes'
import { apart, closest, contrast, PALETTES } from './colours'
import { type Match, LocalRoom, newMatch, playedFor } from './game/room'
import { readMoment, writeMoment } from './game/moment'
import { lengthen, shorten } from './game/shorten'
import { terminalParts } from './game/terminalParts'
import { compactSync, packSync } from '../../../shared/sync'
import { deflateRawSync } from 'node:zlib'
import { matchParts, partAt, ranks } from './game/parts'
import { ALL_SCREENS, SCREENS } from './game/screens'
import { type Plan, planFromHash, planToHash } from './game/talk'
import measured from './measured.json'
import { SETUP, type Setup } from './PlayRoom'
import { FIRST_SCREEN, type ScreenChoice } from './ScreensRoom'
import { matches } from './search'
import { slug } from './slug'
import terminal from './terminal.json'
import { CREW_FACTS, pressure, prizes, TIMINGS } from './rules'
import { WORDS } from './words'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const match: Match = { wave: 5, crew: 2, from: 'start', endless: true, repeat: false, skill: 'competent' }
const aliens = (room: LocalRoom | { state: LocalRoom['state'] }) =>
  room.state.entities.filter((e) => e.kind === 'alien')

describe('Words', () => {
  const flat = (text: string) => text.replace(/\s+/g, ' ')
  it.each(WORDS.map((group) => [group.title, group] as const))('%s match the source', (_, { source, list }) => {
    const files = { browser: source.browser, terminal: source.terminal ?? source.browser }
    for (const side of ['browser', 'terminal'] as const) {
      const code = flat(readFileSync(join(root, files[side]), 'utf8'))
      for (const line of list) {
        for (const part of (line[side] ?? '').split(/\{.*?\}/)) {
          if (part.trim()) expect(code, files[side]).toContain(flat(part).trim())
        }
      }
    }
  })
})

describe('Difficulty', () => {
  it('was measured with the difficulty the game has now', () => {
    expect(measured.difficulty, 'Run `bun run measure:waves` in web/ to measure again').toEqual(DEFAULT_DIFFICULTY)
  })
  it('keeps aimed attacks out of the first three waves and the bonus wave', () => {
    for (const wave of [1, 2, 3, 6]) expect(pressure(4, wave).aimed).toBe(0)
    expect(pressure(1, 4).aimed).toBeGreaterThan(0)
    expect(pressure(1, 8).aimed).toBeGreaterThan(pressure(1, 7).aimed)
  })
})

describe('Rules', () => {
  it('prices everything and times everything', () => {
    for (const { name, points } of prizes()) expect(Number.parseInt(points, 10), name).toBeGreaterThan(0)
    for (const { name, seconds } of TIMINGS.flatMap((t) => t.list)) expect(seconds, name).toBeGreaterThan(0)
    for (const { name, values } of CREW_FACTS)
      expect(
        values.every((v) => Number(v) > 0),
        name,
      ).toBe(true)
  })
})

describe('Colours', () => {
  it('measures contrast and likeness', () => {
    expect(contrast('#ffffff', '#000000')).toBeCloseTo(21)
    expect(apart('#ffffff', '#000000')).toBeCloseTo(100, 0)
    // Red and green of one brightness are the classic pair that green-blind people lose.
    expect(apart('#e03030', '#7a7a00', 'green')).toBeLessThan(apart('#e03030', '#7a7a00') / 2)
    for (const palette of PALETTES) expect(closest(palette)).toHaveLength(5)
  })
})

describe('Play', () => {
  it('starts where it is told', () => {
    const whole = aliens({ state: newMatch(match, 1) }).length
    expect(newMatch({ ...match, from: 'title' }, 1).status).toBe('wipe_hold')
    expect(aliens({ state: newMatch({ ...match, from: 'half' }, 1) })).toHaveLength(Math.ceil(whole / 2))
    expect(aliens({ state: newMatch({ ...match, from: 'last' }, 1) })).toHaveLength(3)
    // Without its core the flagship can't be beaten the way it is meant to be.
    expect(aliens({ state: newMatch({ ...match, wave: 8, from: 'last' }, 1) }).some((a) => a.role === 'core')).toBe(
      true,
    )
  })

  it('gives every ship back, unless told not to', () => {
    for (const endless of [true, false]) {
      const room = new LocalRoom(newMatch(match, 1), { ...match, endless }, () => {})
      const [first] = Object.values(room.state.players)
      first.lives = 1
      room.tick()
      expect(Object.values(room.state.players)[0].lives).toBe(endless ? room.state.maxLives : 1)
    }
  })

  it('moves the player who presses the keys, and the bots by themselves', () => {
    const heard: ServerMessage[] = []
    const room = new LocalRoom(newMatch(match, 1), match, (m) => heard.push(m))
    const before = room.state.players['bot-1'].x
    room.hear({ type: 'input', held: { left: true, right: false } })
    for (let i = 0; i < 10; i++) room.tick(0.5)
    expect(room.state.players['bot-1'].x).toBeLessThan(before)
    expect(heard.filter((m) => m.type === 'sync')).toHaveLength(10)
    expect(room.state.config.tickIntervalMs).toBeCloseTo(66)
  })

  it('repeats a wave, with whole barriers again', () => {
    for (const repeat of [true, false]) {
      const state = newMatch({ ...match, wave: 3, from: 'last' }, 1)
      const room = new LocalRoom(state, { ...match, wave: 3, repeat }, () => {})
      room.state.entities = room.state.entities.filter((e) => e.kind !== 'alien' && e.id !== 'barrier_0')
      for (let i = 0; i < 60; i++) room.tick()
      expect(room.state.status).toBe('wipe_hold')
      expect(room.state.wave).toBe(repeat ? 3 : 4)
      expect(room.state.wipeWaveNumber).toBe(repeat ? 3 : 4)
    }
  })

  it('sends one attack when asked, and takes a borrowed trick back', () => {
    const start = (wave: number) => {
      const room = new LocalRoom(newMatch({ ...match, wave }, 1), { ...match, wave }, () => {})
      return room
    }
    const room = start(2) // Nothing dives here by itself.
    for (const [strike, role] of [
      ['dive', 'diver'],
      ['hunter', 'hunter'],
      ['beam', 'captor'],
    ] as const) {
      expect(room.strike(strike)).toBe(true)
      expect(aliens(room).some((a) => a.role === role && a.flight?.phase === 'warning')).toBe(true)
    }
    expect(room.strike('volley')).toBe(false)
    expect(room.strike('saucer')).toBe(true)
    expect(room.strike('saucer')).toBe(false) // One at a time, as in a match.
    for (let i = 0; i < 300 && room.state.status === 'playing'; i++) room.tick()
    expect(aliens(room).filter((a) => a.role)).toEqual([])

    const flagship = start(8)
    expect(flagship.strike('volley')).toBe(true)
    const shots = () => flagship.state.entities.filter((e) => e.kind === 'bullet' && /^ab_/.test(e.id)).length
    for (let i = 0; i < 16; i++) flagship.tick()
    expect(shots()).toBeGreaterThan(0)
  })

  it('moves the hit boxes with the picture', () => {
    const before = newMatch(match, 1)
    const after = structuredClone(before)
    after.tick++
    const shot = (y: number) => ({ kind: 'bullet', id: 'ab_1', ownerId: null, x: 9, y, dy: 1 }) as const
    before.entities.push(shot(20))
    after.entities.push(shot(21))
    expect(gliding(before, after, 0.5).entities.at(-1)).toMatchObject({ x: 9, y: 20.5 })
    expect(gliding(undefined, after, 0.5)).toBe(after)
  })

  it('takes a lobby to a match, and a finished match back to a lobby', () => {
    const room = new LocalRoom(SCREENS[0].list.find((s) => s.id === 'lobby-alone')!.state!(), undefined, () => {})
    room.hear({ type: 'start_solo' })
    expect(room.state.status).toBe('wipe_hold')
    room.hear({ type: 'forfeit' })
    expect(room.state.status).toBe('game_over')
    room.hear({ type: 'rematch', want: true })
    expect(room.state.status).toBe('waiting')
  })
})

describe('Addresses', () => {
  it('bring back what was set up', () => {
    const setup: Setup = {
      ...SETUP,
      match: { wave: 16, crew: 4, from: 'last', endless: false, repeat: false, skill: 'novice' },
      look: 'classic',
      device: 'sideways',
      speed: 0.25,
      link: 'far',
    }
    expect(playSetup(playAddress(setup), SETUP)).toEqual({ ...setup, turn: SETUP.turn + 1 })
    const choice: ScreenChoice = { id: 'crash', style: 'all', device: 'narrow', calm: true, names: false }
    expect(screenChoice(screenAddress(choice))).toEqual(choice)
    const feel = { trick: 'shield', style: 'classic', amount: 45, speed: 0.25 } as const
    expect(feelChoice(feelAddress(feel))).toEqual(feel)
    expect(spotAt(spotAddress({ crew: 3, wave: 23, skill: 'novice' }))).toEqual({ crew: 3, wave: 23, skill: 'novice' })
  })
  it('carry what was marked, and the moment only while time stands still', () => {
    const set = { ...SETUP, speed: 0, names: true, mark: 'crab-b7', moment: 'abc_-9' }
    expect(playSetup(playAddress(set), SETUP)).toEqual({ ...set, turn: 1 })
    expect(playSetup('#play?moment=abc', SETUP).moment).toBeUndefined()
    expect(playSetup('#play?mark=<b>', SETUP).mark).toBeUndefined()
    const screen = { ...FIRST_SCREEN, id: 'pause', mark: 'resume-button' }
    expect(screenChoice(screenAddress(screen))).toEqual(screen)
  })

  it('stay short when nothing was changed, and ignore nonsense', () => {
    expect(playAddress(SETUP)).toBe('#play')
    expect(screenAddress(FIRST_SCREEN)).toBe('#screens')
    expect(playSetup('#play?wave=99&crew=x&style=terminal&toString=1', SETUP).match).toEqual(SETUP.match)
    expect(screenChoice('#screens?show=nowhere')).toEqual(FIRST_SCREEN)
    expect(feelAddress(FIRST_FEEL)).toBe('#feel')
    // Only a trick's own numbers count.
    expect(feelChoice('#feel?trick=hit-area&amount=45')).toEqual({ ...FIRST_FEEL, trick: 'hit-area' })
  })
})

describe('Names in a match', () => {
  it('are never shared', () => {
    for (let wave = 1; wave <= 8; wave++) {
      const played = { ...match, wave, crew: 4 } as const
      const room = new LocalRoom(newMatch(played), played, () => {})
      for (let tick = 0; tick <= 460; tick++) {
        room.tick()
        if (tick % 46) continue
        const ids = matchParts(room.state, { before: room.past.at(-12)?.state }).map(({ name }) => slug(name))
        // While its title is up, a wave shows nothing else.
        if (room.state.status === 'wipe_hold') expect(ids).toEqual(['wave-title'])
        else expect(ids.length).toBeGreaterThan(8)
        expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([])
      }
    }
  })

  it('stay with an alien as it moves, dives and comes back', () => {
    const start = playedFor(0, { wave: 4, crew: 2, from: 'start' })
    const later = playedFor(300, { wave: 4, crew: 2, from: 'start' })
    const tags = (state: typeof start) =>
      new Map(state.entities.filter((e) => e.kind === 'alien').map((e) => [e.id, `${e.row} ${e.col}`]))
    const before = tags(start)
    for (const [id, tag] of tags(later)) expect(before.get(id)).toBe(tag)
  })

  it('can always be read off the edges of the fleet, or are carried along', () => {
    const { ALIEN_WIDTH: wide, ALIEN_HEIGHT: high } = LAYOUT
    for (let wave = 1; wave <= 7; wave++) {
      const played = { ...match, wave, crew: 2 } as const
      const room = new LocalRoom(newMatch(played), played, () => {})
      for (let tick = 0; tick <= 460; tick++) {
        room.tick()
        if (tick % 23) continue
        const { edges, strays } = ranks(room.state)
        const inRanks = matchParts(room.state).filter(({ name, ranked }) => ranked && !strays.has(name))
        for (const { tag, box } of inRanks) {
          const row = edges.find(({ text }) => text === tag![0])
          const column = edges.find(({ text }) => text === tag!.slice(1))
          if (row) expect(Math.abs(row.y - box[1] - high / 2)).toBeLessThan(1.3)
          expect(Math.abs(column!.x - box[0] - wide / 2)).toBeLessThan(1.3)
        }
      }
    }
  })

  it('point to the smallest thing', () => {
    const parts = matchParts(playedFor(0, { wave: 1, crew: 1, from: 'start' }))
    const block = parts.find(({ name }) => name === 'Barrier 2, top block 1')!
    expect(partAt(parts, block.box[0] + 1, block.box[1] + 1)).toBe(block)
  })
})

describe('A moment', () => {
  const settled = (state: GameState) => JSON.parse(JSON.stringify({ ...state, config: 0 }))

  it('comes back from its link as it was, whoever was flying', async () => {
    const match = { wave: 5, crew: 2, from: 'start', endless: true, repeat: true, skill: 'competent' } as const
    const room = new LocalRoom(newMatch(match, 5), match, () => {})
    for (let i = 0; i < 90; i++) {
      if (i % 7 === 0) room.hear({ type: 'shoot' })
      if (i % 11 === 0) room.hear({ type: 'input', held: { left: i % 2 === 0, right: i % 2 === 1 } })
      room.tick()
    }
    const text = await writeMoment(room.moment()!)
    expect(text).toMatch(/^[\w-]{100,800}$/)

    const again = new LocalRoom(newMatch({ wave: 1, crew: 1, from: 'title' }), match, () => {})
    again.open((await readMoment(text))!)
    expect(again.moment()).toBeUndefined() // Not before it gets there.
    while (again.script.length) {
      again.hear({ type: 'shoot' }) // Keys pressed on the way change nothing.
      again.tick()
    }
    expect(settled(again.state)).toEqual(settled(room.state))
    expect(again.ticks).toBe(90)
    expect(await writeMoment(again.moment()!)).toBe(text)
  })

  it('comes back exactly in every wave', () => {
    for (let wave = 1; wave <= 9; wave++) {
      const crew = [1, 2, 4][wave % 3]
      const match = { wave, crew, from: 'start', endless: false, repeat: false, skill: 'competent' } as const
      const room = new LocalRoom(newMatch(match, wave), match, () => {})
      for (let i = 1; i <= 300; i++) {
        if (room.autopilot()?.shoot) room.hear({ type: 'shoot' })
        room.tick()
        if (i % 60) continue
        const short = shorten(room.state)
        expect(short, `wave ${wave}, ${crew} players, tick ${i}`).toBeDefined()
        expect(settled(lengthen(JSON.parse(JSON.stringify(short))))).toEqual(settled(room.state))
      }
    }
  })

  it('opens from the long links there were before', async () => {
    const room = new LocalRoom(newMatch({ wave: 4, crew: 1, from: 'half' }, 3), undefined, () => {})
    for (let i = 0; i < 30; i++) room.tick()
    const { state } = packSync(compactSync(room.state))
    const text = JSON.stringify([state, ['S', ''], 3, 1, 30])
    const small = deflateRawSync(text).toString('base64url')
    const again = (await readMoment(small))!
    expect(settled(again.state)).toEqual(settled(room.state))
    expect(again.did).toEqual([[{ type: 'PLAYER_SHOOT', playerId: 'bot-1' }], []])
  })

  it('is nothing when the link was cut short', async () => {
    expect(await readMoment('rVjbbts4EP2X')).toBeUndefined()
    expect(await readMoment('not a moment')).toBeUndefined()
  })
})

describe('Feel', () => {
  it('starts each trick from the number the game uses', () => {
    const used = structuredClone({ FEEL, HITBOX })
    for (const { id, number } of TRICKS) {
      if (!number) continue
      expect(number.options, id).toContain(number.game)
      const state = newMatch({ wave: 1, crew: 1, from: 'start' }, 1)
      number.set(number.game, state)
      expect({ FEEL, HITBOX }, id).toEqual(used)
      expect(state.config, id).toEqual(newMatch({ wave: 1, crew: 1, from: 'start' }, 1).config)
    }
  })

  it('drops its shots on the ship at the promised tick, and only a wide hull is hit by the near ones', () => {
    const { number, ...trick } = trickById('hit-area')
    const play = (columns: number) => {
      number!.set(columns, undefined)
      const room = new LocalRoom(stage(newMatch({ wave: 1, crew: 1, from: 'start' }, 7), trick, 500), match, () => {})
      const hits: number[] = []
      for (let t = 0; t < trick.lap; t++) {
        const { lost } = room
        drop(room.state, trick, t)
        room.tick()
        if (room.lost > lost) hits.push(t)
      }
      return hits
    }
    const wide = play(7)
    expect(wide).toHaveLength(2)
    for (const [i, { at }] of trick.falling!.entries()) expect(Math.abs(wide[i] - at)).toBeLessThan(5)
    expect(play(number!.game)).toEqual([])
  })
})

describe('Feel, with a player at the keys', () => {
  it('still sends the shots, aimed at where the ship is heading', () => {
    for (const id of ['shield', 'held-through', 'screen-shake']) {
      const trick = trickById(id)
      const room = new LocalRoom(stage(newMatch({ wave: 1, crew: 1, from: 'start' }, 7), trick, 500), match, () => {})
      room.hear({ type: 'input', held: { left: false, right: true } })
      for (let t = 0; t < trick.lap && !room.lost; t++) {
        drop(room.state, trick, t, 1)
        room.tick()
      }
      expect(room.lost, id).toBe(1)
    }
  })

  it('ignores a shot kept back from the scene before', () => {
    const room = new LocalRoom(newMatch({ wave: 1, crew: 1, from: 'start' }, 7), match, () => {})
    const shots = () => room.state.entities.filter((e) => e.kind === 'bullet' && e.dy === -1).length
    room.restage(stage(newMatch({ wave: 1, crew: 1, from: 'start' }, 7), trickById('hold-to-fire'), 500))
    room.hear({ type: 'shoot' })
    for (let i = 0; i < 9; i++) room.tick()
    expect(shots()).toBe(0)
    room.hear({ type: 'shoot' })
    room.tick()
    expect(shots()).toBe(1)
  })
})

describe('Search', () => {
  it('starts at the start of a word, and forgives a missing space', () => {
    expect(matches('hitbox', 'slow motion hit box autopilot')).toBe(true)
    expect(matches('lag', 'The Flagship')).toBe(false)
    expect(matches('wave 5', 'Wave 5: Hunting season')).toBe(true)
    expect(matches('dive warn', 'Dive warning')).toBe(true)
  })
})

describe('Terminal screens', () => {
  it('show what they should, or say why there is none', () => {
    const { screens } = terminal
    for (const { id, browserOnly, shows, terminalShows } of ALL_SCREENS) {
      const shot = screens[id as keyof typeof screens]
      expect(!!shot, `${id}: run \`bun run capture:terminal\` in web/`).toBe(!browserOnly)
      if (!shot) continue
      const cells = shot.rows.join('')
      expect(cells.toLowerCase()).toContain((terminalShows ?? shows).toLowerCase())
      expect(shot.runs.filter((_, i) => i % 4 === 0).reduce((a, b) => a + b)).toBe([...cells].length)
    }
    expect(Object.keys(screens)).toHaveLength(ALL_SCREENS.filter((s) => !s.browserOnly).length)
  })
})

describe('Names in the terminal', () => {
  const things = (id: string) => {
    const screen = ALL_SCREENS.find((s) => s.id === id)!
    const start = screen.state?.()
    const { rows } = terminal.screens[id as keyof typeof terminal.screens]
    return terminalParts(rows, start && (screen.after?.(start) ?? start)).things
  }
  it('are there on every screen, each with a link of its own', () => {
    for (const id of Object.keys(terminal.screens)) {
      const ids = things(id).map((t) => slug(t.name))
      expect(ids.length, id).toBeGreaterThan(0)
      expect(
        ids.filter((one, i) => !one || ids.indexOf(one) !== i),
        id,
      ).toEqual([])
    }
  })
  it('are the names the browser game uses', () => {
    const ids = (id: string) => things(id).map((t) => slug(t.name))
    expect(ids('main-menu')).toEqual(
      expect.arrayContaining(['logo', 'solo-game-button', 'join-room-button', 'key-hints']),
    )
    expect(ids('lobby-team')).toEqual(expect.arrayContaining(['room-code', 'seat-4', 'ready-button', 'ready-count']))
    expect(ids('results-team')).toEqual(
      expect.arrayContaining(['score', 'scoreboard', 'scoreboard-place-4', 'voting-rule', 'leave-button']),
    )
    expect(ids('pause')).toEqual(expect.arrayContaining(['paused-heading', 'resume-button', 'barrier-2', 'squid-a1']))
  })
  it('only name what can be seen past an open window', () => {
    expect(things('controls-help').some((t) => t.name === 'Solo game button')).toBe(false)
    const [x, y] = things('pause').find((t) => t.name === '“Paused” heading')!.box
    expect(partAt(things('pause'), x + 1, y + 0.5)?.name).toBe('“Paused” heading')
  })
})

describe('Screens', () => {
  const all = SCREENS.flatMap((group) => group.list)
  it('have names of their own', () => {
    for (const key of ['id', 'name'] as const) expect(new Set(all.map((s) => s[key])).size).toBe(all.length)
  })
  it('show the moment they promise', () => {
    const status = (id: string) => all.find((s) => s.id === id)?.state?.().status
    expect(status('lobby-team')).toBe('waiting')
    expect(status('match-team')).toBe('playing')
    expect(status('results-team')).toBe('game_over')
  })
  it('are the same on every visit', () => {
    expect(playedFor(200, match)).toEqual(playedFor(200, match))
  })
  it('travel in an address', () => {
    const plan: Plan = { look: 'classic', device: 'upright', calm: true, screen: 'rotate', match }
    expect(planFromHash(planToHash(plan))).toEqual(plan)
  })
})
