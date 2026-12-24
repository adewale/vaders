// The terminal's drawings, as text. Two rows of seven characters per ship:
// braille dots made from the shared bitmaps, or plain ASCII where a terminal
// has no Unicode. No terminal detection here, so any frontend can show them.
import type { AlienEntity, AlienRole } from '../../../shared/types'
import { LOCK_Y } from '../animation/encounters'
import { type AnimatedSprite, PIXEL_ART } from './bitmaps'
import { chapterBitmap, wingSection } from './chapter'

// ─── Braille Bitmap Converter ───────────────────────────────────────────────────

const BRAILLE_BASE = 0x2800
const BRAILLE_DOTS: number[][] = [
  [0x01, 0x08], // row 0: dot1, dot4
  [0x02, 0x10], // row 1: dot2, dot5
  [0x04, 0x20], // row 2: dot3, dot6
  [0x40, 0x80], // row 3: dot7, dot8
]

/** Convert a 4-row × 2-col boolean grid to a single braille character */
function bitmapToBraille(dots: boolean[][]): string {
  let code = BRAILLE_BASE
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 2; col++) {
      if (dots[row]?.[col]) {
        code |= BRAILLE_DOTS[row][col]
      }
    }
  }
  return String.fromCharCode(code)
}

/** Convert a pixel grid (rows × cols) into braille character lines.
 *  Each braille char represents a 2×4 block of pixels. */
export function pixelsToBraille(pixels: number[][]): string[] {
  const rows = pixels.length
  const cols = pixels[0]?.length ?? 0
  const brailleRows = Math.ceil(rows / 4)
  const brailleCols = Math.ceil(cols / 2)
  const lines: string[] = []

  for (let br = 0; br < brailleRows; br++) {
    let line = ''
    for (let bc = 0; bc < brailleCols; bc++) {
      const dots: boolean[][] = []
      for (let dr = 0; dr < 4; dr++) {
        const row: boolean[] = []
        for (let dc = 0; dc < 2; dc++) {
          const pr = br * 4 + dr
          const pc = bc * 2 + dc
          row.push(pr < rows && pc < cols ? pixels[pr][pc] === 1 : false)
        }
        dots.push(row)
      }
      line += bitmapToBraille(dots)
    }
    lines.push(line)
  }
  return lines
}

// ─── Braille Pixel Art ────────────────────────────────────────────────────────
// Pre-render braille sprites at module load
function renderBrailleSprites() {
  return {
    alien: {
      squid: {
        a: pixelsToBraille(PIXEL_ART.squid.a) as [string, string],
        b: pixelsToBraille(PIXEL_ART.squid.b) as [string, string],
      },
      crab: {
        a: pixelsToBraille(PIXEL_ART.crab.a) as [string, string],
        b: pixelsToBraille(PIXEL_ART.crab.b) as [string, string],
      },
      octopus: {
        a: pixelsToBraille(PIXEL_ART.octopus.a) as [string, string],
        b: pixelsToBraille(PIXEL_ART.octopus.b) as [string, string],
      },
    },
    player: {
      a: pixelsToBraille(PIXEL_ART.player) as [string, string],
      b: pixelsToBraille(PIXEL_ART.player) as [string, string],
    },
    ufo: {
      a: pixelsToBraille(PIXEL_ART.ufo.a) as [string, string],
      b: pixelsToBraille(PIXEL_ART.ufo.b) as [string, string],
    },
  }
}

const _brailleSprites = renderBrailleSprites()

// ─── Main Sprites ───────────────────────────────────────────────────────────────
export const SPRITES = {
  // Classic alien sprites (2 lines each, 7 chars wide, braille pixel art)
  alien: {
    squid: _brailleSprites.alien.squid,
    crab: _brailleSprites.alien.crab,
    octopus: _brailleSprites.alien.octopus,
  } as Record<string, AnimatedSprite>,

  // Player ship (2 lines, 7 chars wide)
  player: _brailleSprites.player,

  // UFO (mystery ship) - 2 lines, 7 chars wide
  ufo: _brailleSprites.ufo,

  // Bullets (1 char)
  bullet: {
    player: '║', // Moving up (thicker for visibility)
    alien: '▼', // Moving down
  },

  // Barrier states (based on health) - braille pixel art, 3x2
  barrier: {
    4: ['⣿⣿⣿', '⣿⣿⣿'], // Full health - solid
    3: ['⣾⣿⡿', '⡿⣿⣿'], // 3/4 health - edge erosion
    2: ['⣞⣿⡵', '⢞⣯⢟'], // 2/4 health - holes forming
    1: ['⠔⡩⢂', '⠌⠔⡐'], // 1/4 health - sparse, crumbling
    0: ['⠀⠀⠀', '⠀⠀⠀'], // Destroyed - empty braille
  },
} as const

// Logo ASCII art - larger for 120 width
export const LOGO_ASCII = `
██╗   ██╗ █████╗ ██████╗ ███████╗██████╗ ███████╗
██║   ██║██╔══██╗██╔══██╗██╔════╝██╔══██╗██╔════╝
██║   ██║███████║██║  ██║█████╗  ██████╔╝███████╗
╚██╗ ██╔╝██╔══██║██║  ██║██╔══╝  ██╔══██╗╚════██║
 ╚████╔╝ ██║  ██║██████╔╝███████╗██║  ██║███████║
  ╚═══╝  ╚═╝  ╚═╝╚═════╝ ╚══════╝╚═╝  ╚═╝╚══════╝
`.trim()

// Decorative alien parade for launch screen (2-line, using frame A)
export const ALIEN_PARADE = [
  `${_brailleSprites.alien.squid.a[0]}  ${_brailleSprites.alien.crab.a[0]}  ${_brailleSprites.alien.octopus.a[0]}`,
  `${_brailleSprites.alien.squid.a[1]}  ${_brailleSprites.alien.crab.a[1]}  ${_brailleSprites.alien.octopus.a[1]}`,
]

// ─── ASCII Fallback Sprites ──────────────────────────────────────────────────
// Used for terminals without Unicode support (e.g., Linux console)

export const ASCII_SPRITES = {
  alien: {
    squid: {
      a: ['+==+==+', '+-=+=-+'],
      b: ['+==+==+', '=+-+-+='],
    },
    crab: {
      a: ['/ooooo\\', '+=====+'],
      b: ['\\ooooo/', '+=====+'],
    },
    octopus: {
      a: ['(o---o)', '(--v--)'],
      b: ['(o---o)', '\\--v--/'],
    },
  } as Record<string, AnimatedSprite>,
  player: {
    a: ['  /A\\  ', '|=====|'],
    b: ['  /A\\  ', '|=====|'],
  },
  ufo: {
    a: ['+--o--+', '+=====+'],
    b: ['+--*--+', '+=====+'],
  },
  bullet: {
    player: '|',
    alien: 'V',
  },
  barrier: {
    4: ['###', '###'],
    3: ['%##', '#%#'],
    2: ['.#.', '#..'],
    1: ['...', '...'],
    0: ['   ', '   '],
  },
} as const

// ASCII logo for non-Unicode terminals
export const ASCII_LOGO = `
 _   _____  ___  ___ ___  ___
| | / / _ |/ _ \\/ __| _ \\/ __|
| |/ / __ / / / / _|| / \\__ \\
|___/_/ |_/_/|_/|___|_|\\_|___/
`.trim()

// ─── Braille Spinner Frames ─────────────────────────────────────────────────
// Braille characters (U+2800 block) for smooth loading animations.
// Works on any Unicode-capable terminal including Apple Terminal.
// Falls back to classic ASCII twirl for non-Unicode terminals.

/** Braille dot spinner — 8 frames, one dot orbiting */
export const BRAILLE_SPINNER_FRAMES = [
  '\u2801', // ⠁
  '\u2802', // ⠂
  '\u2804', // ⠄
  '\u2840', // ⡀
  '\u2880', // ⢀
  '\u2820', // ⠠
  '\u2810', // ⠐
  '\u2808', // ⠈
] as const

/** ASCII fallback spinner — 4 frames, classic twirl */
export const ASCII_SPINNER_FRAMES = ['-', '\\', '|', '/'] as const

// ─── Later Aliens ─────────────────────────────────────────────────────────────

const ASCII_CHAPTER: Record<AlienRole | ReturnType<typeof wingSection>, AnimatedSprite> = {
  diver: { a: ['\\o===o/', ' \\_V_/ '], b: [' >===< ', '\\__V__/'] },
  hunter: { a: ['\\o-^-o/', '=|=V=|='], b: ['<o-^-o>', '=/=V=\\='] },
  escort: { a: [' /-^-\\ ', '=/===\\='], b: [' /-^-\\ ', '=\\===/='] },
  weaver: { a: ['~<o=o>~', ' /~~~\\ '], b: ['~<o=o>~', ' \\~~~/ '] },
  splitter: { a: ['(o> <o)', ' \\) (/ '], b: ['<o) (o>', '/_) (_\\'] },
  shard: { a: ['  /o\\  ', '  \\v/  '], b: ['  <o>  ', '  /v\\  '] },
  commander: { a: ['|^|^|^|', '<=o=o=>'], b: ['\\^|^|^/', '<=O=O=>'] },
  captor: { a: [' /===\\ ', '(=o=o=)'], b: [' /===\\ ', '{=O=O=}'] },
  wing: { a: ['  __/==', '<==#==='], b: ['  __/==', '<==#==='] },
  port: { a: ['=|^|/==', '==#=#=='], b: ['=|^|/==', '==#=#=='] },
  starboard: { a: ['==\\|^|=', '==#=#=='], b: ['==\\|^|=', '==#=#=='] },
  tip: { a: ['==\\__  ', '===#==>'], b: ['==\\__  ', '===#==>'] },
  core: { a: ['=([*])=', '##===##'], b: ['=([O])=', '##=*=##'] },
}

// The shared art reuses each bitmap. Convert once per pose, even across syncs.
const brailleFrames = new WeakMap<number[][], string[]>()

/** The two text rows for an alien, in braille dots or plain ASCII. */
export function alienFrame(alien: AlienEntity, pose: 'a' | 'b', braille: boolean): readonly string[] {
  const pixels = chapterBitmap(alien, pose)
  if (!pixels || !alien.role) return (braille ? SPRITES : ASCII_SPRITES).alien[alien.type][pose]
  if (!braille) {
    const section = alien.role === 'wing' ? wingSection(alien.col) : alien.role
    return ASCII_CHAPTER[section][pose]
  }
  let frame = brailleFrames.get(pixels)
  if (!frame) {
    frame = pixelsToBraille(pixels)
    brailleFrames.set(pixels, frame)
  }
  return frame
}

// ─── Attack Signals ───────────────────────────────────────────────────────────

/** The landing marker under a dive. It closes up once the path is final. */
export function lockText(committed: boolean): string {
  return committed ? '[==v==]' : '[  v  ]'
}

/** A tractor beam from screen row `top` down, with its time left on the marker row. */
export function beamRows(top: number, height: number, remaining: number, motionTick: number, braille: boolean) {
  const rail = braille ? '│' : ':'
  return Array.from({ length: height }, (_, row) => {
    if (top + row === LOCK_Y) return rail + '#'.repeat(remaining) + '-'.repeat(5 - remaining) + rail
    const current = (row + Math.floor(motionTick / 4)) % 3 === 0 ? '^' : '.'
    return `${rail}  ${current}  ${rail}`
  })
}
