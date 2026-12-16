import type { AlienEntity, AlienRole } from '../../../shared/types'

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
  wing: animate(
    '....... ...##.. .###### ###..## ####### .##.##. ..#.... .......',
    '....... ...##.. .###### ####.## ####### .##.##. ...#... .......',
  ),
  core: animate(
    '.#...## ..#.### ####### ##..##. ##..##. ####### .##.### ....###',
    '.#...## ..#.### ####### ##..#.. ##..#.. ####### .##.### ....##.',
  ),
} satisfies Record<AlienRole, ReturnType<typeof animate>>

export function chapterBitmap(alien: AlienEntity, pose: 'a' | 'b'): number[][] | undefined {
  return alien.role ? CHAPTER_ART[alien.role]?.[pose] : undefined
}
