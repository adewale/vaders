// A room that lives in the browser. It runs the server's own rules, so a wave
// here plays exactly as it does online, without a network or a match to lose.
import type { ClientMessage, ServerMessage } from '../../../../shared/protocol'
import { createDefaultGameState } from '../../../../shared/state-defaults'
import { chapterWave } from '../../../../shared/chapter'
import { isTeamGame } from '../../../../shared/team'
import {
  type AlienEntity,
  DEFAULT_CONFIG,
  DEFAULT_DIFFICULTY,
  type GameState,
  type Player,
} from '../../../../shared/types'
import { CHARGE_TICKS, launch } from '../../../../worker/src/game/chapter'
import { type GameAction, gameReducer } from '../../../../worker/src/game/reducer'
import { BOT_POLICIES, type BotPolicyName } from '../../../../worker/src/sim/bot'
import { buildInitialSimState } from '../../../../worker/src/sim/runner'
import type { Moment } from './moment'
import type { Strike } from './talk'

export const ME = 'bot-1'
const NAMES = ['Pilot', 'Nova', 'Comet', 'Blip']

export type From = 'title' | 'start' | 'half' | 'last'

export interface Match {
  wave: number
  crew: number
  from: From
  /** Lost ships always come back. */
  endless: boolean
  /** The same wave comes round again, with new barriers. */
  repeat: boolean
  skill: Exclude<BotPolicyName, 'random'>
}

const alienCount = (state: GameState) => state.entities.filter((e) => e.kind === 'alien').length
export const running = (state: GameState) => state.status === 'playing' || state.status.startsWith('wipe_')

function rename(state: GameState): GameState {
  state.roomCode = 'VADERS'
  for (const p of Object.values(state.players)) p.name = NAMES[p.slot - 1]
  return state
}

/** A match that opens on the wave's title card, as if the wave before had just been cleared. */
export function newMatch({ wave, crew, from }: Pick<Match, 'wave' | 'crew' | 'from'>, seed = Date.now()): GameState {
  let state = rename(buildInitialSimState(DEFAULT_DIFFICULTY, crew, seed))
  state.wave = wave
  state.wipeWaveNumber = wave
  if (from === 'title') return state
  while (state.status !== 'playing') state = gameReducer(state, { type: 'TICK' }).state
  const fleet = alienCount(state)
  if (from !== 'start') thin(state, from === 'last' ? 3 : Math.ceil(fleet / 2))
  return state
}

/** Take aliens away until this many are left. The ones with a trick of their own stay longest. */
function thin(state: GameState, keep: number) {
  const aliens = state.entities.filter((e) => e.kind === 'alien')
  const worth = (role?: string) => (!role ? 0 : role === 'core' ? 3 : role === 'escort' ? 1 : 2)
  const middle = Math.max(...aliens.map((a) => a.col)) / 2
  const kept = new Set(
    aliens
      .sort(
        (a, b) => worth(b.role) - worth(a.role) || b.row - a.row || Math.abs(a.col - middle) - Math.abs(b.col - middle),
      )
      .slice(0, keep)
      .map((a) => a.id),
  )
  state.entities = state.entities.filter((e) => e.kind !== 'alien' || kept.has(e.id))
}

/** What each bot wants to do, as the actions a real player's keys would send. */
export function orders(state: GameState, skill: BotPolicyName, seed: number, skip?: string): GameAction[] {
  return Object.values(state.players)
    .filter((p) => p.alive && p.id !== skip)
    .flatMap((p): GameAction[] => {
      const { input, shoot } = BOT_POLICIES[skill](state, p.slot, seed)
      return [
        { type: 'PLAYER_INPUT', playerId: p.id, input },
        ...(shoot ? [{ type: 'PLAYER_SHOOT' as const, playerId: p.id }] : []),
      ]
    })
}

/** Let bots play for a while. The same seed always gives the same moment. */
export function playedFor(
  ticks: number,
  match: Pick<Match, 'wave' | 'crew' | 'from'>,
  seed = 7,
  stop?: GameState['status'],
): GameState {
  let state = newMatch(match, seed)
  for (let i = 0; i < ticks && running(state) && state.status !== stop; i++) {
    if (state.status === 'playing') {
      for (const action of orders(state, 'competent', seed)) state = gameReducer(state, action).state
    }
    state = gameReducer(state, { type: 'TICK' }).state
  }
  return state
}

export function lobby(crew: number, ready: number[] = []): GameState {
  const state = createDefaultGameState('VADERS')
  const { players } = rename(buildInitialSimState(DEFAULT_DIFFICULTY, crew, 1))
  state.mode = crew > 1 ? 'coop' : 'solo'
  state.players = players
  state.readyPlayerIds = ready.map((slot) => `bot-${slot}`)
  return state
}

/** Ticks kept, so that a moment can be opened again with a run-up. */
const RUN_UP = 20

export class LocalRoom {
  private queue: GameAction[] = []
  /** Aliens given a trick for one attack, and what they are worth otherwise. */
  private readonly lent = new Map<string, number>()
  /** The local player's ships lost. */
  lost = 0
  ticks = 0
  private seed = Date.now()
  /** The last ticks: how things stood before each, and what the local player did in it. */
  past: { state: GameState; did: GameAction[]; lost: number }[] = []
  /** What the local player does next when a moment is opened again. Nobody else flies until it is over. */
  script: GameAction[][] = []
  private countdown: ReturnType<typeof setTimeout> | undefined

  constructor(
    public state: GameState,
    /** The match a lobby or a replay leads to. */
    public match: Match = { wave: 1, crew: 1, from: 'title', endless: false, repeat: false, skill: 'competent' },
    private readonly send: (message: ServerMessage) => void,
  ) {}

  /** How to come back to this moment. Not while one is being opened, or once the match is over. */
  moment(): Moment | undefined {
    if (!running(this.state) || this.script.length) return
    const { state, lost } = this.past[0] ?? this
    const did = this.past.map((tick) => tick.did)
    return { state, did, seed: this.seed, lost, ticks: this.ticks - did.length }
  }

  open({ state, did, seed, lost, ticks }: Moment) {
    Object.assign(this, { state, seed, lost, ticks, script: [...did], past: [] })
  }

  private sync() {
    this.send({ type: 'sync', state: this.state })
  }

  private begin(match: Match) {
    this.past = []
    this.state = newMatch(match)
    this.send({ type: 'event', name: 'game_start' })
    this.sync()
  }

  private lobby(ready: number[]) {
    const crew = Object.keys(this.state.players).length
    this.state = lobby(crew, ready)
    this.sync()
  }

  private pause(on: boolean) {
    if (!running(this.state) || isTeamGame(this.state)) return
    this.state = { ...this.state, paused: on || undefined }
    this.sync()
  }

  /** Shots are ignored before this tick. */
  deafUntil = 0

  hear(message: ClientMessage) {
    if (message.type === 'shoot' && this.state.tick < this.deafUntil) return
    // As in a real room, any sign of play carries on a paused match.
    if (
      this.state.paused &&
      (message.type === 'shoot' ||
        message.type === 'move' ||
        (message.type === 'input' && (message.held.left || message.held.right)))
    )
      this.pause(false)
    const { state } = this
    switch (message.type) {
      case 'join':
        this.send({ type: 'sync', state, playerId: ME, config: state.config })
        return
      case 'input':
        this.queue.push({ type: 'PLAYER_INPUT', playerId: ME, input: message.held })
        return
      case 'move':
        this.queue.push({ type: 'PLAYER_MOVE', playerId: ME, direction: message.direction })
        return
      case 'shoot':
        this.queue.push({ type: 'PLAYER_SHOOT', playerId: ME })
        return
      case 'start_solo':
        if (state.status === 'waiting') this.begin({ ...this.match, crew: 1 })
        return
      case 'ready': {
        if (state.status !== 'waiting') return
        const crew = Object.keys(state.players).length
        if (crew === 1) return
        this.state = {
          ...state,
          status: 'countdown',
          countdownRemaining: 1,
          readyPlayerIds: Object.keys(state.players),
        }
        this.sync()
        this.countdown = setTimeout(() => this.begin({ ...this.match, crew }), 1000)
        return
      }
      case 'unready':
        clearTimeout(this.countdown)
        this.state = {
          ...state,
          status: 'waiting',
          countdownRemaining: null,
          readyPlayerIds: state.readyPlayerIds.filter((id) => id !== ME),
        }
        this.sync()
        return
      case 'rematch':
        // The bots always want another go.
        if (state.status === 'game_over' && message.want) {
          this.lobby(
            Object.values(state.players)
              .map((p) => p.slot)
              .filter((slot) => slot !== 1),
          )
        }
        return
      case 'pause':
        this.pause(message.on)
        return
      case 'forfeit':
        if (running(state)) {
          this.state = { ...state, status: 'game_over', result: 'defeat', ending: 'forfeit', paused: undefined }
          this.sync()
        }
    }
  }

  /** The keys the autopilot would hold for the local player. */
  autopilot() {
    const me = this.state.players[ME]
    return this.state.status === 'playing' && me?.alive
      ? BOT_POLICIES[this.match.skill](this.state, me.slot, this.seed)
      : undefined
  }

  /** One thirtieth of a second. `pace` tells the client how long that takes on screen. */
  tick(pace = 1) {
    if (!running(this.state) || this.state.paused) return
    let { state } = this
    const did = this.script.shift() ?? this.queue
    this.past.push({ state, did, lost: this.lost })
    if (this.past.length > RUN_UP) this.past.shift()
    this.ticks++
    // Only once the ship is back, or on its last life. The screen may skip an
    // update, and it shakes when it sees fewer ships than before.
    if (this.match.endless) {
      state = structuredClone(state)
      for (const p of Object.values(state.players)) if (p.alive || p.lives < 2) refill(p, state)
    }
    const actions = [
      ...(state.status === 'playing' ? orders(state, this.match.skill, this.seed, ME) : []),
      ...did,
      { type: 'TICK' as const },
    ]
    this.queue = []
    for (const action of actions) {
      const result = gameReducer(state, action)
      state = result.state
      for (const event of result.events) {
        if (event.name === 'player_died' && (event.data as { playerId: string }).playerId === ME) this.lost++
        this.send(event)
      }
    }
    if (this.match.repeat && state.status === 'wipe_hold' && state.wave !== this.match.wave) again(state, this.match)
    this.takeBack(state)
    state.config = { ...state.config, tickIntervalMs: DEFAULT_CONFIG.tickIntervalMs / pace }
    this.state = state
    this.sync()
  }

  /** Swap the match for another moment, for a scene that plays again and again. */
  restage(state: GameState) {
    this.queue = []
    this.past = []
    // A press the last scene kept back can still arrive. It isn't for this one.
    this.deafUntil = state.tick + 6
    this.state = state
    this.sync()
  }

  /** Start one attack at the local player now. False if this wave can't have it. */
  strike(kind: Strike): boolean {
    if (this.state.status !== 'playing') return false
    const state = structuredClone(this.state)
    const target = [state.players[ME], ...Object.values(state.players)].find((p) => p?.alive)
    const stage = chapterWave(state.wave)
    if (kind === 'saucer') {
      if (state.entities.some((e) => e.kind === 'ufo')) return false
      state.entities.push({ kind: 'ufo', id: `ufo_${state.tick}`, x: -3, y: 1, direction: 1, alive: true, points: 100 })
    } else if (kind === 'volley') {
      if (stage !== 8 || !state.chapter || state.chapter.salvo) return false
      const wings = state.entities.filter((e) => e.kind === 'alien' && e.role === 'wing').length
      state.chapter.salvo = { at: state.tick + CHARGE_TICKS, outer: state.tick % 2 === 0, fan: wings <= 2 }
    } else {
      if (stage === 6 || !target) return false
      const role = kind === 'dive' ? 'diver' : kind === 'beam' ? 'captor' : 'hunter'
      const free = state.entities.filter((e): e is AlienEntity => e.kind === 'alien' && !e.flight && e.captive == null)
      const front = Math.max(...free.filter((a) => !a.hp).map((a) => a.row))
      const leader =
        free.find((a) => a.role === role) ??
        free.filter((a) => !a.role && a.row === front)[Math.floor(this.lent.size * 3) % 7] ??
        free.find((a) => !a.role)
      if (!leader) return false
      if (leader.role !== role) {
        this.lent.set(leader.id, leader.points)
        leader.role = role
      }
      state.chapter ??= { started: state.tick }
      launch(leader, target, state.tick, leader.x < target.x ? 9 : -9)
    }
    this.state = state
    // A run-up from before the attack would leave it out.
    this.past = []
    return true
  }

  /** A borrowed alien goes back to its old self once the attack is over. */
  private takeBack(state: GameState) {
    for (const e of state.entities) {
      if (e.kind !== 'alien' || e.flight || e.captive != null || !this.lent.has(e.id)) continue
      delete e.role
      e.points = this.lent.get(e.id)!
      this.lent.delete(e.id)
    }
  }

  close() {
    clearTimeout(this.countdown)
  }
}

function refill(player: Player, state: GameState) {
  if (player.lives >= state.maxLives) return
  player.lives = state.maxLives
  if (!player.alive && !player.captured) player.respawnAtTick ??= state.tick + state.config.respawnDelayTicks
}

function again(state: GameState, match: Match) {
  state.wave = match.wave
  state.wipeWaveNumber = match.wave
  const { entities } = newMatch(match)
  state.entities = entities.filter((e) => e.kind === 'barrier')
}
