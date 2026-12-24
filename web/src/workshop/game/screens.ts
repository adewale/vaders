// Every screen the browser game can show, and how to get to it. Each opens in
// the real game, against a room that holds still.
import type { GameState, Player } from '../../../../shared/types'
import { gameReducer } from '../../../../worker/src/game/reducer'
import { lobby, ME, newMatch, playedFor } from './room'

export type Device = 'desktop' | 'sideways' | 'upright' | 'narrow'

export const DEVICES: Record<Device, { name: string; width: number; height: number; touch: boolean }> = {
  desktop: { name: 'Desktop', width: 1280, height: 800, touch: false },
  sideways: { name: 'Phone, sideways', width: 844, height: 390, touch: true },
  upright: { name: 'Phone, upright', width: 390, height: 780, touch: true },
  narrow: { name: 'Narrow window', width: 520, height: 780, touch: false },
}

export interface GameScreen {
  id: string
  name: string
  note: string
  /** Other words people might search for. */
  words?: string
  /** The device that shows this screen, if not a desktop. */
  device?: Device
  /** Where in the game to start. Without one, inside a room. */
  path?: string
  state?: () => GameState
  /** The state a moment later, for screens that react to a change. */
  after?: (state: GameState) => GameState
  /** Keys to press once the screen is up. */
  press?: string[]
  /** What the server or the network does wrong. */
  trouble?: 'busy' | 'silent' | 'lost' | 'gone' | 'crash'
  /** An error message the server sends. */
  error?: string
  /** Words that are on screen once it has opened, in every style. */
  shows: string
  /** Why the terminal has no such screen. */
  browserOnly?: string
  /** The terminal's own words, where it says it differently. */
  terminalShows?: string
  /** Freeze a moving Cel screen this many milliseconds in, while there is something to see. */
  hold?: number
}

function results(crew: number, over: Partial<GameState> = {}): GameState {
  const state = playedFor(700, { wave: 5, crew, from: 'title' })
  const kills = [61, 48, 39, 27]
  for (const p of Object.values(state.players)) {
    Object.assign(p, { kills: kills[p.slot - 1], shots: 120, hits: 74 - p.slot * 6 } satisfies Partial<Player>)
  }
  const [, second, third] = Object.values(state.players)
  if (second) second.rescues = 2
  if (third) third.interceptions = 3
  if (state.teamStats)
    Object.assign(state.teamStats, { shotsFired: 480, hits: 236, perfectWaves: 2, lastPlayerSaves: 1 })
  for (const p of Object.values(state.players)) {
    Object.assign(p, { lastHit: 'hunter', losses: { shot: 2, hunter: 1 } } satisfies Partial<Player>)
  }
  return { ...state, status: 'game_over', result: 'defeat', ending: 'lives', score: 6420, ...over }
}

/** The fleet reached the ground while the pilot still had two ships. */
function landed(): GameState {
  const state = results(1, { ending: 'invaded' })
  for (const p of Object.values(state.players)) Object.assign(p, { lives: 2, lastHit: 'shot', losses: { shot: 1 } })
  return state
}

const others = (state: GameState) => Object.values(state.players).filter((p) => p.id !== ME)
const solo = () => playedFor(330, { wave: 2, crew: 1, from: 'title' })
/** Bots like to share a lane. Give each its own, so every ship can be seen. */
function spread(state: GameState) {
  for (const p of Object.values(state.players)) p.x = 24 * p.slot + 1
  return state
}
function team(wave = 5, ticks = 330) {
  return spread(playedFor(ticks, { wave, crew: 4, from: 'title' }))
}

/** The moment after the last alien of a wave falls, with its award. */
function cleared(wave: number, crew: number): GameState {
  let state = playedFor(6000, { wave, crew, from: 'last' }, 7, 'wipe_exit')
  for (let i = 0; i < 12; i++) state = gameReducer(state, { type: 'TICK' }).state
  return spread(state)
}
function title(wave: number, crew: number): GameState {
  let state = newMatch({ wave, crew, from: 'title' }, 7)
  for (let i = 0; i < 22; i++) state = gameReducer(state, { type: 'TICK' }).state
  return state
}
function out(state: GameState, slot: number, over: Partial<Player>) {
  const player = Object.values(state.players).find((p) => p.slot === slot)
  if (player) Object.assign(player, { alive: false, invulnerableUntilTick: null, ...over })
  return state
}
function captured() {
  const state = team(7, 150)
  state.entities = state.entities.filter((e) => e.kind !== 'bullet')
  const captor = state.entities.find((e) => e.kind === 'alien' && e.role === 'captor')
  if (captor?.kind === 'alien') {
    const { flight } = captor
    if (flight) Object.assign(captor, { x: flight.homeX, y: flight.homeY })
    delete captor.flight
    delete captor.beamUntil
    Object.assign(captor, { captive: 2, captiveUntil: state.tick + 200 })
  }
  if (state.chapter) delete state.chapter.notice
  return out(state, 2, { captured: true })
}

export const SCREENS: { title: string; list: GameScreen[] }[] = [
  {
    title: 'Before a match',
    list: [
      {
        id: 'main-menu',
        shows: 'MATCHMAKING',
        name: 'Main menu',
        note: 'The first thing everyone sees.',
        path: '/',
        words: 'launch title',
      },
      {
        id: 'join-room',
        shows: 'room code',
        name: 'Join a room',
        note: 'After choosing Join room. It takes a code or a pasted link.',
        path: '/',
        press: ['3'],
      },
      {
        id: 'menu-error',
        shows: 'busy',
        name: 'Main menu with an error',
        note: 'Matchmaking failed because the server is busy.',
        path: '/',
        press: ['4'],
        trouble: 'busy',
      },
      {
        id: 'controls-help',
        shows: 'Forfeit',
        terminalShows: 'Hold to keep firing',
        name: 'Controls help',
        note: 'Press ? anywhere.',
        path: '/',
        press: ['?'],
        words: 'keys keyboard',
      },
      {
        id: 'connecting',
        shows: 'Connecting',
        name: 'Connecting',
        note: 'Waiting for the room to answer.',
        trouble: 'silent',
      },
      {
        id: 'lobby-alone',
        shows: 'VADERS',
        name: 'Lobby, alone',
        note: 'A new room, with a code and a QR code to share.',
        words: 'qr invite',
        state: () => lobby(1),
      },
      {
        id: 'lobby-team',
        shows: 'Blip',
        name: 'Lobby, four players',
        note: 'Two of the four are ready.',
        state: () => lobby(4, [2, 4]),
      },
      {
        id: 'countdown',
        terminalShows: 'GET READY',
        shows: 'Comet',
        name: 'Lobby, about to start',
        note: 'Everyone is ready. It stays up for one second.',
        state: () => ({ ...lobby(3, [1, 2, 3]), status: 'countdown', countdownRemaining: 1 }),
        hold: 250,
      },
    ],
  },
  {
    title: 'During a match',
    list: [
      {
        id: 'match-solo',
        shows: 'SCORE:',
        name: 'Solo match',
        note: 'Wave 2, held still.',
        state: solo,
        words: 'hud game',
      },
      {
        id: 'match-team',
        shows: 'SCORE:',
        name: 'Team match',
        note: 'Wave 5 with four players, held still.',
        state: () => team(),
        words: 'hud game',
      },
      {
        id: 'forfeit',
        shows: 'End game for everyone?',
        name: 'Forfeit question',
        note: 'Pressing X in a team match asks first.',
        state: () => team(),
        press: ['x'],
        words: 'dialog give up quit',
      },
      {
        id: 'pause',
        shows: 'Resume',
        name: 'Paused',
        note: 'Solo only. P, help, another tab or a turned phone stops the match.',
        words: 'stop wait resume',
        state: () => ({ ...solo(), paused: true }),
      },
      {
        id: 'teammate-left',
        shows: 'left',
        name: 'Teammate left',
        note: 'A notice that fades after a few seconds.',
        state: () => team(),
        after: (state) => {
          const players = { ...state.players }
          delete players[others(state)[1].id]
          return { ...state, players }
        },
      },
      {
        id: 'seat-reserved',
        shows: 'P2',
        name: 'Teammate cut off',
        note: 'Their seat is kept for 80 seconds, with a clock.',
        words: 'disconnected reserved',
        state: () => {
          const state = team()
          others(state)[0].rejoinUntil = Date.now() + 80_000
          return state
        },
      },
      {
        id: 'server-warning',
        shows: 'Slow down',
        name: 'Server warning',
        note: 'The server refused something, here too many messages.',
        state: solo,
        error: 'rate_limited: Too many messages, slow down',
        words: 'toast error',
      },
    ],
  },
  {
    title: 'Moments in a match',
    list: [
      {
        id: 'wave-title',
        terminalShows: 'HUNTING SEASON',
        shows: 'SCORE:',
        name: 'Wave title',
        note: 'Every wave opens with its name and one line of advice.',
        words: 'card intro',
        state: () => title(5, 1),
      },
      {
        id: 'chapter-title',
        terminalShows: 'FLAGSHIP',
        shows: 'SCORE:',
        name: 'Wave title, the Flagship',
        note: 'Wave 8, the last of a chapter.',
        words: 'card boss',
        state: () => title(8, 4),
      },
      {
        id: 'wave-cleared',
        shows: 'SCORE:',
        name: 'Wave cleared',
        note: 'Up for a second and a half, with any award the team earned.',
        words: 'award',
        state: () => cleared(3, 2),
      },
      {
        id: 'chapter-cleared',
        shows: 'SCORE:',
        name: 'Chapter cleared',
        note: 'After the Flagship goes down.',
        words: 'award boss',
        state: () => cleared(8, 4),
      },
      {
        id: 'respawning',
        shows: 'SCORE:',
        name: 'Waiting for a new ship',
        note: 'Your ship was hit. A tag shows where the next one lands, and when.',
        words: 'respawn dead died',
        state: () => {
          const state = solo()
          return out(state, 1, { lives: 2, respawnAtTick: state.tick + 60 })
        },
      },
      {
        id: 'captured',
        shows: 'FREE P2',
        name: 'Teammate captured',
        note: 'Their ship hangs under the captor until someone shoots it free.',
        words: 'abduction rescue tractor beam',
        state: captured,
      },
      {
        id: 'last-stand',
        shows: 'LAST STAND',
        name: 'Last stand',
        note: 'You are the only one left on a team of four.',
        words: 'alone survivor',
        state: () => {
          const state = team()
          if (state.chapter) delete state.chapter.notice
          for (const slot of [2, 3, 4]) out(state, slot, { lives: 0, respawnAtTick: null })
          return out(state, 1, { alive: true, lives: 1 })
        },
      },
      {
        id: 'phone-match',
        browserOnly: 'There is no terminal game on a phone.',
        shows: 'SCORE:',
        name: 'Match on a phone',
        note: 'The same board between two sets of touch buttons.',
        device: 'sideways',
        words: 'mobile touch',
        state: () => team(),
      },
    ],
  },
  {
    title: 'After a match',
    list: [
      {
        id: 'results-solo',
        shows: 'GAME OVER',
        name: 'Game over, solo',
        note: 'Your score and what stood out.',
        state: () => results(1),
        words: 'score',
      },
      {
        id: 'results-landed',
        shows: 'GAME OVER',
        name: 'Game over, aliens landed',
        note: 'One landing ends the run, even with ships left. The screen says so.',
        state: () => landed(),
        words: 'invasion invaded score',
      },
      {
        id: 'results-team',
        shows: 'GAME OVER',
        name: 'Game over, team',
        note: 'Ranked by hits, with team accuracy.',
        state: () => results(4),
        words: 'score leaderboard',
      },
      {
        id: 'results-vote',
        shows: 'GAME OVER',
        name: 'Rematch vote',
        note: 'Two of four want to play again, you among them.',
        state: () => results(4, { readyPlayerIds: [ME, 'bot-3'] }),
      },
      {
        id: 'results-victory',
        shows: 'VICTORY',
        name: 'Victory (never seen in play)',
        note: 'Built for winning a match, but the game has no win yet.',
        state: () => results(1, { result: 'victory' }),
      },
    ],
  },
  {
    title: 'When something goes wrong',
    list: [
      {
        id: 'reconnecting',
        shows: 'Reconnecting',
        name: 'Connection lost',
        note: 'The link dropped and the game is trying again.',
        state: solo,
        trouble: 'lost',
      },
      {
        id: 'gave-up',
        shows: 'Connection lost',
        name: 'Could not reconnect',
        note: 'After five tries, about half a minute.',
        state: solo,
        trouble: 'gone',
      },
      {
        id: 'room-full',
        shows: 'room is full',
        name: 'Room is full',
        note: 'A fifth player opened the link.',
        error: 'room_full: Room is full',
      },
      {
        id: 'crash',
        browserOnly: 'The terminal shows the raw error instead.',
        shows: 'wrong',
        name: 'Something broke',
        note: 'A fault in the game itself.',
        trouble: 'crash',
        state: solo,
        words: 'error bug',
      },
      {
        id: 'rotate',
        browserOnly: 'There is no terminal game on a phone.',
        shows: 'Rotate your device',
        name: 'Rotate your phone',
        note: 'A phone held upright, when a match starts.',
        device: 'upright',
        path: '/solo',
      },
      {
        id: 'too-narrow',
        terminalShows: 'Too Small',
        shows: 'wide',
        name: 'Window too narrow',
        note: 'A computer window under 600 pixels wide.',
        device: 'narrow',
        path: '/',
      },
    ],
  },
]

export const ALL_SCREENS = SCREENS.flatMap((group) => group.list)
export const screenById = (id: string) => ALL_SCREENS.find((s) => s.id === id)
