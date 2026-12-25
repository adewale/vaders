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
import { board, clean, drawBoxes, gliding } from './boxes'
import { type Moment, readMoment, writeMoment } from './moment'
import { matchParts, onTop, type Part, partAt, ranks, screenParts } from './parts'
import { drawMarks, drawPlate, drawSpotlight, type Mark } from './tags'
import { ME, running } from './room'
import { createScene } from './scene'
import { DEVICES, screenById } from './screens'
import { knobs, live, localSocket } from './socket'
import { slug } from '../slug'
import { type Finger, trickById } from './tricks'
import { type FromFrame, type Names, planFromHash, type ToFrame } from './talk'

const plan = planFromHash(location.hash)
const screen = plan.screen ? screenById(plan.screen) : undefined
const root = document.getElementById('root')!
const tell = (message: FromFrame) => window.parent.postMessage(message, '*')

// ─── A Room Instead of the Network ───────────────────────────────────────────

let again: Moment | undefined
window.WebSocket = localSocket(plan, screen, () => again) as never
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
  const wish = knobs.autopilot && !live.room?.script.length ? live.room?.autopilot() : undefined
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
  if (state.tick % 15 === 0 || !weight) weight = JSON.stringify(packSync(compactSync(state))).length
  return Math.round((weight * 1000) / DEFAULT_CONFIG.tickIntervalMs)
}

function report() {
  const { ticks = 0, lost = 0 } = live.room ?? {}
  const pace = { frames: drawn.length, wait: slowest(), ticks, lost }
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
  report()
  if (!knobs.speed) void share()
}

let opened = false
let shared = 0
/** Tell the page how a link can come back to this moment. */
async function share() {
  const moment = live.room?.moment()
  const turn = ++shared
  const text = moment && (await writeMoment(moment))
  if (text && turn === shared && !knobs.speed) tell({ moment: text })
}
if (!screen && !plan.feel) {
  let due = performance.now()
  const beat = () => {
    // A moment opened from a link runs up to itself, then stands still.
    if (opened && (knobs.speed || live.room?.script.length)) tick()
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
overlay.style.cssText =
  'position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;border:0;padding:0;background:none;pointer-events:none;z-index:9'
const MOMENT_AGO = 12
let parts: Part[] = []
let pageParts: Part[] = []
let dialog: Element | null = null
let pointer: [x: number, y: number] | undefined
function nameInMatch(state: GameState): { found: Part[]; marks: Mark[] } {
  const at = board(state)
  if (!at || onTop(root)) return { found: [], marks: [] }
  const seen = {
    before: live.room?.past.at(-MOMENT_AGO)?.state,
    look: knobs.look ?? plan.look,
    small: at.cell < 6, // As in `canvasRenderer.ts`, where a cell is 8 wide at full size.
  }
  const place = (x: number, y: number) => ({ x: at.left + x * at.cell, y: at.top + y * at.row })
  const { edges, strays } = ranks(state)
  const marks = edges.map(({ text, x, y }) => ({ text, ...place(x, y) }))
  const found = matchParts(state, seen).map(({ box: [x, y, w, h], ...part }) => {
    if (part.tag && (!part.ranked || strays.has(part.name))) {
      marks.push({ text: part.tag, ...place(x + w / 2, y + h + 0.55) })
    }
    const from = place(x, y)
    return { ...part, box: [from.x, from.y, w * at.cell, h * at.row] as Part['box'] }
  })
  return { found, marks }
}
const slugged = (part?: Part) => part && slug(part.name)
/** Nothing can be picked in a match that is running. There the clicks belong to the game. */
const picking = () => knobs.names && (!!screen || !knobs.speed)

let told = ''
/** What the page needs for its margins and its caption. */
function tellNames(pointed?: Part, marked?: Part) {
  const { innerWidth: w, innerHeight: h } = window
  const names: Names = {
    pointed: pointed?.name,
    marked: marked?.name,
    aside: screen
      ? parts
          .filter((part) => part.aside)
          .map(({ name, box }) => ({ name, box: [box[0] / w, box[1] / h, box[2] / w, box[3] / h] }))
      : [],
  }
  const now = JSON.stringify(names, (_, value) => (typeof value === 'number' ? Math.round(value * 1000) / 1000 : value))
  if (now === told) return
  told = now
  tell({ names })
}

const nextFrame = window.requestAnimationFrame.bind(window)
/** How dark it is around the thing in the light, and how dark it is getting. */
let depth = 0
let light: Part | undefined
let easing = false
function ease(to: number) {
  if (knobs.calm || Math.abs(to - depth) < 0.02) depth = to
  else depth += (to - depth) * 0.3
  if (depth === to || easing) return
  easing = true
  nextFrame(() => {
    easing = false
    paintOver()
  })
}

/** Between two aliens of a fleet, whichever is closer. */
function nearby(x: number, y: number): Part | undefined {
  let [best, least]: [Part | undefined, number] = [undefined, 1]
  for (const part of parts) {
    if (!part.ranked) continue
    const [left, top, w, h] = part.box
    const away = Math.max(Math.abs(x - left - w / 2) / (w * 0.75), Math.abs(y - top - h / 2) / h)
    if (away < least) [best, least] = [part, away]
  }
  return best
}
/** The light stays on while the mouse crosses a gap, so the picture never flashes. */
const LINGER = 260
let last: { id: string; at: number } | undefined
function steady(part?: Part) {
  const [, , w, h] = part?.box ?? [0, 0, 0, 0]
  const sky = w * h > window.innerWidth * window.innerHeight * 0.85
  const now = performance.now()
  if (part && !sky) last = { id: slugged(part)!, at: now }
  else if (last && now - last.at < LINGER) return last.id
  return slugged(part)
}

function paintOver() {
  if (!knobs.boxes && !knobs.names && !knobs.mark) return overlay.remove()
  if (!overlay.isConnected) {
    document.body.append(overlay)
    overlay.showPopover()
  }
  const ctx = clean(overlay)
  if (!ctx) return
  const drawn = drawnState()
  const inMatch = !!document.querySelector('[data-testid="game-canvas"]')
  const state = inMatch && drawn ? gliding(drawn.prevState, drawn.state, drawn.lerpT) : undefined
  if (state && knobs.boxes) drawBoxes(ctx, state, !!knobs.feel)
  if (!knobs.names && !knobs.mark) return
  const { found, marks } = state ? nameInMatch(state) : { found: [], marks: [] }
  // What the page draws lies over the match.
  parts = [...found, ...pageParts]
  const over = picking() ? (pointer ? steady(partAt(parts, ...pointer) ?? nearby(...pointer)) : knobs.point) : undefined
  const find = (id?: string) => (id ? parts.find((part) => slugged(part) === id) : undefined)
  const [pointed, marked] = [find(over), find(knobs.mark)]
  const scale = knobs.scale || 1
  const lit = pointed ?? marked
  // A running match needs all of its light.
  const dim = !!lit && (!!screen || !knobs.speed)
  if (dim) light = lit
  ease(dim ? (lit === marked ? 0.68 : 0.36) : 0)
  if (light && depth) drawSpotlight(ctx, light, scale, depth)
  if (knobs.names) drawMarks(ctx, marks, scale, dim)
  if (lit && !(knobs.margins && lit.aside) && !(knobs.quiet && !pointer)) drawPlate(ctx, lit, scale, lit === marked)
  tellNames(pointed, marked)
}
/** A page changes without telling anyone, and more slowly than a match. */
function lookAgain() {
  if (!knobs.names && !knobs.mark) return
  pageParts = screenParts(root)
  // The game's own dialogs open above everything else. This has to go above them.
  if (dialog !== onTop(root)) {
    dialog = onTop(root)
    overlay.remove()
  }
  document.documentElement.style.cursor = picking() ? 'pointer' : ''
  paintOver()
}
setInterval(lookAgain, 150)
overlay.popover = 'manual'

// While something can be picked, the game must not hear the mouse. A dialog would keep
// clicks from an element above it, so listen before anything else does.
for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'click'] as const) {
  window.addEventListener(
    type,
    (e) => {
      if (!picking() || !e.isTrusted) return
      e.stopImmediatePropagation()
      if (type !== 'click') return
      e.preventDefault()
      const { clientX, clientY } = e as MouseEvent
      const at = slugged(partAt(parts, clientX, clientY) ?? nearby(clientX, clientY))
      tell({ marked: at === knobs.mark ? undefined : at })
    },
    true,
  )
}
const pointAt = (to?: [number, number]) => {
  pointer = to
  if (picking()) paintOver()
}
window.addEventListener('pointermove', (e) => pointAt([e.clientX, e.clientY]), true)
document.documentElement.addEventListener('pointerleave', () => pointAt())
// Right after the game draws, so the boxes are never a picture behind.
window.requestAnimationFrame = (draw) =>
  nextFrame((now) => {
    const was = drawnState()
    draw(now)
    if ((knobs.boxes || knobs.names || knobs.mark) && drawnState() !== was) paintOver()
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
    if (live.room) {
      live.room.match = { ...live.room.match, endless, repeat, wave, skill }
      // Other rules would play the run-up another way.
      if (endless !== was.endless || skill !== was.skill) live.room.past = []
    }
    if (was.autopilot && !knobs.autopilot) letGo()
    paintOver()
    lookAgain()
    opened = true
    if (!screen && !plan.feel && !knobs.speed) void share()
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
  if ('strike' in data) {
    live.room?.strike(data.strike)
    if (!knobs.speed) void share()
  }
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
function says(text: string) {
  const labels = [...document.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label'))
  return `${document.body.innerText} ${labels.join(' ')}`.toLowerCase().includes(text.toLowerCase())
}

void import('../../App').then(async ({ App }) => {
  if (plan.moment) again = await readMoment(plan.moment)
  createRoot(root).render(<App />)
  await until(() => root.childElementCount > 0)
  if (plan.calm) calmStyles()
  // A match is up once it has a board and has drawn on it.
  const inMatch = !screen || screen.state?.().status === 'playing'
  if (inMatch && !screen?.trouble) await until(() => !!root.querySelector('canvas, .device-prompt'))
  await pause(80)
  let shown = !screen?.press && !screen?.shows
  // A key can come before the game listens for it.
  for (let i = 0; i < 6 && !shown; i++) {
    for (const key of screen?.press ?? []) press(key)
    // A window of the wrong shape says so instead.
    shown = await until(
      () => says(screen?.shows ?? '') || !!root.querySelector('.device-prompt'),
      screen?.press ? 600 : 8000,
    )
    if (!screen?.press) break
  }
  if (screen?.hold && plan.look === 'cel') {
    setTimeout(() => {
      for (const motion of document.getAnimations()) motion.pause()
    }, screen.hold)
  }
  tell({ ready: true, shown })
})
