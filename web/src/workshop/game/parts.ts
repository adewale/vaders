// A name for everything inside a game or a screen, and where it is, so a link can point to it.
import { LOCK_Y } from '../../../../client-core/src/animation/encounters'
import { clearCountdown } from '../../../../client-core/src/animation/waveTheme'
import { finalHitFrame } from '../../../../client-core/src/animation/finalHit'
import { chapterComplete, chapterWave, clearTitle, diveLock, waveTitle } from '../../../../shared/chapter'
import { type AlienEntity, type GameState, HITBOX, LAYOUT } from '../../../../shared/types'
import { isCannonShot } from '../../renderer/canvasRenderer'
import { slug } from '../slug'
import type { Look } from '../stage'

export type Box = [x: number, y: number, width: number, height: number]
export interface Part {
  name: string
  box: Box
  /** How far a slanted thing leans to either side of upright. Its box holds all of it. */
  lean?: number
  /** Its entry in the sprite sheet, which then has the same name. */
  of?: string
  /** Tells it from others of the same name. */
  key?: string
  /** An alien. Between two of them, the closer one counts. */
  ranked?: boolean
  /** Named in the margin of a screen. Anything else shows its name when it is pointed at. */
  aside?: boolean
}

// ─── In a Match ──────────────────────────────────────────────────────────────

export const capital = (word: string) => word[0].toUpperCase() + word.slice(1)
const SECTIONS = ['left wing tip', 'left wing', 'core', 'right wing', 'right wing tip']
const PAINTS = ['cyan', 'orange', 'magenta', 'lime']

export type Entry = Pick<Part, 'name' | 'of'>
function alienEntry({ role, type, col }: AlienEntity): Entry {
  if (role === 'wing' || role === 'core') return { name: `Flagship ${SECTIONS[col]}`, of: `flagship-${col}` }
  return { name: capital(role ?? type), of: `alien-${role ?? type}` }
}
const LOCKS: Entry[] = [
  { name: 'Landing marker, still aiming', of: 'lock-open' },
  { name: 'Landing marker, final', of: 'lock-closed' },
]
const BARRIERS = ['', 'nearly gone', 'two hits each', 'one hit each', 'undamaged']
function barrierEntry(healths: number[]): Entry {
  const [first] = healths
  const same = healths.every((h) => h === first)
  return same && first
    ? { name: `Barrier, ${BARRIERS[first]}`, of: `barrier-${first}` }
    : { name: 'Barrier, partly shot away', of: 'barrier-mixed' }
}
export const titled = (words: string) => words.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())

export function titleEntry(wave: number): Entry {
  const stage = chapterWave(wave)
  return { name: `Wave ${stage} title: ${titled(waveTitle(stage))}`, of: `title-${stage}` }
}
export const clearEntry = (wave: number): Entry =>
  chapterComplete(wave)
    ? { name: 'Chapter cleared', of: 'title-chapter' }
    : { name: 'Wave cleared', of: 'title-cleared' }

/** A part by the id it was picked with, or else the first of that name. */
export const partId = (part: Part) => part.key ?? slug(part.name)
export const findPart = (parts: Part[], id?: string) =>
  id ? (parts.find((part) => partId(part) === id) ?? parts.find((part) => slug(part.name) === id)) : undefined

const PIECES = {
  score: 'Score',
  wave: 'Wave number',
  lives: 'Lives',
  badge: 'Player badge',
  kills: 'Kills',
  team: 'Team score',
}
/** The score line, piece by piece, in the places `celHud.ts` and `canvasRenderer.ts` draw them. */
export function scoreLine(state: GameState, look: Look, small: boolean): Part[] {
  const crew = Object.values(state.players).sort((a, b) => a.slot - b.slot)
  const [cell, row] = [8, 16]
  // Here in the pixels those files use: the middle, half the width, the top and the bottom.
  const at = (piece: keyof typeof PIECES, x: number, reach: number, top: number, bottom: number, slot = 0): Part => ({
    name: PIECES[piece],
    of: `score-${piece}`,
    key: `${piece} ${slot}`,
    box: [(x - reach) / cell, top / row, (2 * reach) / cell, (bottom - top) / row],
  })
  const deep = look === 'cel' && !small ? 27 : 48
  const found: Part[] = [
    {
      ...at('score', 480, 480, 0, deep),
      name: `Score line, ${crew.length > 1 ? `${crew.length} players` : 'solo'}`,
      of: `score-${crew.length}`,
      key: 'line',
      aside: true,
    },
  ]
  if (look !== 'cel') {
    const step = 46
    found.push(
      at('score', 125, 118, 0, 42),
      at('wave', crew.length > 1 ? 340 : 480, 56, 0, 42),
      at('lives', 850, 104, 0, 42),
    )
    if (crew.length > 1) {
      crew.forEach((p, i) => {
        found.push(at('badge', 544 + (i + 0.4 - crew.length / 2) * step, 22, 0, 42, p.slot))
      })
    }
    return found
  }
  if (crew.length === 1) {
    const { slot } = crew[0]
    return [
      ...found,
      at('badge', small ? 52 : 40, 20, 0, deep),
      at('score', small ? 168 : 118, small ? 88 : 56, 0, deep),
      at('wave', 480, small ? 130 : 95, 0, deep),
      at('lives', small ? 856 : 880, small ? 70 : 45, 0, deep),
    ]
  }
  const middles = crew.length === 2 ? [100, 860] : small ? [88, 260, 700, 872] : [74, 226, 732, 884]
  crew.forEach(({ slot }, i) => {
    const x = middles[i]
    if (small) {
      found.push(at('kills', x + 8, 74, 0, 25, slot), at('lives', x - 24, 50, 25, 48, slot))
    } else found.push(at('kills', x - 20, 44, 0, deep, slot), at('lives', x + 49, 24, 0, deep, slot))
  })
  const spare = crew.length % 2 === 1
  if (spare) {
    found.push(at('wave', 480, small ? 130 : 95, 0, deep))
    found.push(small ? at('team', 872, 72, 0, 48) : at('team', 880, 74, 0, deep))
  } else if (small) found.push(at('wave', 480, 110, 0, 25), at('team', 487, 82, 25, 48))
  else found.push(at('wave', 392, 56, 0, deep), at('team', 542, 76, 0, deep))
  return found
}

/** A title across the middle of the board, as wide as its words. */
function bannerBox(text: string, look: Look, middle: number, reach: number): Box {
  const [cell, row] = [8, 16]
  // `drawCelTitle` paints a ribbon with torn ends behind the letters, at half its size here.
  const wide = look === 'cel' ? Math.min(1120, text.length * 75) / 2 + 281 : text.length * 34
  return [(480 - wide / 2) / cell, (middle - reach) / row, wide / cell, (2 * reach) / row]
}

export interface Seen {
  /** A moment ago, for what has just been destroyed. */
  before?: GameState
  look?: Look
  /** Whether the score line is in its larger size. */
  small?: boolean
}
export function matchParts(state: GameState, { before, look = 'cel', small = false }: Seen = {}): Part[] {
  const found: Part[] = []
  const { width } = state.config
  const { ALIEN_HEIGHT: high, ALIEN_WIDTH: wide, PLAYER_Y: ground } = LAYOUT
  const crew = Object.values(state.players)
  // The terminal has a score line of its own.
  if (look !== 'terminal') {
    if (state.status === 'wipe_hold') {
      // Nothing else is drawn until the title has gone.
      const box = look === 'cel' ? bannerBox(waveTitle(state.wave), look, 288, 112) : undefined
      return [{ ...titleEntry(state.wave), box: box ?? [width / 6, 9, (width * 2) / 3, 16], aside: true }]
    }
    found.push(...scoreLine(state, look, small))
    if (clearCountdown(state) !== null) {
      const box = bannerBox(clearTitle(state.wave), look, look === 'cel' ? 270 : 288, look === 'cel' ? 62 : 34)
      found.push({ ...clearEntry(state.wave), box, aside: true })
    }
  }

  const here = new Set(state.entities.map((e) => ('alive' in e && !e.alive ? '' : e.id)))
  for (const e of state.entities) {
    if (e.kind === 'alien' && e.alive) {
      found.push({ ...alienEntry(e), key: e.id, box: [e.x, e.y, wide, high], ranked: true })
      const lock = diveLock(e, state.tick)
      if (lock) {
        const entry = LOCKS[Number(lock.committed)]
        found.push({ ...entry, key: `lock ${e.id}`, box: [lock.x, LOCK_Y, wide, 1], aside: true })
      }
      if (e.flight?.phase === 'warning') {
        found.push({
          name: 'Dive warning',
          of: 'dive-warning',
          key: `warning ${e.id}`,
          box: [e.x, e.y + high, wide, 1],
          aside: true,
        })
      }
      if (e.beamUntil != null) {
        const long = ground + 2 - e.y - high
        found.push({
          name: 'Tractor beam',
          of: 'tractor-beam',
          key: `beam ${e.id}`,
          box: [e.x, e.y + high, wide, long],
          aside: true,
        })
      }
      if (e.captive != null) {
        found.push({
          name: 'Captured ship',
          of: 'captive',
          key: `captive ${e.id}`,
          box: [e.x, e.y + high, wide, high],
          aside: true,
        })
      }
    } else if (e.kind === 'ufo' && e.alive) {
      const box: Box = [e.x, e.y, HITBOX.UFO_WIDTH, high]
      found.push({ name: 'Mystery saucer', of: 'alien-saucer', key: e.id, box, aside: true })
    } else if (e.kind === 'barrier') {
      const [w, h] = [HITBOX.BARRIER_SEGMENT_WIDTH, HITBOX.BARRIER_SEGMENT_HEIGHT]
      if (e.segments.every((s) => !s.health)) continue
      const across = Math.max(...e.segments.map((s) => s.offsetX)) + 1
      const entry = barrierEntry(e.segments.map((s) => s.health))
      found.push({ ...entry, key: e.id, box: [e.x, LAYOUT.BARRIER_Y, across * w, 2 * h] })
    } else if (e.kind === 'bullet') {
      const heavy = look === 'cel' && isCannonShot(e, state.wave)
      found.push({
        ...(e.dy < 0
          ? { name: 'Player shots', of: 'shot-players' }
          : heavy
            ? { name: 'Flagship cannon shot', of: 'shot-flagship' }
            : { name: 'Alien shot', of: 'shot-alien' }),
        key: e.id,
        // One cell is hard to hit with a finger or a mouse.
        box: [e.x - 0.75, e.y - 0.25, 2.5, 1.5],
      })
    }
  }
  if (state.finalHit && finalHitFrame(state, false)) {
    const { x, y, id } = state.finalHit
    found.push({ name: 'Last alien', of: 'blast-final', key: `blast ${id}`, box: [x, y, wide, high] })
  }
  for (const e of before?.entities ?? []) {
    if (here.has(e.id) || !('alive' in e) || !e.alive) continue
    if (state.finalHit && (e.kind === 'ufo' || e.id === state.finalHit.id)) continue
    // A saucer that reached the far side has only left.
    if (e.kind === 'ufo' && (e.x < 2 || e.x > width - HITBOX.UFO_WIDTH - 2)) continue
    const role = e.kind === 'alien' ? e.role : undefined
    found.push({
      ...(e.kind === 'ufo'
        ? { name: 'Saucer explosion', of: 'blast-saucer' }
        : role === 'core' || role === 'wing'
          ? { name: `Flagship ${role} explosion`, of: `blast-${role}` }
          : { name: 'Alien explosion', of: 'blast-alien' }),
      key: `blast ${e.id}`,
      box: [e.x, e.y, wide, high],
    })
  }
  for (const p of crew) {
    const box: Box = [p.x - 3, ground, wide, high]
    if (!p.alive && before?.players[p.id]?.alive) {
      found.push({ name: 'Ship explosion', of: 'blast-ship', key: `blast ${p.id}`, box })
    } else if (p.alive) {
      found.push({ name: `Player ${p.slot} ship (${PAINTS[p.slot - 1]})`, of: `ship-${p.slot}`, key: p.id, box })
    } else if (!p.captured && p.lives > 0) {
      found.push({ name: 'Respawn countdown', of: 'ship-respawn', key: p.id, box })
    }
  }
  return found
}

// ─── On a Screen ─────────────────────────────────────────────────────────────

/** The words on something, without its key or its arrow. */
function words(el: Element): string {
  const label = el.getAttribute('aria-label')
  if (label) return label
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  while (walk.nextNode()) {
    const text = (walk.currentNode as Text).data.trim()
    if (/\p{L}{2}/u.test(text)) return text
  }
  return ''
}
export const plain = (text: string) => (text === text.toUpperCase() ? capital(text.toLowerCase()) : text)
export const few = (text: string) => {
  const list = text.split(/\s+/)
  return list.length > 5 ? `${list.slice(0, 5).join(' ')}…` : list.join(' ')
}

const BACKDROP = '.menu-heroes, [data-testid="menu-background-canvas"]:not(:has(~ .menu-stage .menu-heroes))'
type Named = [select: string, name: string | ((el: Element) => string)]
/** What the sheet has a picture of, by what it says. */
const SAID: [RegExp, name: string, of: string][] = [
  [/CAPTURED/, 'Teammate captured', 'message-captured'],
  [/RESCUED/, 'Teammate rescued', 'message-rescued'],
  [/FREED/, 'Pilot freed', 'message-freed'],
  [/LOST/, 'Rescue failed', 'message-lost'],
  [/COMMANDER/, 'Commander destroyed', 'message-commander'],
  [/SAVED THE SQUAD/, 'Squad saved', 'message-squad'],
  [/SAVED/, 'Teammate saved', 'message-saved'],
  [/LAST STAND/, 'Last stand', 'message-last-stand'],
  [/PERFECT/, 'Perfect wave', 'message-perfect'],
  [/FREE P\d/, 'Rescue timer', 'message-captive'],
]
export function saidEntry(text: string): Entry | undefined {
  const [, name, of] = SAID.find(([like]) => like.test(text)) ?? []
  return name ? { name, of } : undefined
}
const LETTERED = ['Lobby', 'Get ready', 'Game over', 'Controls', 'Menu']
/** The same thing on its own, in the sheet. */
function sheetEntry(el: Element, name: string): Entry | undefined {
  if (el.matches('[data-testid="chapter-banner"], [data-testid="wave-award"]')) return saidEntry(el.textContent ?? '')
  if (name === 'Logo') return { name: 'Vaders logo', of: 'logo' }
  if (el.matches('.menu-heroes')) {
    const { scene } = (el as HTMLElement).dataset
    if (scene === 'launch') return { name: 'Launch screen art', of: 'heroes-launch' }
    if (scene === 'defeat') return { name: 'Results screen art', of: 'heroes-results' }
  }
  const heading =
    el.matches('h1, h2') && el.querySelector('canvas') && LETTERED.find((word) => name.includes(`“${word}`))
  if (heading) {
    return { name: `“${titled(heading)}” heading`, of: `lettering-${heading.toLowerCase().replace(' ', '-')}` }
  }
}
/** The first that fits names the element. A bare name gets a number when there are several. */
const NAMES: Named[] = [
  [BACKDROP, 'Background art'],
  ['.vaders-logo, .cel-title, [aria-label="Vaders"]', 'Logo'],
  ['[data-testid="alien-parade"], .parade:not(:has([data-testid="alien-parade"]))', 'Alien parade'],
  ['.player-name', 'Name box'],
  ['#room-code-input', 'Room code box'],
  ['.join-code', 'Join room row'],
  ['.art-switch', 'Art button'],
  // The same button is "SOLO GAME" in one style and "Solo Game" in the other.
  ['button', (el) => `${capital(words(el).toLowerCase())} button`],
  ['.launch-hints, .menu-hints, .key-hints', 'Key hints'],
  ['.launch-meta > span:first-child', 'Version'],
  ['.launch-meta > span', 'Player limit'],
  ['.launch-credit', 'Credits'],
  ['.room-share > p', 'Room code'],
  ['.room-qr', 'Room QR code'],
  ['.lobby-seats > p:not([class])', 'Player count'],
  ['.lobby-countdown', 'Countdown'],
  ['.seat', 'Seat'],
  ['[data-testid="lobby-ready-ticker"]', 'Ready count'],
  ['.match-score > p:not([class])', 'Score'],
  ['.match-stats', 'Wave and kills'],
  ['.team-summary', 'Team summary'],
  ['.best-score', 'Best score'],
  ['.defeat-reason', 'Why the game ended'],
  ['.score-row', 'Scoreboard place'],
  ['.scoreboard', 'Scoreboard'],
  ['[data-testid="rematch-votes"]', 'Rematch votes'],
  ['#rematch-rule', 'Voting rule'],
  ['[data-testid="chapter-banner"]', 'Message'],
  ['[data-testid="wave-award"]', 'Award'],
  ['.reserved-seats.active', 'Reserved seat'],
  ['[data-testid="player-departure-notice"], [data-testid="server-warning"]', 'Notice'],
  ['.forfeit-dialog', 'Forfeit box'],
  ['.controls-sheet > div', (el) => `${plain(words(el))} keys`],
  ['.controls-sheet', 'Controls panel'],
  ['[data-testid="error-boundary-commit"]', 'Build'],
  ['h1, h2', (el) => `“${plain(words(el))}” heading`],
  ['details', 'Error details'],
  ['.launch-error', 'Error message'],
  ['[role="alert"] p', 'Crash explanation'],
  ['.connection-screen p', 'Connection message'],
  // Parts of a part, named after the whole.
  ['.choice-explainer, .forfeit-dialog p', 'explanation'],
  ['.choice-number', 'number'],
  ['.pilot-portrait, .pilot-icon', 'portrait'],
  ['.pilot-tag', 'player number'],
  ['.player-label, .score-pilot', 'name'],
  ['.match-highlight', 'highlight'],
  ['.rank', 'rank'],
  ['.kills', 'kills'],
  ['.seat > span:last-child', 'state'],
  ['.launch-hints > span, [data-testid="hint-item"]', (el) => `${few(plain(words(el)))} hint`],
  ['.launch-credit > a', (el) => `“${few(words(el))}”`],
  ['p', (el) => `“${few(el.textContent ?? '')}”`],
]
const ANY = NAMES.map(([select]) => select).join()
const INNER = NAMES.findIndex(([, name]) => name === 'explanation')

/** Where the thing can be seen. A paragraph is as wide as its column, but its words are not. */
const DRAWN = 'img, svg, canvas, input'
function shows(el: Element) {
  const { borderTopWidth, clipPath } = getComputedStyle(el)
  // A Cel button has its colours on a leaning card behind the words.
  const filled = [null, '::before'].some((part) => {
    const { backgroundColor, backgroundImage, content } = getComputedStyle(el, part)
    const clear = /^(transparent|rgba\(.*, 0\))$/.test(backgroundColor) && backgroundImage === 'none'
    return !clear && (!part || content !== 'none')
  })
  return filled || borderTopWidth !== '0px' || clipPath !== 'none' || el.matches(DRAWN)
}
/** A card in Cel leans, and can stop short of its own box. */
function card(el: Element) {
  const { content, transform, left, right } = getComputedStyle(el, '::before')
  if (content === 'none' || !transform.startsWith('matrix(')) return { before: 0, after: 0, lean: 0 }
  const lean = (-new DOMMatrix(transform).c * el.getBoundingClientRect().height) / 2
  return { before: Number.parseFloat(left) || 0, after: Number.parseFloat(right) || 0, lean }
}
function wholeRect(el: Element) {
  const { left, top, width, height } = el.getBoundingClientRect()
  const { before, after, lean } = card(el)
  const out = Math.abs(lean)
  return new DOMRect(left + before - out, top, width - before - after + 2 * out, height)
}

const inks = new WeakMap<Element, { at: number; box: Box }>()
let small: CanvasRenderingContext2D | null
/** Which part of a drawing has anything in it, from 0 to 1. Lettering comes late, so look again now and then. */
function inked(canvas: HTMLCanvasElement): Box {
  const known = inks.get(canvas)
  if (known && performance.now() - known.at < 2000) return known.box
  const [w, h] = [160, 40]
  small ??= Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', {
    willReadFrequently: true,
  })
  let [left, top, right, bottom] = [w, h, 0, 0]
  if (small) {
    small.clearRect(0, 0, w, h)
    small.drawImage(canvas, 0, 0, w, h)
    const { data } = small.getImageData(0, 0, w, h)
    for (let i = 0; i < w * h; i++) {
      if (data[4 * i + 3] < 40) continue
      const [x, y] = [i % w, Math.floor(i / w)]
      ;[left, top, right, bottom] = [
        Math.min(left, x),
        Math.min(top, y),
        Math.max(right, x + 1),
        Math.max(bottom, y + 1),
      ]
    }
  }
  const box: Box = right > left ? [left / w, top / h, (right - left) / w, (bottom - top) / h] : [0, 0, 1, 1]
  inks.set(canvas, { at: performance.now(), box })
  return box
}

function seenBox(el: Element): Box {
  // The rest of it still takes up room, though nobody can see it.
  if (el instanceof HTMLDetailsElement && !el.open) return seenBox(el.querySelector('summary') ?? el)
  if (el.matches(BACKDROP)) return [0, 0, window.innerWidth, window.innerHeight]
  const { left, top, width, height } = wholeRect(el)
  const drawing = el.matches('[data-testid="alien-parade"]')
    ? el
    : el.matches('h1, h2, h3') && el.querySelector('.cel-heading canvas')
  if (drawing instanceof HTMLCanvasElement && drawing.checkVisibility()) {
    const at = drawing.getBoundingClientRect()
    const [x, y, w, h] = inked(drawing)
    return [at.left + x * at.width, at.top + y * at.height, w * at.width, h * at.height]
  }
  if (shows(el)) return [left, top, width, height]
  const rects = [...el.querySelectorAll('*')].filter(shows).map(wholeRect)
  const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  while (texts.nextNode()) {
    const words = document.createRange()
    words.selectNodeContents(texts.currentNode)
    rects.push(...words.getClientRects())
  }
  const seen = rects.filter((r) => r.width > 1 && r.height > 1)
  if (!seen.length) return [left, top, width, height]
  const [x, y] = [Math.min(...seen.map((r) => r.left)), Math.min(...seen.map((r) => r.top))]
  return [x, y, Math.max(...seen.map((r) => r.right)) - x, Math.max(...seen.map((r) => r.bottom)) - y]
}

/** Whatever has to be dealt with first. Nothing beneath it can be used, or named. */
export const onTop = (root: Element) => root.querySelector('.controls, dialog[open]')

/** Everything the page itself draws, from the outside in. */
export function screenParts(root: Element): Part[] {
  const found = new Map<Element, { name: string; inner: boolean }>()
  const used = new Map<string, number>()
  const list: (Part & { el: Element })[] = []
  const top = onTop(root)
  for (const el of top ? [top, ...top.querySelectorAll(ANY)] : root.querySelectorAll(ANY)) {
    if (!el.matches(ANY)) continue
    const { width, height } = el.getBoundingClientRect()
    if (width < 4 || height < 4 || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    // A button that covers the whole window is only there to close what is open.
    if (el.matches('button') && height >= window.innerHeight) continue
    const at = NAMES.findIndex(([select]) => el.matches(select))
    const [, called] = NAMES[at]
    let name = typeof called === 'string' ? called : called(el)
    const inner = at >= INNER
    const whole = inner && [...found].reverse().find(([other]) => other !== el && other.contains(el))?.[1].name
    if (whole) name = `${whole}, ${name}`
    const nth = (used.get(name) ?? 0) + 1
    used.set(name, nth)
    if (nth > 1 || /^(Seat|Scoreboard place)$/.test(name)) name = `${name} ${nth}`
    found.set(el, { name, inner })
    // The parts of a part would crowd the margin.
    const box = seenBox(el)
    list.push({ el, name, ...sheetEntry(el, name), box, lean: card(el).lean, aside: !whole || whole === 'Forfeit box' })
  }
  return list.map(({ el: _, ...part }) => part)
}

export const inside = ([left, top, w, h]: Box, x: number, y: number) =>
  x >= left && x < left + w && y >= top && y < top + h

/** The smallest thing at this point. A window full of sky is always there. */
export const partAt = (parts: Part[], x: number, y: number) =>
  parts.filter(({ box }) => inside(box, x, y)).sort((a, b) => a.box[2] * a.box[3] - b.box[2] * b.box[3])[0]
