// Writes down a match as what sets it apart from the opening of its wave. Everything
// else is known already, so a link to a moment stays short.
import {
  type AlienEntity,
  type BarrierEntity,
  type BulletEntity,
  type Entity,
  type GameState,
} from '../../../../shared/types'
import { newMatch } from './room'

type Plain = Record<string, unknown>
/** Field names that come up in nearly every link, as one letter each. Only ever add to the end. */
const FIELDS =
  'tick rngSeed players bot-1 bot-2 bot-3 bot-4 lastShotTick kills inputState left right shotQueuedTick shots hits invulnerableUntilTick lastHit losses score alienDirection teamStats shotsFired deathsThisWave march at respawnAtTick lives alive flight phase start homeX homeY fromX fromY target aim bend chapter started role points perfectWaves lastPlayerSaves lastAward rescues interceptions status wipeTicksRemaining alienShootingDisabled nextEntityId x'.split(
    ' ',
  )
const LETTERS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
const LETTER = new Map(FIELDS.map((field, i) => [field, LETTERS[i]]))
const brief = (field: string) => LETTER.get(field) ?? `_${field}`
const full = (field: string) => (field[0] === '_' ? field.slice(1) : FIELDS[LETTERS.indexOf(field)])

const isPlain = (value: unknown): value is Plain => !!value && typeof value === 'object' && !Array.isArray(value)
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** What changed on the way from one thing to another. An empty list stands for something that is gone. */
function changes(from: Plain, to: Plain): Plain {
  const found: Plain = {}
  for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
    const [was, is] = [from[key], to[key]]
    if (is === undefined) {
      if (was !== undefined) found[brief(key)] = []
    } else if (isPlain(was) && isPlain(is)) {
      const inner = changes(was, is)
      if (Object.keys(inner).length) found[brief(key)] = [inner, 1]
    } else if (!same(was, is)) found[brief(key)] = typeof is === 'object' && is !== null ? [is] : is
  }
  return found
}
function change(from: Plain, found: Plain): Plain {
  const to = { ...from }
  for (const [letter, value] of Object.entries(found)) {
    const key = full(letter)
    if (!Array.isArray(value)) to[key] = value
    else if (!value.length) delete to[key]
    else to[key] = value.length > 1 ? change(from[key] as Plain, value[0]) : value[0]
  }
  return to
}

/** How far a fleet has marched, how many ids were given out before it, and all the rest. */
export type Short = [
  wave: number,
  crew: number,
  rest: Plain,
  walls: string[],
  march: [x: number, y: number, ids: number],
  /** One letter for each alien of a new fleet: here, gone or changed. */
  fleet: string,
  changed: Plain[],
  shots: (string | number)[][],
  /** With its place in the list, because the order of things counts. */
  others: [at: number, Entity][],
]

const ids = (id: string) => Number(id.slice(2))
const most = (list: number[]) =>
  list.reduce((a, b) => (list.filter((n) => n === b).length > list.filter((n) => n === a).length ? b : a), list[0] ?? 0)

/** The match as this wave opens, without anything that changes from tick to tick. */
function opening(wave: number, crew: number) {
  const { entities, ...rest } = newMatch({ wave, crew, from: 'start' }, 1)
  return {
    rest: rest as Plain,
    fleet: entities.filter((e): e is AlienEntity => e.kind === 'alien'),
    walls: entities.filter((e): e is BarrierEntity => e.kind === 'barrier'),
  }
}
const seat = (a: AlienEntity) => `${a.row} ${a.col}`

/** Nothing, if this match would not come back exactly as it is. */
export function shorten(state: GameState): Short | undefined {
  const { entities, ...now } = state
  const crew = Object.keys(state.players).length
  const start = opening(state.wave, crew)
  const aliens = entities.filter((e): e is AlienEntity => e.kind === 'alien')
  const bySeat = new Map(start.fleet.map((a) => [seat(a), a]))
  const pairs = aliens.flatMap((a) => {
    const was = bySeat.get(seat(a))
    return was ? [[a, was] as const] : []
  })
  const march: Short[4] = [
    most(pairs.map(([a, was]) => a.x - was.x)),
    most(pairs.map(([a, was]) => a.y - was.y)),
    most(pairs.map(([a, was]) => ids(a.id) - ids(was.id))),
  ]
  const known = new Set<Entity>()
  let fleet = ''
  const changed: Plain[] = []
  for (const was of start.fleet.map((a) => marched(a, march))) {
    const a = aliens.find((e) => e.id === was.id && seat(e) === seat(was))
    if (!a) {
      fleet += '0'
      continue
    }
    known.add(a)
    const found = changes(was as unknown as Plain, a as unknown as Plain)
    const still = !Object.keys(found).length
    fleet += still ? '1' : '2'
    if (!still) changed.push(found)
  }
  const walls: string[] = []
  const barriers = entities.filter((e): e is BarrierEntity => e.kind === 'barrier')
  barriers.forEach((wall, i) => {
    if (i !== walls.length || !start.walls[i]) return
    walls.push(wall.segments.map((s) => s.health).join(''))
    known.add(wall)
  })
  const slots = new Map(Object.values(state.players).map((p) => [p.id, p.slot]))
  const shots: Short[7] = []
  for (const e of entities) {
    if (e.kind !== 'bullet') continue
    const shot = [e.x, e.y, state.tick - Number(/_(\d+)_/.exec(e.id)?.[1]), (e.ownerId && slots.get(e.ownerId)) || 0]
    if (e.ownerId === null) shot.push(ids(/e_\d+$/.exec(e.id)?.[0] ?? '') - march[2])
    if (!same(fired(shot, state, march), e)) continue
    shots.push(shot)
    known.add(e)
  }
  const others = entities.flatMap((e, at): Short[8] => (known.has(e) ? [] : [[at, e]]))
  const { config: _c, difficulty: _d, ...was } = start.rest
  const { config: _e, difficulty: _f, ...is } = now
  const short: Short = [state.wave, crew, changes(was, is as Plain), walls, march, fleet, changed, shots, others]
  // Compare it the way it will be read.
  const back = lengthen(JSON.parse(JSON.stringify(short)))
  const bare = ({ config: _, difficulty: __, ...left }: GameState) => sorted(left)
  return same(bare(back), bare(JSON.parse(JSON.stringify(state)))) ? short : undefined
}
/** The order of keys means nothing. The order of a list does. */
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted)
  if (!isPlain(value)) return value
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sorted(value[key])]),
  )
}

const marched = (a: AlienEntity, [x, y, more]: Short[4]): AlienEntity => ({
  ...a,
  id: `e_${ids(a.id) + more}`,
  x: a.x + x,
  y: a.y + y,
})
function fired(shot: Short[7][number], state: Pick<GameState, 'tick' | 'players'>, march: Short[4]): BulletEntity {
  const [x, y, ago, slot, from] = shot.map(Number)
  const owner = Object.values(state.players).find((p) => p.slot === slot)?.id ?? null
  const id = owner ? `b_${state.tick - ago}_${owner}` : `ab_${state.tick - ago}_e_${from + march[2]}`
  return { kind: 'bullet', id, x, y, ownerId: owner, dy: owner ? -1 : 1 }
}

export function lengthen([wave, crew, rest, walls, march, fleet, changed, shots, others]: Short): GameState {
  const start = opening(wave, crew)
  // The waves have been laid out anew since this was written.
  if (fleet.length !== start.fleet.length || walls.some((w, i) => w.length !== start.walls[i]?.segments.length))
    throw new Error('This moment is from another version of the wave')
  const state = change(start.rest, rest) as unknown as GameState
  const barriers = walls.map((healths, i) => ({
    ...start.walls[i],
    segments: start.walls[i].segments.map((s, at) => ({ ...s, health: Number(healths[at]) as typeof s.health })),
  }))
  const left = [...changed]
  const aliens = start.fleet.flatMap((a, i) => {
    if (fleet[i] === '0') return []
    const here = marched(a, march)
    return [fleet[i] === '1' ? here : (change(here as unknown as Plain, left.shift()!) as unknown as AlienEntity)]
  })
  state.entities = [...barriers, ...aliens, ...shots.map((shot) => fired(shot, state, march))]
  for (const [at, e] of others) state.entities.splice(at, 0, e)
  return state
}
