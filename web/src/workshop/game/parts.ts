// A name for everything inside a game or a screen, and where it is, so a link can point to it.
import { LOCK_Y } from '../../../../client-core/src/animation/encounters'
import { diveLock } from '../../../../shared/chapter'
import { type AlienEntity, type GameState, HITBOX, LAYOUT } from '../../../../shared/types'
import type { Look } from '../stage'

export type Box = [x: number, y: number, width: number, height: number]
export interface Part {
  name: string
  box: Box
  /** Written beside it all the time. Without one, the name shows when it is pointed at. */
  tag?: string
}

// ─── In a Match ──────────────────────────────────────────────────────────────

const capital = (word: string) => word[0].toUpperCase() + word.slice(1)
const SECTIONS = ['left wing tip', 'left wing', 'core', 'right wing', 'right wing tip']
/** Rows are letters from the top and columns are numbers from the left. */
const seat = (a: AlienEntity) => `${String.fromCharCode(65 + a.row)}${a.col + 1}`

function alienName(a: AlienEntity) {
  if (a.role === 'wing' || a.role === 'core') return `Flagship ${SECTIONS[a.col]} ${seat(a)}`
  // Both halves keep the seat of the alien they came from. They leave to opposite sides.
  const half = a.role === 'shard' && a.flight ? (a.flight.bend < 0 ? ', left half' : ', right half') : ''
  return `${capital(a.role ?? a.type)} ${seat(a)}${half}`
}

/** The score line, piece by piece, in the places `celHud.ts` and `canvasRenderer.ts` draw them. */
function scoreLine(state: GameState, look: Look, small: boolean): Part[] {
  const crew = Object.values(state.players).sort((a, b) => a.slot - b.slot)
  const [cell, row] = [8, 16]
  // Here in the pixels those files use: the middle, half the width, the top and the bottom.
  const at = (name: string, x: number, reach: number, top: number, bottom: number): Part => ({
    name,
    box: [(x - reach) / cell, top / row, (2 * reach) / cell, (bottom - top) / row],
  })
  const deep = look === 'cel' && !small ? 27 : 48
  const found = [at('Score line', 480, 480, 0, deep)]
  if (look !== 'cel') {
    const step = 46
    found.push(
      at('Score', 125, 118, 0, 42),
      at('Wave number', crew.length > 1 ? 340 : 480, 56, 0, 42),
      at('Your lives', 850, 104, 0, 42),
    )
    if (crew.length > 1) {
      crew.forEach((p, i) => {
        found.push(at(`Player ${p.slot} badge`, 544 + (i + 0.4 - crew.length / 2) * step, 22, 0, 42))
      })
    }
    return found
  }
  if (crew.length === 1) {
    const { slot } = crew[0]
    return [
      ...found,
      at(`Player ${slot} badge`, small ? 52 : 40, 20, 0, deep),
      at('Score', small ? 168 : 118, small ? 88 : 56, 0, deep),
      at('Wave number', 480, small ? 130 : 95, 0, deep),
      at('Your lives', small ? 856 : 880, small ? 70 : 45, 0, deep),
    ]
  }
  const middles = crew.length === 2 ? [100, 860] : small ? [88, 260, 700, 872] : [74, 226, 732, 884]
  crew.forEach(({ slot }, i) => {
    const x = middles[i]
    if (small) {
      found.push(at(`Player ${slot} kills`, x + 8, 74, 0, 25), at(`Player ${slot} lives`, x - 24, 50, 25, 48))
    } else found.push(at(`Player ${slot} kills`, x - 20, 44, 0, deep), at(`Player ${slot} lives`, x + 49, 24, 0, deep))
  })
  const spare = crew.length % 2 === 1
  if (spare) {
    found.push(at('Wave number', 480, small ? 130 : 95, 0, deep))
    found.push(small ? at('Team score', 872, 72, 0, 48) : at('Team score', 880, 74, 0, deep))
  } else if (small) found.push(at('Wave number', 480, 110, 0, 25), at('Team score', 487, 82, 25, 48))
  else found.push(at('Wave number', 392, 56, 0, deep), at('Team score', 542, 76, 0, deep))
  return found
}

export interface Seen {
  /** A moment ago, for what has just been destroyed. */
  before?: GameState
  look?: Look
  /** Whether the score line is in its larger size. */
  small?: boolean
  /** A paused match has time for more names. */
  still?: boolean
}
export function matchParts(
  state: GameState,
  { before, look = 'cel', small = false, still = false }: Seen = {},
): Part[] {
  const found: Part[] = []
  const { width } = state.config
  const { ALIEN_HEIGHT: high, ALIEN_WIDTH: wide, PLAYER_Y: ground } = LAYOUT
  const crew = Object.values(state.players)
  const paused = (tag: string) => (still ? tag : undefined)
  found.push(...scoreLine(state, look, small))
  if (state.status === 'wipe_hold') found.push({ name: 'Wave title', box: [width / 6, 9, (width * 2) / 3, 16] })

  const alive = new Set<string>()
  for (const e of state.entities) {
    if (e.kind === 'alien' && e.alive) {
      alive.add(e.id)
      const name = alienName(e)
      found.push({ name, box: [e.x, e.y, wide, high], tag: seat(e) })
      const lock = diveLock(e, state.tick)
      if (lock)
        found.push({ name: `Landing marker of ${name}`, box: [lock.x, LOCK_Y, wide, 1], tag: paused('Landing marker') })
      if (e.beamUntil != null) {
        const long = ground + 2 - e.y - high
        found.push({ name: `Tractor beam of ${name}`, box: [e.x, e.y + high, wide, long], tag: paused('Tractor beam') })
      }
      if (e.captive != null) {
        found.push({
          name: `Player ${e.captive} ship, captured`,
          box: [e.x, e.y + high, wide, high],
          tag: `P${e.captive}`,
        })
      }
    } else if (e.kind === 'ufo' && e.alive) {
      found.push({ name: 'Mystery saucer', box: [e.x, e.y, HITBOX.UFO_WIDTH, high], tag: 'Mystery saucer' })
    }
  }
  for (const e of before?.entities ?? []) {
    if (e.kind === 'alien' && e.alive && !alive.has(e.id)) {
      found.push({ name: `Explosion of ${alienName(e)}`, box: [e.x, e.y, wide, high], tag: paused(`×${seat(e)}`) })
    }
  }
  state.entities
    .filter((e) => e.kind === 'barrier')
    .forEach(({ x, segments }, i) => {
      const [w, h] = [HITBOX.BARRIER_SEGMENT_WIDTH, HITBOX.BARRIER_SEGMENT_HEIGHT]
      const name = `Barrier ${i + 1}`
      const across = Math.max(...segments.map((s) => s.offsetX)) + 1
      found.push({ name, box: [x, LAYOUT.BARRIER_Y, across * w, 2 * h], tag: name })
      for (const s of segments) {
        const at = `${['top', 'bottom'][s.offsetY]} block ${s.offsetX + 1}`
        found.push({ name: `${name}, ${at}`, box: [x + s.offsetX * w, LAYOUT.BARRIER_Y + s.offsetY * h, w, h] })
      }
    })
  for (const p of crew) {
    if (p.captured || !(p.alive || p.lives > 0)) continue
    const name = `Player ${p.slot} ship${p.alive ? '' : ', on its way back'}`
    found.push({ name, box: [p.x - 3, ground, wide, high], tag: `P${p.slot}` })
  }
  // A shot never leaves its column, so the column names it. The lowest of several comes first.
  const shots = state.entities.filter((e) => e.kind === 'bullet').sort((a, b) => b.y - a.y)
  const used = new Map<string, number>()
  for (const { x, y, ownerId } of shots) {
    const owner = crew.find((p) => p.id === ownerId)
    const name = `${owner ? `Player ${owner.slot}` : 'Alien'} shot in column ${x + 1}`
    const nth = (used.get(name) ?? 0) + 1
    used.set(name, nth)
    // One cell is hard to hit with a finger or a mouse.
    const box: Box = [x - 0.75, y - 0.25, 2.5, 1.5]
    found.push({ name: nth > 1 ? `${name}, number ${nth}` : name, box, tag: paused(`${x + 1}`) })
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
const plain = (text: string) => (text === text.toUpperCase() ? capital(text.toLowerCase()) : text)
const few = (text: string) => {
  const list = text.split(/\s+/)
  return list.length > 5 ? `${list.slice(0, 5).join(' ')}…` : list.join(' ')
}

type Named = [select: string, name: string | ((el: Element) => string)]
/** The first that fits names the element. A bare name gets a number when there are several. */
const NAMES: Named[] = [
  ['.menu-heroes', 'Background art'],
  ['.vaders-logo, .cel-title, [aria-label="Vaders"]', 'Logo'],
  ['.parade, [data-testid="alien-parade"]', 'Alien parade'],
  ['#player-name', 'Name box'],
  ['#room-code-input', 'Room code box'],
  ['.join-code', 'Join room row'],
  ['.art-switch', 'Art button'],
  // The same button is "SOLO GAME" in one style and "Solo Game" in the other.
  ['button', (el) => `${capital(words(el).toLowerCase())} button`],
  ['.launch-hints, .key-hints', 'Key hints'],
  ['.launch-meta', 'Version and players'],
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
  ['.launch-meta > span, .launch-credit > a', (el) => `“${few(words(el))}”`],
  ['p', (el) => `“${few(el.textContent ?? '')}”`],
]
const ANY = NAMES.map(([select]) => select).join()
const INNER = NAMES.findIndex(([, name]) => name === 'explanation')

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
    const { left, top, width, height } = el.getBoundingClientRect()
    if (width < 4 || height < 4 || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    // A button that covers the whole window is only there to close what is open.
    if (el.matches('button') && height >= window.innerHeight) continue
    const at = NAMES.findIndex(([select]) => el.matches(select))
    const [, called] = NAMES[at]
    const own = typeof called === 'string' ? called : called(el)
    let name = own
    const inner = at >= INNER
    const whole = inner && [...found].reverse().find(([other]) => other !== el && other.contains(el))?.[1].name
    if (whole) name = `${whole}, ${name}`
    const nth = (used.get(name) ?? 0) + 1
    used.set(name, nth)
    if (nth > 1 || /^(Seat|Scoreboard place)$/.test(name)) name = `${name} ${nth}`
    found.set(el, { name, inner })
    let tag: string | undefined = name.replace('Scoreboard place', 'Place')
    // The parts of a part would only be in the way. A box of its own has the room.
    if (whole) tag = whole === 'Forfeit box' ? capital(own) : undefined
    list.push({ el, name, box: [left, top, width, height], tag })
  }
  return list.map(({ el: _, ...part }) => part)
}

export const inside = ([left, top, w, h]: Box, x: number, y: number) =>
  x >= left && x < left + w && y >= top && y < top + h

/** The smallest thing at this point. A window full of sky is always there. */
export const partAt = (parts: Part[], x: number, y: number) =>
  parts.filter(({ box }) => inside(box, x, y)).sort((a, b) => a.box[2] * a.box[3] - b.box[2] * b.box[3])[0]
