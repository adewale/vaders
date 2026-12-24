// Plays one trick of the Feel room, with it or without it, and says what happened.
import { createKillStreak } from '../../../../client-core/src/audio/killStreak'
import { FEEL } from '../../../../shared/feel'
import { type GameState, LAYOUT } from '../../../../shared/types'
import { resetEffects, shakeNow } from '../../renderer/canvasRenderer'
import { ME, newMatch } from './room'
import { knobs, live } from './socket'
import { type Beat, drop, type Finger, stage, trickById, TRICKS } from './tricks'

const SEED = 7
const SHOWN_MS = FEEL.shotShownMs

type Hold = (key: string, down: boolean) => void

/** `hold` presses a key of the game, or lets it go. */
export function createScene(hold: Hold) {
  const fingers = new Set<Finger>()
  /** Keys a new ship ignores until they are pressed again. */
  const stale = new Set<Finger>()
  let playing = ''
  /** The player has the keys, whatever the page has said so far. */
  let taken = false
  let at = 0
  let tapped = false
  let before: GameState | undefined
  let streak = createKillStreak()
  const picture = watchShots()

  const without = (id: string) => !!knobs.feel?.without && knobs.feel.trick === id

  /** What the game gets to hear of the fingers. */
  function pass() {
    const heard = (key: Finger) => fingers.has(key) && !stale.has(key)
    const cancel = without('newest-key') && heard('ArrowLeft') && heard('ArrowRight')
    // The order matters: the newest key has to arrive last.
    for (const key of ['ArrowLeft', 'ArrowRight'] as const) if (!heard(key) || cancel) hold(key, false)
    if (!cancel) for (const key of fingers) if (key !== ' ' && heard(key)) hold(key, true)
    if (!fingers.has(' ')) hold(' ', false)
  }

  function finger(key: Finger, down: boolean) {
    if (down === fingers.has(key)) return
    stale.delete(key)
    if (down) fingers.add(key)
    else fingers.delete(key)
    if (key === ' ' && down) {
      tapped = true
      picture.pressed()
      hold(' ', true)
      if (without('hold-to-fire')) hold(' ', false)
    }
    pass()
  }

  /** A key from the player, who takes over from the demo by pressing one. */
  function take(key: Finger, down: boolean) {
    if (knobs.feel?.demo && !taken) {
      if (!down) return
      begin()
      taken = true
      if (key === ' ' && live.room) live.room.deafUntil = 0
    }
    finger(key, down)
  }

  /** The numbers this side plays with. Every trick but the one on show is as the game has it. */
  function tune() {
    const { room } = live
    const { feel } = knobs
    if (!feel) return
    for (const { number } of TRICKS) number?.set(number.game, room?.state)
    const { number } = trickById(feel.trick)
    number?.set(
      feel.without ? (number.without ?? feel.amount ?? number.game) : (feel.amount ?? number.game),
      room?.state,
    )
    const slow = knobs.speed || 0.25
    const delay = feel.trick === 'instant-shot' ? (feel.amount ?? number?.game ?? 0) : 0
    // Slow motion slows the network too, or the wait would look shorter than it is.
    knobs.lag = delay / slow
    FEEL.shotShownMs = without('instant-shot') ? 0 : SHOWN_MS / slow
  }

  function begin() {
    const { room } = live
    if (!room || !knobs.feel) return
    for (const key of [...fingers]) finger(key, false)
    stale.clear()
    taken = false
    const trick = trickById(knobs.feel.trick)
    at = 0
    before = undefined
    streak = createKillStreak()
    resetEffects()
    // A jump in time tells the game that this is a new match, not the next moment of the last.
    room.restage(stage(newMatch({ wave: 1, crew: 1, from: 'start' }, SEED), trick, room.state.tick + 60))
    tune()
  }

  function beat(): Beat | undefined {
    const { room } = live
    const { feel } = knobs
    if (!room || !feel) return
    const trick = trickById(feel.trick)
    const now = `${feel.trick} ${feel.turn}`
    const demo = feel.demo && !taken
    if (now !== playing) {
      playing = now
      begin()
    } else if (at >= trick.lap) {
      if (demo) begin()
      else at = 0
    }
    const way = demo ? undefined : Number(fingers.has('ArrowRight')) - Number(fingers.has('ArrowLeft'))
    drop(room.state, trick, at, way)
    if (demo) {
      for (const [tick, key, down] of trick.fingers) if (tick === at) finger(key, down)
    }
    return { ...look(room.state), at: at++ }
  }

  /** What changed since the tick before. */
  function look(state: GameState): Omit<Beat, 'at'> {
    const me = state.players[ME]
    const was = before?.players[ME]
    if (was && !was.alive && me.alive && without('held-through')) {
      for (const key of fingers) if (key !== ' ') stale.add(key)
      pass()
    }
    const shake = shakeNow()
    const seen: Omit<Beat, 'at'> = {
      left: fingers.has('ArrowLeft'),
      right: fingers.has('ArrowRight'),
      fire: fingers.has(' '),
      tapped,
      x: me.alive ? me.x : undefined,
      shield: (me.invulnerableUntilTick ?? 0) > state.tick,
      shots: was ? (me.shots ?? 0) - (was.shots ?? 0) : 0,
      lost: was?.alive && !me.alive ? 1 : 0,
      streak: streak.next(before ?? null, state, ME),
      near: state.entities.some((e) => e.kind === 'bullet' && e.dy === 1 && e.y === LAYOUT.PLAYER_Y - 1),
      shake: shake.ticks > 0 ? (shake.intensity * (shake.ticks + 1)) / FEEL.shakeTicks : 0,
      shown: picture.took(),
    }
    tapped = false
    before = state
    return seen
  }

  const flying = () => !!knobs.feel && (taken || !knobs.feel.demo)
  return { beat, take, tune, flying }
}

/**
 * Times a press to the first picture of its flash, by looking at the game's own
 * pixels just above the ship. No other measure is sure to match what is seen.
 */
function watchShots() {
  const small = document.createElement('canvas')
  small.width = small.height = 8
  const ctx = small.getContext('2d', { willReadFrequently: true })!
  let took: number | undefined
  let watch = 0

  function light() {
    const board = document.querySelector<HTMLCanvasElement>('[data-testid="game-canvas"]')
    const { seen } = live
    if (!board || !seen) return 0
    const [cell, row] = [board.width / seen.state.config.width, board.height / seen.state.config.height]
    const x = seen.state.players[ME].x
    ctx.drawImage(board, x * cell, (LAYOUT.PLAYER_Y - 2) * row, cell, 2 * row, 0, 0, 8, 8)
    const { data } = ctx.getImageData(0, 0, 8, 8)
    let sum = 0
    for (let i = 0; i < data.length; i += 4) sum += data[i] + data[i + 1] + data[i + 2]
    return sum / (64 * 765)
  }

  return {
    pressed() {
      if (knobs.feel?.trick !== 'instant-shot') return
      cancelAnimationFrame(watch)
      const start = performance.now()
      const dark = light()
      const look = () => {
        const wait = performance.now() - start
        if (light() - dark > 0.05) took = wait * (knobs.speed || 0.25)
        else if (wait < 2000) watch = requestAnimationFrame(look)
      }
      watch = requestAnimationFrame(look)
    },
    took() {
      const now = took
      took = undefined
      return now
    },
  }
}
