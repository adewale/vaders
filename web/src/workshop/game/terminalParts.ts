// Names for what is in a picture of the terminal game. A thing that the browser game has
// too goes by the same name here, so a link to it holds in every style.
import type { GameState } from '../../../../shared/types'
import { type Box, capital, type Edge, few, inside, matchParts, type Part, plain, ranks } from './parts'

export interface Board {
  /** Boxes are in cells of the picture. */
  things: Part[]
  marks: Edge[]
}

const WORD = /[\p{L}\p{N}]/u
/** Anything typed, as opposed to drawn. */
const TYPED = /[\p{L}\p{N}\p{P}+|>=✖]/u

type Called = string | ((row: string) => string)
interface Rule {
  /** Which part of the line. The rest of it is looked at again. */
  like: RegExp
  name: Called
  /** It goes on in the next lines, up to an empty one or one like this. */
  until?: RegExp
  /** What is inside has names too. */
  holds?: boolean
  /** Part of something with a name in the margin already. */
  inner?: boolean
}
const NEVER = /^$/
const quoted = (text: string) => `“${few(plain(text.trim()))}”`
const RULES: Rule[] = [
  { like: /VADERS.*SCORE:.*/, name: 'Score line' },
  { like: /SCORE:\d+/, name: 'Score', inner: true },
  { like: /WAVE:\d+/, name: 'Wave number', inner: true },
  { like: /LIVES \S+/, name: 'Your lives', inner: true },
  { like: /P\d (\S+:\d+|\S+) ♥\d+/, name: (row) => `Player ${row[1]} kills and lives`, inner: true },
  { like: /S P A C E .* S/, name: '“Space Invaders”' },
  { like: /^\P{L}*VADERS\P{L}*$/u, name: 'Logo' },
  { like: /^[^\p{L}\d]*\d[^\p{L}\d]*$/u, name: 'Countdown' },
  { like: /End game for everyone\?.*/, name: 'Question' },
  { like: /(> )?\[\d\] JOIN ROOM +Enter code.*?\)/, name: 'Join room row' },
  { like: /\[_*\]/, name: 'Room code box', inner: true },
  // An open window can cover the end of a line, but not of these.
  { like: /(> )?\[\d\] (SOLO GAME|CREATE ROOM|JOIN ROOM|MATCHMAKING).*/, name: (row) => `${option(row)} button` },
  { like: /\[SFX.*\]/, name: 'Sound switches' },
  { like: /Server:.*/, name: 'Server address' },
  { like: /v\d+\.\d+\.\d+\S*/, name: 'Version' },
  { like: /1-4 Players/, name: 'Player limit' },
  { like: /\S+ \+ Bun/, name: 'Credits' },
  { like: /(> )?Ready Up.*/, name: 'Ready button' },
  { like: /(> )?Cancel Ready.*/, name: 'Unready button' },
  { like: /(> )?Start Solo.*/, name: 'Start solo button' },
  { like: /\d\/\d ready/, name: 'Ready count' },
  { like: /Room: .*/, name: 'Room code' },
  { like: /Players \(.*/, name: 'Player count' },
  { like: /.*\[.\] *(waiting|READY)|.*\(open\).*\[.\]/, name: 'Seat' },
  { like: /GET READY!/, name: '“Get ready” heading' },
  { like: /(✖ )?(GAME OVER|VICTORY)( ✖)?/, name: (row) => `“${plain(/GAME OVER|VICTORY/.exec(row)![0])}” heading` },
  { like: /Final Score.*/, name: 'Score' },
  { like: /Wave Reached.*/, name: 'Wave reached' },
  { like: /.*(score to beat|best score).*/i, name: 'Best score' },
  { like: /TEAM ACCURACY.*/, name: 'Team summary' },
  { like: /(Last ship|The aliens reached).*/, name: 'Why the game ended', until: NEVER },
  { like: /Player Stats:.*/, name: 'Scoreboard', until: NEVER, holds: true },
  { like: /\d\. P\d .*/, name: 'Scoreboard place', until: /\d\. P\d / },
  { like: /Rematch votes: \S+/, name: 'Rematch votes' },
  { like: /Room \w+/, name: 'Room code' },
  { like: /Everyone who stays.*/, name: 'Voting rule', until: NEVER },
  { like: /(> )?\[R\] Vote.*/, name: 'Rematch button' },
  { like: /(> )?\[M\] Leave.*/, name: 'Leave button' },
  { like: /\[Enter\] Main menu/, name: 'Back to menu button' },
  {
    like: /(> )?\[.\] [\p{L}?]+( [\p{L}]+)*/u,
    name: (row) => `${capital(row.replace(/.*\] /, '').toLowerCase())} button`,
  },
  { like: /PAUSED/, name: '“Paused” heading' },
  { like: /Seats? reserved.*/, name: 'Reserved seat' },
  { like: /(FREE P\d|LAST STAND).*?(?= {2,}|$)/, name: 'Message' },
  { like: /WAVE CLEARED!/, name: 'Wave cleared message' },
  { like: /CHAPTER \d+ CLEAR!/, name: 'Chapter cleared message' },
  { like: /Failed to .*/, name: 'Error message' },
  { like: /(Connecting to|Reconnecting|Connection lost|That room is full).*/, name: 'Connection message' },
  { like: /PERFECT WAVE!/, name: 'Award' },
  { like: /.*(left the game|Too many key presses).*/, name: 'Notice' },
  { like: /(Arrows Move|Up\/Down Navigate).*?(?= {4}|$)/, name: 'Key hints' },
]
const option = (row: string) => capital(/\] ([A-Z ]+?)(?= {2}|$)/.exec(row)![1].toLowerCase())
/** What the panel of keys calls its groups. */
const GROUPS: Record<string, string> = {
  'In a match': 'Game keys',
  'In a room': 'Lobby keys',
  'After a match': 'Game over keys',
  'Any time': 'Audio and quit keys',
  '? or Esc to close': 'Close hint',
}

/** From the first word of a line to the last, leaving out frames, ships and stars. */
function typed(row: string, from = 0, to = row.length): [number, number] | undefined {
  const cells = [...row]
    .map((c, i) => (i >= from && i < to && TYPED.test(c) && c !== '·' ? i : -1))
    .filter((i) => i >= 0)
  if (!cells.length || !WORD.test(row.slice(cells[0], cells.at(-1)! + 1))) return undefined
  return [cells[0], cells.at(-1)! + 1]
}
const around = (rows: string[], first: number, last: number, from = 0, to?: number): Box | undefined => {
  const spans = rows.slice(first, last + 1).flatMap((row) => [typed(row, from, to)].filter((s) => !!s))
  if (!spans.length) return undefined
  const left = Math.min(...spans.map(([a]) => a))
  return [left, first, Math.max(...spans.map(([, b]) => b)) - left, last - first + 1]
}

/** All of something drawn in these lines. */
const drawn = (rows: string[], first: number, last: number): Box => {
  const lines = rows.slice(first, last + 1).filter((row) => row.trim())
  const left = Math.min(...lines.map((row) => row.search(/\S/)))
  return [left, first, Math.max(...lines.map((row) => row.trimEnd().length)) - left, last - first + 1]
}

/** The first window with a double frame. */
function windowIn(rows: string[]): Box | undefined {
  const top = rows.findIndex((row) => /╔═+╗/.test(row))
  if (top < 0) return undefined
  const [left, right] = [rows[top].indexOf('╔'), rows[top].indexOf('╗')]
  const bottom = rows.findIndex((row) => row[left] === '╚')
  return [left, top, right - left + 1, (bottom < 0 ? rows.length : bottom + 1) - top]
}

/** A window that has to be dealt with first: the panel of keys. */
function keysPanel(rows: string[]): Part[] | undefined {
  const head = rows.findIndex((row) => /║ +CONTROLS +║/.test(row))
  if (head < 0) return undefined
  const box = windowIn(rows)!
  const [left, right, bottom] = [box[0], box[0] + box[2] - 1, box[1] + box[3] - 1]
  const found: Part[] = [
    { name: 'Controls panel', aside: true, box },
    { name: '“Controls” heading', aside: true, box: around(rows, head, head, left + 1, right)! },
  ]
  for (let i = head + 1; i < bottom; i++) {
    const name = GROUPS[rows[i].slice(left + 1, right).trim()]
    if (!name) continue
    let last = i
    while (rows[last + 1].slice(left + 1, right).trim() && last + 1 < bottom) last++
    found.push({ name, aside: true, box: around(rows, i, last, left + 1, right)! })
  }
  return found
}

const blank = (line: string, from: number, to: number) => line.slice(0, from) + ' '.repeat(to - from) + line.slice(to)

/** What a screen says. The rest of it is only a frame, ships and stars. */
function lineParts(rows: string[], everything: boolean): Part[] {
  const found: Part[] = []
  const used = new Map<string, number>()
  const add = (called: string, box: Box, aside = true) => {
    const nth = (used.get(called) ?? 0) + 1
    used.set(called, nth)
    const numbered = nth > 1 || /^(Seat|Scoreboard place)$/.test(called)
    found.push({ name: numbered ? `${called} ${nth}` : called, box, aside })
  }
  /** What nothing has been named after yet. */
  const left = [...rows]
  for (const [i, row] of rows.entries()) {
    for (const { like, name, until, inner, holds } of RULES) {
      // A part of something is looked for in the whole line, and anything else in what is left of it.
      let line = inner ? row : left[i]
      for (let hit = like.exec(line); hit; hit = like.exec(line)) {
        const span = typed(row, hit.index, hit.index + hit[0].length)
        if (!span) break
        let last = i
        if (until) while (rows[last + 1] && typed(rows[last + 1]) && !until.test(rows[last + 1])) last++
        add(
          typeof name === 'string' ? name : name(hit[0]),
          last > i ? around(rows, i, last)! : [span[0], i, span[1] - span[0], 1],
          !inner,
        )
        line = blank(line, ...span)
        if (inner) continue
        left[i] = line
        if (!holds) for (let n = i + 1; n <= last; n++) left[n] = ''
      }
    }
    const rest = everything && typed(left[i])
    if (rest) add(quoted(row.slice(...rest)), [rest[0], i, rest[1] - rest[0], 1])
  }
  const big = rows.flatMap((row, i) => (/█.*█.{20,}█/.test(row) ? [i] : []))
  if (everything && big.length > 3) add('Logo', drawn(rows, big[0], big.at(-1)! + 1))
  return found
}

/** The names in a picture of the terminal, taken of this screen. */
export function terminalParts(rows: string[], state?: GameState): Board {
  const [things, marks]: [Part[], Edge[]] = [[], []]
  const panel = keysPanel(rows)
  if (panel) return { things: panel, marks }
  if (rows.some((row) => /^\P{L}*WAVE\P{L}*$/u.test(row))) {
    const frame = rows.flatMap((row, i) => (row.trim() ? [i] : []))
    things.push({ name: 'Wave title', aside: true, box: drawn(rows, frame[0], frame.at(-1)!) })
    return { things, marks }
  }
  const inMatch = /VADERS.*SCORE:/.test(rows[0])
  if (inMatch && state) {
    // The board starts below the score line.
    for (const {
      box: [x, y, w, h],
      ...part
    } of matchParts(state, { look: 'terminal' })) {
      things.push({ ...part, box: [x, y + 1, w, h] })
    }
    const { edges, strays } = ranks(state)
    marks.push(...edges.map((edge) => ({ ...edge, y: edge.y + 1 })))
    for (const { tag, ranked, name, box } of things) {
      // The terminal writes the names of the ships itself.
      if (ranked ? strays.has(name) : tag === name)
        marks.push({ text: tag!, x: box[0] + box[2] / 2, y: box[1] + box[3] + 0.5 })
    }
  }
  // A window in front hides what is behind it.
  const cover = windowIn(rows)
  const hidden = (x: number, y: number) => !!cover && inside(cover, x, y)
  return {
    things: [
      ...things.filter(({ box: [x, y, w, h] }) => !(hidden(x, y) && hidden(x + w - 0.1, y + h - 0.1))),
      ...lineParts(rows, !inMatch),
    ],
    marks: marks.filter(({ x, y }) => !hidden(x, y)),
  }
}
