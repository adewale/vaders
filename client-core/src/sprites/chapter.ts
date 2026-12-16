import type { AlienEntity, AlienRole } from '../../../shared/types'

// Match the chapter palette across clients. In particular the core needs to
// stand out from the contiguous wings, even on a single-colour-per-sprite terminal.
export const ROLE_COLORS: Record<AlienRole, { bright: string; dark: string }> = {
  diver: { bright: '#ff947b', dark: '#dd273d' },
  hunter: { bright: '#ff86ba', dark: '#dd2758' },
  escort: { bright: '#96ceff', dark: '#457de8' },
  weaver: { bright: '#80ffef', dark: '#268fcf' },
  splitter: { bright: '#e8a4ff', dark: '#994bee' },
  shard: { bright: '#ffccff', dark: '#b87aff' },
  commander: { bright: '#fff5a5', dark: '#ff9a20' },
  captor: { bright: '#f7a4ff', dark: '#ad51eb' },
  wing: { bright: '#d7e7ff', dark: '#6985dc' },
  core: { bright: '#ffef8c', dark: '#ff523a' },
}

// Half masks reflected around the keel. Both clients use the same 14x8
// pixels. Cache the two poses once so renderers can key on frame identity.
function frame(rows: string): number[][] {
  return rows.split(' ').map((row) => {
    const half = Array.from(row, (c) => Number(c === '#'))
    return half.concat([...half].reverse())
  })
}

function animate(a: string, b: string) {
  return { a: frame(a), b: frame(b) }
}

// Draw the port side of a single hull. Keep the seams solid through the
// middle, so losing one section leaves an unmistakable breach.
function armour(rows: string) {
  const a = rows.split(' ').map((row) => Array.from(row, (c) => Number(c === '#')))
  return { a, b: a }
}

function starboard(port: ReturnType<typeof armour>) {
  const a = port.a.map((row) => [...row].reverse())
  return { a, b: a }
}

const tip = armour(
  '.............. ..........#### ......######## ...########### ######..##..## .############# ...#####...### .....##.......',
)
const inner = armour(
  '....##....#### #...###..##### ############## ##..##..##..## ############## ####.####.#### ...###..###... ....##..##....',
)

export const WING_ART = { port: inner, starboard: starboard(inner), tip: starboard(tip) }

export const CHAPTER_ART = {
  diver: animate(
    '#...... ##...## ###.### .###### ..##..# ...#### ....### ......#',
    '.....## ....### #..#### ##.#### .###..# ..##### ....### ......#',
  ),
  hunter: animate(
    '.#..... ..#..## .###### ###..## ####### .#.#### .#..#.. ....#..',
    '...#... ..#..## .###### ###..## ####### .#.#### #...#.. ...#...',
  ),
  escort: animate(
    '....#.. ..###.. .###### ##..### ####### ..###.. .##.... .#.....',
    '....#.. ..###.. .###### ##..### ####### ..###.. ...##.. ....#..',
  ),
  weaver: animate(
    '.....## #...### ##.#### .###..# ..##### ...#### ..##... .##....',
    '.....## ....### .#.#### ##.#..# #####.# ...#### ....##. .....##',
  ),
  splitter: animate(
    '..##... .####.. ###.##. ##..### ###.### .#####. ..###.. ...#...',
    '.##.... .###... ##.##.. #..#### ##.#### .####.. .###... .#.....',
  ),
  shard: animate(
    '....... ....#.. ...###. ..##.## ...#### ....##. ...#... .......',
    '....... ....#.. ...###. .###.## ...#### ....##. .....#. .......',
  ),
  commander: animate(
    '.#..#.. .##.#.# .###### ..##### .##...# ####### #..###. ..##...',
    '.#..#.. .##.#.# .###### ..##### .##...# ####### ..####. ....##.',
  ),
  captor: animate(
    '.....## ...#### .###### ##..#.. ####### .##..## .#..... ..##...',
    '.....## ...#### .###### ##..#.. ####### .##..## ..#.... ...##..',
  ),
  wing: tip,
  core: animate(
    '###..## ####### ###.... ##..### ##..### ###.... .###### ...####',
    '###..## ####### ###.... ##...## ##...## ###.... .###### ....###',
  ),
} satisfies Record<AlienRole, ReturnType<typeof animate>>

export function wingSection(col: number) {
  return col === 1 ? 'port' : col === 3 ? 'starboard' : col === 4 ? 'tip' : 'wing'
}

export function chapterBitmap(alien: AlienEntity, pose: 'a' | 'b'): number[][] | undefined {
  if (alien.role === 'wing') {
    const section = wingSection(alien.col)
    if (section !== 'wing') return WING_ART[section][pose]
  }
  return alien.role ? CHAPTER_ART[alien.role]?.[pose] : undefined
}
