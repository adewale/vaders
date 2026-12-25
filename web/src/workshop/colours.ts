// The game's colours, taken from the code that paints with them, and how well
// people with each kind of colour vision can tell them apart.
import { WAVE_COLORS } from '../../../client-core/src/animation/waveTheme'
import { ROLE_COLORS } from '../../../client-core/src/sprites/chapter'
import { COLORS } from '../../../client-core/src/sprites/colors'
import { CEL_HULLS } from '../renderer/celActors'
import { CEL_CHIPS } from '../renderer/celHudArt'

type RGB = [number, number, number]

export const SIGHTS = {
  full: 'Full colour',
  green: 'Green-blind',
  red: 'Red-blind',
  blue: 'Blue-blind',
  grey: 'No colour',
} as const
export type Sight = keyof typeof SIGHTS

// Machado, Oliveira and Fernandes (2009), at full strength, on linear light.
export const MATRICES: Record<Exclude<Sight, 'full'>, number[]> = {
  green: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  red: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  blue: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
  grey: [0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722, 0.2126, 0.7152, 0.0722],
}

const linear = (hex: string) =>
  [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }) as RGB
const light = ([r, g, b]: RGB) => 0.2126 * r + 0.7152 * g + 0.0722 * b

/** From 1 (the same) to 21 (black on white). Shapes need 3 and small text 4.5. */
export function contrast(a: string, b: string): number {
  const [x, y] = [light(linear(a)), light(linear(b))]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

function seen(hex: string, sight: Sight): RGB {
  const c = linear(hex)
  if (sight === 'full') return c
  const m = MATRICES[sight]
  return [0, 3, 6].map((r) => Math.min(1, Math.max(0, m[r] * c[0] + m[r + 1] * c[1] + m[r + 2] * c[2]))) as RGB
}
function oklab([r, g, b]: RGB): RGB {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}
/** How different two colours look, where 100 is black against white. */
export function apart(a: string, b: string, sight: Sight = 'full'): number {
  const [x, y] = [oklab(seen(a, sight)), oklab(seen(b, sight))]
  return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
}

export interface Swatch {
  name: string
  hex: string
}
export interface Palette {
  id: string
  title: string
  /** For the strip of links. */
  short: string
  note?: string
  /** What it is seen against. */
  ground: Swatch
  list: Swatch[]
  /** Players must tell these from each other at a glance. */
  compare?: boolean
}

export const CEL_SKY = { name: 'the Cel sky', hex: '#2c2a63' }
const SPACE = { name: 'black', hex: '#000000' }
const cap = (text: string) => text[0].toUpperCase() + text.slice(1)
const SLOTS = [1, 2, 3, 4] as const
const ROLES = (Object.keys(ROLE_COLORS) as (keyof typeof ROLE_COLORS)[]).filter((r) => r !== 'wing' && r !== 'shard')
const kinds = ['squid', 'crab', 'octopus'] as const

export const PALETTES: Palette[] = [
  {
    id: 'colours-players',
    short: 'Players, Cel',
    title: 'Players, Cel',
    ground: CEL_SKY,
    list: SLOTS.map((slot) => ({ name: `Player ${slot}`, hex: CEL_CHIPS[slot][0] })),
    compare: true,
  },
  {
    id: 'colours-players-classic',
    short: 'Players, Classic',
    title: 'Players, Classic and terminal',
    ground: SPACE,
    list: SLOTS.map((slot) => ({ name: `Player ${slot}`, hex: COLORS.player[slot] })),
    compare: true,
  },
  {
    id: 'colours-aliens',
    short: 'Aliens, Cel',
    title: 'Aliens, Cel',
    note: 'The main plate. Outlines and shapes also set them apart.',
    ground: CEL_SKY,
    list: [...kinds, ...ROLES].map((kind) => ({
      name: cap(kind === 'core' ? 'flagship' : kind),
      hex: CEL_HULLS[kind],
    })),
    compare: true,
  },
  {
    id: 'colours-aliens-classic',
    short: 'Aliens, Classic',
    title: 'Aliens, Classic and terminal',
    note: 'Shapes also set them apart.',
    ground: SPACE,
    list: [
      ...kinds.map((kind) => ({ name: cap(kind), hex: COLORS.alien[kind] as string })),
      ...ROLES.map((role) => ({
        name: cap(role === 'core' ? 'flagship' : role),
        hex: ROLE_COLORS[role].bright,
      })),
    ],
    compare: true,
  },
  {
    id: 'colours-barriers',
    short: 'Shots and barriers',
    title: 'Shots and barriers, Classic and terminal',
    note: 'A barrier changes colour with each hit it takes.',
    ground: SPACE,
    list: [
      { name: 'Player shot', hex: COLORS.bullet.player },
      { name: 'Alien shot', hex: COLORS.bullet.alien },
      { name: 'Barrier, undamaged', hex: COLORS.barrier[4] },
      { name: 'Barrier, hit once', hex: COLORS.barrier[3] },
      { name: 'Barrier, hit twice', hex: COLORS.barrier[2] },
      { name: 'Barrier, nearly gone', hex: COLORS.barrier[1] },
    ],
  },
  {
    id: 'colours-words',
    short: 'Words',
    title: 'Words, Classic and terminal',
    ground: SPACE,
    list: (
      [
        ['Titles', 'title'],
        ['Chosen item', 'selected'],
        ['Text of a chosen item', 'selectedText'],
        ['Other items', 'unselected'],
        ['Key names', 'hotkey'],
        ['Labels', 'label'],
        ['Fine print', 'dim'],
        ['Score', 'score'],
        ['Wave', 'wave'],
        ['Lives', 'lives'],
        ['Lost lives', 'livesEmpty'],
        ['Good news', 'success'],
        ['Warnings', 'warning'],
        ['Errors', 'error'],
        ['Frames', 'border'],
      ] as const
    ).map(([name, key]) => ({ name, hex: COLORS.ui[key] })),
  },
  {
    id: 'colours-waves',
    short: 'Waves',
    title: 'Waves, Classic and terminal',
    note: 'The frame round the field and the fireworks after each wave.',
    ground: SPACE,
    list: WAVE_COLORS.map(([hex], i) => ({ name: `Wave ${i + 1}`, hex })),
  },
]

export interface Likeness {
  sight: Sight
  pair: [Swatch, Swatch]
  apart: number
}
/** For each kind of sight, the two colours most easily confused. */
export function closest({ list }: Palette): Likeness[] {
  return (Object.keys(SIGHTS) as Sight[]).map((sight) => {
    const pairs = list.flatMap((a, i) =>
      list.slice(i + 1).map((b) => ({ pair: [a, b] as [Swatch, Swatch], apart: apart(a.hex, b.hex, sight) })),
    )
    return { sight, ...pairs.reduce((low, next) => (next.apart < low.apart ? next : low)) }
  })
}
