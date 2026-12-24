// The real game, in a frame, playing against a room in the same window.
import '../../touch.css'
import '../../cel.css'
import { createRoot } from 'react-dom/client'
import { compactSync, packSync } from '../../../../shared/sync'
import { DEFAULT_CONFIG, DEFAULT_DIFFICULTY, type GameState, LAYOUT } from '../../../../shared/types'
import { chapterWave, fleetRush } from '../../../../shared/chapter'
import { getScaledConfig } from '../../../../worker/src/game/scaling'
import page from '../../../index.html?raw'
import { drawnState } from '../../renderer/canvasRenderer'
import { frameAt } from '../../router'
import { drawBoxes, gliding } from './boxes'
import { ME, running } from './room'
import { createScene } from './scene'
import { DEVICES, screenById } from './screens'
import { knobs, live, localSocket } from './socket'
import { type Finger, trickById } from './tricks'
import { type FromFrame, planFromHash, type ToFrame } from './talk'

const plan = planFromHash(location.hash)
const screen = plan.screen ? screenById(plan.screen) : undefined
const tell = (message: FromFrame) => window.parent.postMessage(message, '*')

// ─── A Room Instead of the Network ───────────────────────────────────────────

window.WebSocket = localSocket(plan, screen) as never
const download = window.fetch.bind(window)
window.fetch = async (input, init) => {
  const path = new URL(input instanceof Request ? input.url : input, location.href).pathname
  if (!/\/(room|matchmake)$/.test(path)) return download(input, init)
  if (screen?.trouble === 'busy') return new Response(null, { status: 503 })
  return Response.json({ roomCode: 'VADERS' })
}

// ─── A Device Instead of This One ────────────────────────────────────────────

const { touch } = DEVICES[plan.device]
Object.assign(knobs, { look: plan.look, calm: plan.calm })
const media = window.matchMedia.bind(window)
const CALM = 'prefers-reduced-motion: reduce'
const watching = new Set<() => void>()
window.matchMedia = (query) => {
  if (/pointer: coarse|hover: none/.test(query)) {
    return { matches: touch, media: query, addEventListener() {}, removeEventListener() {} } as never
  }
  const real = media(query)
  if (!query.includes(CALM)) return real
  return {
    get matches() {
      return knobs.calm || real.matches
    },
    media: query,
    addEventListener: (_: string, act: () => void) => void watching.add(act),
    removeEventListener: (_: string, act: () => void) => void watching.delete(act),
  } as never
}
const written = new Map<CSSMediaRule, string>()
/** Style sheets ask the browser, not us, so rewrite what they ask. */
function calmStyles() {
  for (const sheet of document.styleSheets) {
    try {
      for (const rule of sheet.cssRules) {
        if (rule instanceof CSSMediaRule && rule.media.mediaText.includes('prefers-reduced-motion')) {
          if (!written.has(rule)) written.set(rule, rule.media.mediaText)
        }
      }
    } catch {
      // A font sheet from another site can't be read, and has no motion in it.
    }
  }
  for (const [rule, text] of written) {
    rule.media.mediaText = !knobs.calm ? text : text.includes('no-preference') ? 'not all' : 'all'
  }
}

// The style and name chosen here must not follow anyone into the real game.
const STYLE = 'vaders.artStyle'
const kept = new Map([[STYLE, plan.look as string]])
for (const store of ['localStorage', 'sessionStorage'] as const) {
  Object.defineProperty(window, store, {
    value: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    },
  })
}

// The game's own page styles, so a change to them shows here too.
document.head.insertAdjacentHTML('beforeend', page.match(/<style>[\s\S]*?<\/style>/)?.[0] ?? '')
// Most of the keys in the hints do nothing in a scene.
if (plan.feel) document.head.insertAdjacentHTML('beforeend', '<style>.key-hints { visibility: hidden }</style>')

// Silent until the workshop's own Sound box is ticked.
const Speakers = window.AudioContext
const speakers = new Set<AudioContext>()
window.AudioContext = class extends Speakers {
  constructor() {
    super()
    speakers.add(this)
    if (!knobs.sound) void super.suspend()
  }
  override resume() {
    return knobs.sound ? super.resume() : Promise.resolve()
  }
}
function listen() {
  for (const speaker of speakers) void (knobs.sound ? speaker.resume() : speaker.suspend())
  // The game loads its sounds on the first key. Muting twice changes nothing else.
  if (knobs.sound) for (const key of ['m', 'm']) press(key)
}

// ─── Hands on the Keys ───────────────────────────────────────────────────────

const press = (key: string, type: 'keydown' | 'keyup' = 'keydown') =>
  window.dispatchEvent(new KeyboardEvent(type, { key, bubbles: true }))
const held = new Set<string>()
function hold(key: string, down: boolean) {
  if (down === held.has(key)) return
  if (down) held.add(key)
  else held.delete(key)
  press(key, down ? 'keydown' : 'keyup')
}
function letGo() {
  for (const key of held) hold(key, false)
}
// The autopilot presses real keys, so its shots sound and its ship glides as yours would.
function fly() {
  const wish = knobs.autopilot ? live.room?.autopilot() : undefined
  if (!wish) return letGo()
  hold('ArrowLeft', wish.input.left)
  hold('ArrowRight', wish.input.right)
  if (wish.shoot) press(' ')
}
function takeOver() {
  if (!knobs.autopilot) return
  knobs.autopilot = false
  letGo()
  tell({ tookOver: true })
}
const FLYING = /^(Arrow(Left|Right)| )$/
window.addEventListener(
  'keydown',
  (e) => {
    if (!e.isTrusted) return
    if (FLYING.test(e.key)) takeOver()
    if (!screen && !e.repeat && e.key === 'p') tell({ pressed: 'pause' })
    if (!screen && e.key === '.') tell({ pressed: 'step' })
    if (e.key === 'Escape') tell({ pressed: 'escape' })
  },
  true,
)
window.addEventListener(
  'pointerdown',
  (e) => {
    if (e.isTrusted && (e.target as Element).closest?.('[data-action]')) takeOver()
  },
  true,
)

// ─── A Scene from the Feel Room ──────────────────────────────────────────────

const scene = createScene(hold)
function beat() {
  const { room } = live
  if (!room || !running(room.state)) return
  aim()
  const now = scene.beat()
  // A key has to reach the room before the tick it was pressed in.
  setTimeout(() => {
    // Step by step, the game's own timers must not run ahead of the room.
    room.tick(knobs.speed || 0.25)
    if (now) tell({ beat: now })
  })
}
let focus = ''
/** Where the page should look closer, and how low it may. The board moves with the style. */
function aim() {
  const board = document.querySelector('[data-testid="game-canvas"]')
  if (!board || !knobs.feel) return
  const at = board.getBoundingClientRect()
  const { width, height } = DEFAULT_CONFIG
  const trick = trickById(knobs.feel.trick)
  const eye = scene.flying() ? live.room?.state.players[ME].x : (trick.eye ?? trick.x)
  const x = at.left + (((eye ?? width / 2) + 0.5) / width) * at.width
  const y = at.top + (LAYOUT.PLAYER_Y / height) * at.height
  if (focus === `${x} ${y}`) return
  focus = `${x} ${y}`
  tell({ focus: [x, y, at.bottom] })
}

// ─── The Clock ───────────────────────────────────────────────────────────────

let ticks = 0
// How smoothly the game draws, over the last second.
const drawn: number[] = []
requestAnimationFrame(function watch(now) {
  drawn.push(now)
  while (now - drawn[0] > 1000) drawn.shift()
  requestAnimationFrame(watch)
})
const slowest = () => Math.round(Math.max(0, ...drawn.slice(1).map((t, i) => t - drawn[i])))

// The room here sends more than the real one, so weigh what that would send.
let weight = 0
const weigh = (state: GameState) => {
  if (ticks % 15 === 0 || !weight) weight = JSON.stringify(packSync(compactSync(state))).length
  return Math.round((weight * 1000) / DEFAULT_CONFIG.tickIntervalMs)
}

function report() {
  const pace = { frames: drawn.length, wait: slowest(), ticks, lost: live.room?.lost ?? 0 }
  const state = live.room?.state
  if (!state) {
    return tell({ report: { status: 'menu', wave: 0, aliens: 0, shots: 0, lives: 0, score: 0, data: 0, ...pace } })
  }
  const { length: crew } = Object.keys(state.players)
  const scaled = getScaledConfig(crew, state.wave, DEFAULT_DIFFICULTY, crew === 1, fleetRush(state))
  tell({
    report: {
      status: state.status,
      // The rules move on to the next wave as soon as one is cleared. The screen hasn't yet.
      wave: state.status === 'wipe_exit' ? state.wave - 1 : state.wave,
      aliens: state.entities.filter((e) => e.kind === 'alien').length,
      march: state.status === 'playing' && chapterWave(state.wave) !== 6 ? scaled.alienMoveIntervalTicks : undefined,
      shots: state.entities.filter((e) => e.kind === 'bullet' && e.dy === 1).length,
      lives: state.players[ME]?.lives ?? 0,
      score: state.score,
      data: running(state) ? weigh(state) : 0,
      ...pace,
    },
  })
}
function tick() {
  const { room } = live
  if (!room || !running(room.state)) return
  fly()
  room.tick(knobs.speed || 1)
  ticks++
  report()
}
if (!screen && !plan.feel) {
  let due = performance.now()
  const beat = () => {
    if (knobs.speed) tick()
    const wait = DEFAULT_CONFIG.tickIntervalMs / (knobs.speed || 1)
    const now = performance.now()
    due = Math.max(due + wait, now)
    setTimeout(beat, Math.min(due - now, wait))
  }
  beat()
  setInterval(report, 400)
}

const overlay = document.createElement('canvas')
overlay.id = 'boxes'
overlay.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:9'
function paintBoxes() {
  if (!knobs.boxes) return overlay.remove()
  if (!overlay.isConnected) document.body.append(overlay)
  const drawn = drawnState()
  drawBoxes(overlay, drawn && gliding(drawn.prevState, drawn.state, drawn.lerpT), !!knobs.feel)
}
// Right after the game draws, so the boxes are never a picture behind.
const nextFrame = window.requestAnimationFrame.bind(window)
window.requestAnimationFrame = (draw) =>
  nextFrame((now) => {
    const was = drawnState()
    draw(now)
    if (knobs.boxes && drawnState() !== was) paintBoxes()
  })

window.addEventListener('message', ({ source, data }: MessageEvent<ToFrame>) => {
  if (source !== window.parent) return
  if ('knobs' in data) {
    const was = { ...knobs }
    Object.assign(knobs, data.knobs)
    if (knobs.feel) {
      scene.tune()
      aim()
    }
    const { look, calm, endless, repeat, wave, skill } = knobs
    if (live.room) live.room.match = { ...live.room.match, endless, repeat, wave, skill }
    if (was.autopilot && !knobs.autopilot) letGo()
    if (knobs.boxes !== was.boxes || look !== was.look) paintBoxes()
    if (knobs.sound !== was.sound) listen()
    if (look !== was.look) {
      kept.set(STYLE, look)
      window.dispatchEvent(new StorageEvent('storage', { key: STYLE }))
    }
    if (calm !== was.calm) {
      calmStyles()
      for (const act of watching) act()
    }
  }
  if ('step' in data) tick()
  if ('beat' in data) beat()
  if ('strike' in data) live.room?.strike(data.strike)
  if ('key' in data) {
    if (plan.feel && FLYING.test(data.key)) return scene.take(data.key as Finger, data.down)
    if (data.down && FLYING.test(data.key)) takeOver()
    press(data.key, data.down ? 'keydown' : 'keyup')
  }
})

// ─── Start ───────────────────────────────────────────────────────────────────

frameAt(screen?.path ?? '/room/VADERS')
if (screen?.trouble === 'gone') {
  // Half a minute of retries, without the wait.
  const later = window.setTimeout.bind(window)
  window.setTimeout = ((fn: () => void, ms = 0) => later(fn, ms >= 1000 ? 5 : ms)) as never
}
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))
/** Wait until something is on screen, for as long as a slow computer may need. */
async function until(shown: () => boolean, ms = 8000) {
  for (let waited = 0; waited < ms && !shown(); waited += 30) await pause(30)
  return shown()
}
const root = document.getElementById('root')!
function says(text: string) {
  const labels = [...document.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label'))
  return `${document.body.innerText} ${labels.join(' ')}`.toLowerCase().includes(text.toLowerCase())
}

void import('../../App').then(async ({ App }) => {
  createRoot(root).render(<App />)
  await until(() => root.childElementCount > 0)
  if (plan.calm) calmStyles()
  // A match is up once it has a board and has drawn on it.
  const inMatch = !screen || screen.state?.().status === 'playing'
  if (inMatch && !screen?.trouble) await until(() => !!root.querySelector('canvas'))
  await pause(80)
  let shown = !screen?.press && !screen?.shows
  // A key can come before the game listens for it.
  for (let i = 0; i < 6 && !shown; i++) {
    for (const key of screen?.press ?? []) press(key)
    shown = await until(() => says(screen?.shows ?? ''), screen?.press ? 600 : 8000)
    if (!screen?.press) break
  }
  if (screen?.hold && plan.look === 'cel') {
    setTimeout(() => {
      for (const motion of document.getAnimations()) motion.pause()
    }, screen.hold)
  }
  tell({ ready: true, shown })
})
