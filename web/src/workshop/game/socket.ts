// Stands in for the network. The game opens a WebSocket as usual and gets a
// room in the same window, with as much delay as the workshop asks for.
import type { ServerMessage } from '../../../../shared/protocol'
import { type GameState, LEAVE_CLOSE_CODE } from '../../../../shared/types'
import type { GameScreen } from './screens'
import type { Moment } from './moment'
import { LocalRoom, lobby, newMatch } from './room'
import type { Knobs, Plan } from './talk'

export const knobs: Knobs = {
  look: 'cel',
  calm: false,
  speed: 1,
  lag: 0,
  wobble: 0,
  boxes: false,
  names: false,
  autopilot: false,
  sound: false,
  endless: false,
  repeat: false,
  wave: 1,
  skill: 'competent',
}
/** What the player's screen has been told, which is behind the room when there is a delay. */
interface Seen {
  before?: GameState
  state: GameState
  at: number
}
export const live: { room?: LocalRoom; seen?: Seen } = {}

/** Messages arrive in order, however uneven the connection. */
function line(deliver: (data: string) => void) {
  let last = 0
  const queue: string[] = []
  const timers = new Set<ReturnType<typeof setTimeout>>()
  return {
    send(data: string) {
      const now = performance.now()
      const delay = (knobs.lag / 2) * (1 + knobs.wobble * (Math.random() * 2 - 1) * 2)
      last = Math.max(last, now + Math.max(0, delay))
      queue.push(data)
      const timer = setTimeout(() => {
        timers.delete(timer)
        // Two timers can fire out of turn. The queue can't.
        deliver(queue.shift()!)
      }, last - now)
      timers.add(timer)
    },
    cut() {
      for (const timer of timers) clearTimeout(timer)
      queue.length = 0
    },
  }
}

export function localSocket(plan: Plan, screen: GameScreen | undefined, moment?: () => Moment | undefined) {
  let opened = 0

  return class LocalSocket {
    static readonly CONNECTING = 0
    static readonly OPEN = 1
    static readonly CLOSING = 2
    static readonly CLOSED = 3
    readyState = 0
    onopen?: () => void
    onmessage?: (event: { data: string }) => void
    onclose?: (() => void) | null
    onerror?: () => void
    private readonly room: LocalRoom
    private readonly up = line((data) => this.room.hear(JSON.parse(data)))
    private readonly down = line((data) => {
      if (data.startsWith('{"type":"sync"')) {
        live.seen = { before: live.seen?.state, state: JSON.parse(data).state, at: performance.now() }
      }
      this.onmessage?.({ data })
    })

    constructor() {
      const visit = ++opened
      const first = visit === 1
      const { trouble } = screen ?? {}
      const send = (message: ServerMessage) => this.down.send(JSON.stringify(message))
      const state =
        first && screen?.state
          ? screen.state()
          : first && plan.match
            ? newMatch(plan.match)
            : lobby(plan.match?.crew ?? 1)
      this.room = new LocalRoom(state, plan.match, send)
      live.room = this.room
      const again = first && moment?.()
      if (again) this.room.open(again)
      if (trouble === 'silent') return

      setTimeout(() => {
        if ((trouble === 'lost' || trouble === 'gone') && !first) {
          // Still no network. One failed attempt is enough to look at, unless we want them all.
          if (trouble === 'gone') this.close()
          return
        }
        this.readyState = 1
        this.onopen?.()
        if (screen?.error && !screen.state) send(refusal(screen.error))
        if (!first || !screen?.state) return
        // The second copy gives the game a "before", as in a real match.
        setTimeout(() => {
          if (screen.trouble === 'crash') {
            send({ type: 'sync', state: { ...state, players: null as never } })
            return
          }
          send({ type: 'sync', state: screen.after?.(state) ?? state })
          if (screen.error) send(refusal(screen.error))
          if (trouble === 'lost' || trouble === 'gone') setTimeout(() => this.close(), 60)
        }, 60)
      })
    }

    send(data: string) {
      if (this.readyState !== 1) return
      const { type } = JSON.parse(data)
      if (type === 'ping') this.down.send('{"type":"pong"}')
      // A room that refuses you never lets you in.
      else if (!(screen?.error && !screen.state)) this.up.send(data)
    }

    close(code?: number) {
      if (this.readyState === 3) return
      this.readyState = 3
      this.up.cut()
      this.down.cut()
      this.room.close()
      if (code !== LEAVE_CLOSE_CODE) this.onclose?.()
      if (live.room === this.room && code === LEAVE_CLOSE_CODE) live.room = live.seen = undefined
    }
  }
}

function refusal(text: string): ServerMessage {
  const [code, message] = text.split(': ')
  return { type: 'error', code: code as never, message }
}
