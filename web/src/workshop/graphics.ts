// Every picture in the game, by its plain name. The test beside this file
// fails if an alien, a ship or a drawing on a sheet has no row here.
import { DissolveSystem, type DissolveVariant } from '../../../client-core/src/animation/dissolve'
import { beamRemaining, LOCK_Y } from '../../../client-core/src/animation/encounters'
import { formationPose } from '../../../client-core/src/animation/formation'
import {
  getWaveGradient,
  GRADIENT_PRESETS,
  gradientMultiline,
  interpolateGradient,
} from '../../../client-core/src/animation/gradient'
import { StarfieldSystem, starX } from '../../../client-core/src/animation/starfield'
import { WaveBorderAnimation } from '../../../client-core/src/animation/waveBorder'
import {
  clearCountdown,
  displayedWave,
  IMPACT_TICKS,
  waveClearFrame,
  waveColors,
} from '../../../client-core/src/animation/waveTheme'
import { finalHitCells, finalHitFrame } from '../../../client-core/src/animation/finalHit'
import { getUFOColor } from '../../../client-core/src/effects/colorCycling'
import { getAnimationFrame } from '../../../client-core/src/sprites/bitmaps'
import { ROLE_COLORS } from '../../../client-core/src/sprites/chapter'
import { COLORS, GRADIENT_COLORS } from '../../../client-core/src/sprites/colors'
import {
  alienFrame,
  ASCII_LOGO,
  ASCII_SPRITES,
  beamRows,
  lockText,
  LOGO_ASCII,
  SPRITES,
} from '../../../client-core/src/sprites/terminal'
import { composeDigits } from '../../../client/src/digitFont'
import { localStatus, shipMarkers, shipStatus } from '../../../client/src/gameReadability'
import {
  ARMOUR_HIT_TICKS,
  batteryPorts,
  BEAM_TICKS,
  chapterBanner,
  clearTitle,
  COMMIT_TICKS,
  DIVE_TICKS,
  diveLock,
  flightPoint,
  RETURN_TICKS,
  waveBrief,
  waveTitle,
} from '../../../shared/chapter'
import {
  type AlienEntity,
  type AlienRole,
  type BarrierEntity,
  type BarrierSegment,
  type ClassicAlienType,
  createBarrierSegments,
  DEFAULT_DIFFICULTY,
  type Flight,
  type GameState,
  LAYOUT,
  type Player,
  type PlayerSlot,
  type UFOEntity,
  WIPE_TIMING,
} from '../../../shared/types'
import { createWave } from '../../../worker/src/game/chapter'
import { getScaledConfig } from '../../../worker/src/game/scaling'
import { drawCelHeroes, drawCelPortrait } from '../renderer/celHeroes'
import { drawCelTitle } from '../renderer/celHudAnnouncement'
import { drawCelLogo } from '../renderer/celHudArt'
import { FONT_DISPLAY } from '../typography'
import { scoreLine, titled } from './game/parts'
import type { SoundId } from './sounds'
import {
  alien,
  both,
  entities,
  flagship,
  FLAGSHIP_CENTRE,
  GROUND,
  HOME,
  isClassic,
  type Look,
  march,
  type Message,
  moment,
  pilot,
  playfield,
  type Screen,
  shot,
  terminal,
  type View,
} from './stage'

export interface Graphic {
  id: string
  name: string
  note?: string
  /** Other words people might search for. */
  words?: string
  /** A wave to see it in. */
  wave?: number
  sounds?: SoundId[]
  views: View[]
  /** Too large to show to the same scale as every other sprite. Whole screens always are. */
  shape?: 'strip' | 'scene' | 'portrait'
  /** Starts a new row of the sheet, or has one to itself. */
  row?: 'new' | 'alone'
}
export interface Section {
  id: string
  title: string
  /** For the links at the top. */
  short?: string
  /** Other words people might search for. */
  words?: string
  list: Graphic[]
}

const SLOTS = [1, 2, 3, 4] as const
const FULL = [0, 0, 960, 576] as const
const SHIP_TOP = LAYOUT.PLAYER_Y * 8 * 2
const row = (y: number) => y * 16

// ─── Ships ───────────────────────────────────────────────────────────────────

const shipCrop = [60 * 8 + 4 - 40, SHIP_TOP - 12, 80, 72] as const
const shipNames: Record<PlayerSlot, string> = { 1: 'cyan', 2: 'orange', 3: 'magenta', 4: 'lime' }

function drawShip({ print }: Screen, slot: PlayerSlot, x: number, y: number, ascii = false) {
  const [top, bottom] = (ascii ? ASCII_SPRITES : SPRITES).player.a
  print(x, y, [top], GRADIENT_COLORS.player[slot].bright)
  print(x, y + 1, [bottom], COLORS.player[slot])
}

const ships: Graphic[] = SLOTS.map((slot) => {
  const crew = [pilot(slot)]
  return {
    id: `ship-${slot}`,
    name: `Player ${slot} ship (${shipNames[slot]})`,
    note:
      slot === 1
        ? 'The ship in every solo game.'
        : `Joins once a game has ${['', '', 'two', 'three', 'four'][slot]} players.`,
    views: [
      playfield('cel', { crop: shipCrop, frame: (t) => moment(t, 1, { crew }) }),
      playfield('classic', { crop: shipCrop, frame: (t) => moment(t, 1, { crew }), label: 'waves 1 to 6' }),
      playfield('classic', { crop: shipCrop, frame: (t) => moment(t, 7, { crew }), label: 'wave 7 onwards' }),
      terminal(10, 4.5, (screen) => drawShip(screen, slot, 1.5, 0.75), { still: true }),
      terminal(10, 4.5, (screen) => drawShip(screen, slot, 1.5, 0.75, true), { still: true, label: 'plain text' }),
    ],
  }
})

const stackCrop = [404, SHIP_TOP - 28, 160, 116] as const
const wideShipCrop = [424, SHIP_TOP - 32, 120, 116] as const
const me = 'player-1'

ships.push(
  {
    id: 'ship-marker',
    name: 'Your ship’s marker',
    note: 'A white arrowhead in the browser, a “^P1” tag in the terminal. Only you see your own.',
    views: [
      ...both({ crop: shipCrop, me, frame: (t) => moment(t, 1, { crew: [pilot(1)] }) }),
      terminal(
        10,
        4.5,
        (screen) => {
          drawShip(screen, 1, 1.5, 0.75)
          screen.print(4.5, 2.75, ['^P1'], '#080d19', COLORS.player[1])
        },
        { still: true },
      ),
    ],
  },
  {
    id: 'ship-shield',
    name: 'New ship shield',
    note: 'A moment of protection after you return to play.',
    views: [
      ...both({
        crop: wideShipCrop,
        me,
        loop: 34,
        pose: 6,
        frame: (t) => {
          const until = 4 + moment(0, 1).config.invulnerabilityTicks
          return moment(t, 1, { crew: [pilot(1, { invulnerableUntilTick: t < 4 ? null : until })] })
        },
      }),
      terminal(
        15,
        7.25,
        (screen) => {
          const [top, bottom] = SPRITES.player.a
          screen.print(4, 2, [`[${top.slice(1, -1)}]`], COLORS.ui.selectedText)
          screen.print(4, 3, [bottom], COLORS.player[1])
        },
        { still: true },
      ),
    ],
  },
  {
    id: 'ship-last-life',
    name: 'Last life warning',
    note: 'The engines, or the whole hull in Classic, blink red on your last life. The terminal only empties the hearts.',
    views: both({ crop: shipCrop, me, pose: 1, frame: (t) => moment(t, 1, { crew: [pilot(1, { lives: 1 })] }) }),
  },
  {
    id: 'ship-stack',
    name: 'Ships in the same place',
    note: 'Pilots can overlap. Numbers and coloured edges keep them apart.',
    views: [
      ...both({
        crop: stackCrop,
        me,
        frame: (t) => moment(t, 1, { crew: SLOTS.map((slot) => pilot(slot, { x: 58 + slot })) }),
      }),
      terminal(
        20,
        7.25,
        (screen) => {
          const crew = SLOTS.map((slot) => pilot(slot, { x: 58 + slot }))
          for (const p of [...crew].reverse()) drawShip(screen, p.slot, p.x - 54.5, 2)
          for (const m of shipMarkers(crew, me, (p) => p.x)) {
            const ink = COLORS.player[m.player.slot]
            if (m.local) screen.print(m.left - 51.5, 4, [m.label], '#080d19', ink)
            else screen.print(m.left - 51.5, 4, [m.label], ink)
          }
        },
        { still: true },
      ),
    ],
  },
  {
    id: 'ship-last-stand',
    name: 'Last stand glow',
    note: 'A gold pulse around the only pilot left in a team game.',
    views: [
      ...both({
        crop: wideShipCrop,
        me,
        pose: 8,
        frame: (t) => moment(t, 1, { teamStats, crew: [pilot(1), pilot(2, { alive: false, lives: 0, x: 20 })] }),
      }),
      terminal(15, 7.25, (screen, t) => {
        const [top, bottom] = SPRITES.player.a
        const glow = STAND_PULSE[t % STAND_PULSE.length]
        screen.print(4, 2, [`>${top.slice(1, -1)}<`], GRADIENT_COLORS.player[1].bright, glow)
        screen.print(4, 3, [bottom], COLORS.player[1], glow)
        screen.print(7, 4, ['^P1'], '#080d19', COLORS.player[1])
      }),
    ],
  },
  {
    id: 'ship-respawn',
    name: 'Respawn countdown',
    note: 'Shown where your next ship will appear. The terminal counts down in its top line instead.',
    views: [
      ...both({
        crop: [364, SHIP_TOP + 32, 240, 52],
        me,
        loop: 31,
        frame: (t) => moment(t, 1, { crew: [pilot(1, { alive: false, lives: 2, respawnAtTick: 31 })] }),
      }),
      terminal(
        30,
        3.25,
        (screen) => {
          screen.print(11.5, 0.625, [' - + - '], COLORS.ui.label)
          screen.print(14.5, 1.625, ['^P1'], '#080d19', COLORS.player[1])
        },
        { still: true },
      ),
    ],
  },
)

// client/src/components/GameScreen.tsx
const STAND_PULSE = interpolateGradient(['#703b10', '#080d19', '#703b10'], 31)

const teamStats = {
  shotsFired: 0,
  hits: 0,
  perfectWaves: 0,
  lastPlayerSaves: 0,
  deathsThisWave: 0,
  departureThisWave: false,
  lastAward: null,
}

// ─── Aliens ──────────────────────────────────────────────────────────────────

const ALIEN_ROW = 12
const alienCrop = [HOME * 8 + 28 - 40, row(ALIEN_ROW) - 10, 80, 52] as const
const inPlace = (tick: number) => (march(tick) - HOME) * 8

function terminalAlien(screen: Screen, a: AlienEntity, x: number, y: number, pose: 'a' | 'b', braille = true) {
  const { bright, dark } = (a.role && ROLE_COLORS[a.role]) ?? GRADIENT_COLORS.alien[a.type]
  screen.print(x, y, alienFrame(a, pose, braille), [bright, dark])
}

type Kind = AlienRole | ClassicAlienType
/** `from` is the wave it is drawn in here, and `first` the one it is met in. */
const roster: { kind: Kind; name: string; note: string; from: number; first: number }[] = [
  { kind: 'squid', name: 'Squid', note: 'Top row of the fleet.', from: 8, first: 1 },
  { kind: 'crab', name: 'Crab', note: 'The two rows below the squids.', from: 7, first: 1 },
  { kind: 'octopus', name: 'Octopus', note: 'Front rows, closest to you.', from: 5, first: 1 },
  { kind: 'diver', name: 'Diver', note: 'Leaves formation to ram you. First seen in wave 4.', from: 4, first: 4 },
  { kind: 'hunter', name: 'Hunter', note: 'Follows you while it dives. First seen in wave 5.', from: 5, first: 5 },
  {
    kind: 'escort',
    name: 'Escort',
    note: 'Dives on either side of a hunter. First seen in wave 5.',
    from: 5,
    first: 5,
  },
  {
    kind: 'commander',
    name: 'Commander',
    note: 'Destroy it to silence the fleet. First seen in wave 5.',
    from: 5,
    first: 5,
  },
  {
    kind: 'splitter',
    name: 'Splitter',
    note: 'Breaks into two shards when hit. First seen in wave 5.',
    from: 5,
    first: 5,
  },
  { kind: 'shard', name: 'Shard', note: 'Half of a splitter. Dives at once.', from: 5, first: 5 },
  { kind: 'weaver', name: 'Weaver', note: 'Bonus target in wave 6. Never fires.', from: 6, first: 6 },
  { kind: 'captor', name: 'Captor', note: 'Carries the tractor beam. First seen in wave 7.', from: 7, first: 7 },
]

const aliens: Graphic[] = roster.map(({ kind, name, note, from }) => {
  const frame = (wave: number) => (t: number) => moment(t, wave, entities(alien(kind, march(t), ALIEN_ROW)))
  const text = (braille: boolean) => (screen: Screen, t: number) => {
    const a = alien(kind, march(t), ALIEN_ROW)
    terminalAlien(screen, a, 1.5, 0.625, formationPose([a], t), braille)
  }
  const early = isClassic(kind) || kind === 'weaver'
  return {
    id: `alien-${kind}`,
    name,
    note,
    views: [
      playfield('cel', { crop: alienCrop, follow: inPlace, frame: frame(from) }),
      ...(early
        ? [
            playfield('classic', {
              crop: alienCrop,
              follow: inPlace,
              label: isClassic(kind) ? `waves 1 to ${from - 1}` : 'back row',
              frame:
                kind === 'weaver'
                  ? (t) => moment(t, 6, entities(alien(kind, march(t), ALIEN_ROW, { row: 0 })))
                  : frame(1),
            }),
          ]
        : []),
      playfield('classic', {
        crop: alienCrop,
        follow: inPlace,
        frame: frame(from),
        label: isClassic(kind) ? `wave ${from} onwards` : early ? 'front rows' : undefined,
      }),
      terminal(10, 3.25, text(true)),
      terminal(10, 3.25, text(false), { label: 'plain text' }),
    ],
  }
})

const saucer: UFOEntity = {
  kind: 'ufo',
  id: 'saucer',
  x: 50,
  y: 1,
  direction: 1,
  alive: true,
  points: 100,
}
const saucerCrop = [50 * 8 + 28 - 40, 32 - 26, 80, 52] as const
const terminalSaucer = (sprites: Sprites) => (screen: Screen, t: number) =>
  screen.print(1.5, 0.625, getAnimationFrame<readonly string[]>(sprites.ufo, t), getUFOColor(t))
aliens.push({
  id: 'alien-saucer',
  name: 'Mystery saucer',
  note: 'Crosses the top of the screen for bonus points.',
  views: [
    playfield('cel', { crop: saucerCrop, frame: (t) => moment(t, 5, entities(saucer)) }),
    playfield('classic', {
      crop: saucerCrop,
      frame: (t) => moment(t, 1, entities(saucer)),
      label: 'waves 1 to 4',
    }),
    playfield('classic', {
      crop: saucerCrop,
      frame: (t) => moment(t, 5, entities(saucer)),
      label: 'wave 5 onwards',
    }),
    terminal(10, 3.25, terminalSaucer(SPRITES)),
    terminal(10, 3.25, terminalSaucer(ASCII_SPRITES), { label: 'plain text' }),
  ],
})

// ─── Flagship ────────────────────────────────────────────────────────────────

const hullCrop = [FLAGSHIP_CENTRE - 160, row(6) - 12, 320, 72] as const
const hits = (screen: Screen, a: AlienEntity, x: number, y: number, ink = ROLE_COLORS[a.role ?? 'wing'].bright) => {
  const text = `[${a.hp}]`
  screen.print(x + Math.floor((7 - text.length) / 2), y, [text], ink)
}
function hull(screen: Screen, braille: boolean, struck = -1) {
  for (const [i, a] of flagship().entries()) {
    const x = 2.5 + i * 7
    if (i === struck) screen.print(x, 0.75, alienFrame(a, 'a', braille), ['#ffffff', '#fff6c4'])
    else terminalAlien(screen, a, x, 0.75, 'a', braille)
    hits(screen, a, x, 2.75)
  }
}
/** One section at full strength, with its neighbours faded. */
const hullPart = (col: number, braille: boolean) => (screen: Screen) => {
  const a = flagship()[col]
  terminalAlien(screen, a, 1.5, 0.75, 'a', braille)
  hits(screen, a, 1.5, 2.75)
}
const sections = ['left wing tip', 'left wing', 'core', 'right wing', 'right wing tip']

const boss: Graphic[] = [
  {
    id: 'flagship-whole',
    row: 'alone',
    name: 'The flagship',
    note: 'The wave 8 boss: five sections, each with its own armour. The bars show the hits left, two for each mark on the core. The terminal gives the number.',
    views: [
      ...both({ crop: hullCrop, frame: (t) => moment(t, 8, entities(...flagship())) }),
      terminal(40, 4.5, (screen) => hull(screen, true), { still: true }),
      terminal(40, 4.5, (screen) => hull(screen, false), { still: true, label: 'plain text' }),
    ],
  },
  ...sections.map((name, col): Graphic => {
    const [part] = flagship(undefined, [col])
    const crop = [part.x * 8 + 28 - 40, row(6) - 12, 80, 72] as const
    return {
      id: `flagship-${col}`,
      name: `Flagship ${name}`,
      note: col === 2 ? 'Takes 11 hits in a first solo fight.' : 'Takes 5 hits in a first solo fight.',
      views: [
        ...both({ crop, focus: 56, frame: (t) => moment(t, 8, entities(...flagship())) }),
        terminal(10, 4.5, hullPart(col, true), { still: true }),
        terminal(10, 4.5, hullPart(col, false), { still: true, label: 'plain text' }),
      ],
    }
  }),
  {
    id: 'flagship-charge',
    row: 'alone',
    name: 'Flagship guns charging',
    note: 'Glows and arrows show which guns fire next: the outer guns, then the inner ones.',
    views: [
      ...both({
        crop: [hullCrop[0], hullCrop[1], 320, 92],
        pose: 8,
        frame: (t) => {
          const turn = Math.floor(t / 30)
          const charging = t % 30 < 16
          const salvo = { at: charging ? t + 5 : 0, outer: turn % 2 === 0, fan: turn % 4 === 3 }
          return moment(t, 8, { ...entities(...flagship()), chapter: { started: 0, salvo } })
        },
      }),
      terminal(40, 5.75, (screen, t) => {
        const turn = Math.floor(t / 30)
        hull(screen, true)
        if (t % 30 >= 16) return
        const salvo = { at: 0, outer: turn % 2 === 0, fan: turn % 4 === 3 }
        for (const [i, a] of flagship().entries()) {
          for (const port of batteryPorts(a, salvo)) screen.print(2.5 + i * 7 + port, 3.75, ['v'], COLORS.ui.warning)
        }
      }),
    ],
  },
  {
    id: 'flagship-hit',
    row: 'alone',
    name: 'Flagship armour hit',
    note: 'A section flashes white when a shot damages it.',
    views: [
      ...both({
        crop: hullCrop,
        pose: 41,
        frame: (t) => {
          const last = Math.floor(t / 20) * 20
          return moment(t, 8, entities(...flagship((col) => ((last / 20) % 5 === col ? { hitTick: last } : {}))))
        },
      }),
      terminal(40, 4.5, (screen, t) => hull(screen, true, t % 20 < ARMOUR_HIT_TICKS ? Math.floor(t / 20) % 5 : -1)),
    ],
  },
]

// ─── Attacks ─────────────────────────────────────────────────────────────────

const flight = (over: Partial<Flight>): Flight => ({
  phase: 'dive',
  start: 0,
  homeX: HOME,
  homeY: ALIEN_ROW,
  fromX: HOME,
  fromY: ALIEN_ROW,
  target: 1,
  aim: HOME + 13,
  bend: -9,
  ...over,
})

const WARN = 22
/** Warning, dive, a pause off the bottom and the glide home, on the server's own curves. */
function sortie(t: number): AlienEntity {
  const a = alien('diver', HOME, ALIEN_ROW)
  if (t < WARN) return { ...a, flight: flight({ phase: 'warning' }) }
  if (t < WARN + DIVE_TICKS) {
    const f = flight({ start: WARN })
    const { x, y } = flightPoint(a, f, t)
    return { ...a, x: Math.round(x), y: Math.round(y), flight: f }
  }
  const f = flight({ phase: 'return', start: WARN + DIVE_TICKS, fromX: HOME + 13, fromY: LAYOUT.PLAYER_Y })
  const { x, y } = flightPoint(a, f, t)
  return t < WARN + DIVE_TICKS + RETURN_TICKS ? { ...a, x: Math.round(x), y: Math.round(y), flight: f } : a
}

const DIVE_LOOP = WARN + DIVE_TICKS + RETURN_TICKS + 14
function diveText(screen: Screen, t: number) {
  const a = sortie(t)
  const [left, top] = [HOME - 12.5, ALIEN_ROW - 2]
  const lock = t >= WARN && diveLock(a, t)
  if (lock) screen.print(lock.x - left, LOCK_Y - top, [lockText(lock.committed)], lockInk(lock.committed), '#160c19')
  drawShip(screen, 1, HOME + 24 - left, LAYOUT.PLAYER_Y - top)
  screen.print(HOME + 27 - left, LAYOUT.PLAYER_Y + 2 - top, ['^P1'], '#080d19', COLORS.player[1])
  const warning = a.flight?.phase === 'warning'
  const frame = alienFrame(a, 'a', true)
  screen.print(a.x - left, a.y - top, frame, [
    warning ? COLORS.ui.warning : ROLE_COLORS.diver.bright,
    ROLE_COLORS.diver.dark,
  ])
  if (warning) screen.print(a.x - left, a.y + 2 - top, ['! P1 !'], '#080d19', COLORS.ui.warning)
}
const lockInk = (committed: boolean) => (committed ? COLORS.ui.lives : COLORS.ui.warning)

const lockAt = (committed: boolean) => {
  const a = alien('diver', HOME, 18, { flight: flight({ start: 0, aim: HOME }) })
  return (t: number) => {
    // Hold the clock inside one phase of the dive, and let the glow keep moving.
    const f = flight({ start: t - (committed ? COMMIT_TICKS + 1 : COMMIT_TICKS - 4), aim: HOME })
    return moment(t, 4, entities({ ...a, flight: f }))
  }
}
const lockCrop = [HOME * 8 + 28 - 40, row(LAYOUT.PLAYER_Y - 2) - 28, 80, 72] as const
const lockView = (committed: boolean) =>
  terminal(10, 4.5, (screen) => screen.print(1.5, 1.75, [lockText(committed)], lockInk(committed), '#160c19'), {
    still: true,
  })

const BEAM_TOP = 22
const captorCrop = [HOME * 8 + 28 - 40, row(BEAM_TOP) - 10, 80, 154] as const
const captor = (over: Partial<AlienEntity>) =>
  alien('captor', HOME, BEAM_TOP, { flight: flight({ phase: 'dive', start: -80, aim: HOME, homeY: 12 }), ...over })

const attacks: Graphic[] = [
  {
    id: 'dive-warning',
    name: 'Dive warning',
    note: 'An arrow under the alien that is about to dive.',
    views: [
      ...both({
        crop: [HOME * 8 + 28 - 40, row(ALIEN_ROW) - 10, 80, 72],
        frame: (t) =>
          moment(t, 4, entities(alien('diver', HOME, ALIEN_ROW, { flight: flight({ phase: 'warning', start: t }) }))),
      }),
      terminal(
        10,
        4.5,
        (screen) => {
          const a = alien('diver', HOME, ALIEN_ROW)
          const frame = alienFrame(a, 'a', true)
          screen.print(1.5, 0.625, frame, [COLORS.ui.warning, ROLE_COLORS.diver.dark])
          screen.print(2, 2.625, ['! P1 !'], '#080d19', COLORS.ui.warning)
        },
        { still: true },
      ),
    ],
  },
  {
    id: 'lock-open',
    name: 'Landing marker, still aiming',
    note: 'Shows where a diver is heading. A hunter can still turn.',
    views: [...both({ crop: lockCrop, frame: lockAt(false) }), lockView(false)],
  },
  {
    id: 'lock-closed',
    name: 'Landing marker, final',
    note: 'The path is fixed. Move clear.',
    views: [...both({ crop: lockCrop, frame: lockAt(true) }), lockView(true)],
  },
  {
    id: 'dive',
    name: 'A full dive',
    row: 'new',
    shape: 'scene',
    note: 'Warning, curve, landing and the flight home.',
    views: [
      ...both({
        crop: [HOME * 8 - 100, row(ALIEN_ROW) - 30, 370, 392],
        loop: DIVE_LOOP,
        pose: WARN + 30,
        me,
        frame: (t) => moment(t, 4, { ...entities(sortie(t)), crew: [pilot(1, { x: HOME + 27 })] }),
      }),
      terminal(46.25, 24.5, diveText, { loop: DIVE_LOOP, pose: WARN + 30 }),
    ],
  },
  {
    id: 'tractor-beam',
    name: 'Tractor beam',
    note: 'The marks near the bottom count down to the capture.',
    views: [
      ...both({
        crop: captorCrop,
        loop: BEAM_TICKS,
        pose: 8,
        frame: (t) => moment(t, 7, entities(captor({ beamUntil: BEAM_TICKS }))),
      }),
      terminal(
        10,
        11.25,
        (screen, t) => {
          const a = captor({})
          const top = BEAM_TOP + LAYOUT.ALIEN_HEIGHT
          const rows = beamRows(top, LAYOUT.PLAYER_Y - top + 1, beamRemaining(BEAM_TICKS, t), t, true)
          screen.print(1.5, 2.625, rows, ROLE_COLORS.captor.bright, '#37194d')
          terminalAlien(screen, a, 1.5, 0.625, 'a')
        },
        { loop: BEAM_TICKS, pose: 8 },
      ),
    ],
  },
  {
    id: 'captive',
    name: 'Captured ship',
    note: 'The captor carries a teammate’s ship. Shoot the captor to free the pilot.',
    views: [
      ...both({
        crop: [HOME * 8 + 28 - 40, row(ALIEN_ROW) - 10, 80, 76],
        follow: inPlace,
        frame: (t) => moment(t, 7, entities(alien('captor', march(t), ALIEN_ROW, { captive: 2 }))),
      }),
      terminal(10, 4.75, (screen, t) => {
        const a = alien('captor', march(t), ALIEN_ROW)
        const x = 1.5
        terminalAlien(screen, a, x, 0.625, formationPose([a]))
        screen.print(x + 1, 2.625, ['\\P2/'], COLORS.player[2])
      }),
    ],
  },
  {
    id: 'rescue',
    name: 'Rescued ship coming home',
    note: 'A freed ship drifts down, then gets a brief shield.',
    views: [
      ...both({
        crop: [424, row(22) - 22, 120, 236],
        loop: 21,
        pose: 6,
        frame: (t) => {
          const y = Math.min(LAYOUT.PLAYER_Y, 22 + t)
          const landed = y === LAYOUT.PLAYER_Y
          const home = landed ? { alive: true, invulnerableUntilTick: 26 } : { alive: false, rescueY: y }
          return moment(t, 7, { crew: [pilot(2, home)] })
        },
      }),
      terminal(
        15,
        14.75,
        (screen, t) => {
          const [top, bottom] = SPRITES.player.a
          screen.print(4, Math.min(9, t) + 1.375, [`v${top.slice(1, -1)}v`, bottom], COLORS.player[2])
        },
        { loop: 21, pose: 6 },
      ),
    ],
  },
]

// ─── Shots, Hits and Explosions ──────────────────────────────────────────────

/** A ship or alien stands for a moment, then is hit. */
function blast(
  [cel, classic]: readonly [number, number],
  wave: number,
  target: () => AlienEntity | UFOEntity,
  crop: Parameters<typeof both>[0]['crop'],
) {
  const frame = (t: number) => moment(t, wave, entities({ ...target(), alive: t < 6 }))
  return both({ crop, loop: cel, pose: 10, frame }, { loop: classic, pose: 8 })
}

function scatter(
  variant: DissolveVariant,
  lines: readonly string[],
  ink: string,
  width = 7,
  after?: readonly string[],
  afterInk = ink,
): View {
  const left = 7.5 - width / 2
  const drop = 0.75 // From where it is played to the middle of the picture.
  let film: ReturnType<DissolveSystem['getCells']>[] | undefined
  return terminal(
    15,
    7.5,
    (screen, t) => {
      if (!film) {
        const system = new DissolveSystem()
        system.spawn(0, 4, width, 2, ink, variant, lines)
        film = Array.from({ length: 20 }, () => {
          system.update()
          return system.getCells().map((c) => ({ ...c }))
        })
      }
      if (t < 6) return screen.print(left, 4 - drop, lines, ink)
      if (after) screen.print(left, 4 - drop, after, afterInk)
      // The terminal draws these every 70 ms, or about two ticks.
      for (const cell of film[Math.floor((t - 6) / 2.1)] ?? [])
        screen.print(left + cell.x, cell.y - drop, [cell.char], cell.color)
    },
    { loop: 26, pose: 12 },
  )
}

const burstCrop = [HOME * 8 + 28 - 60, row(ALIEN_ROW) + 16 - 60, 120, 120] as const
const coreCrop = [HOME * 8 + 28 - 100, row(ALIEN_ROW) + 16 - 90, 200, 180] as const

const SHOT_ROW = 16
const shotCrop = [60 * 8 + 4 - 40, row(SHOT_ROW) + 8 - 36, 80, 72] as const
const textShots = (glyphs: { player: string; alien: string }, whose: 'player' | 'alien', extra: Partial<View> = {}) =>
  whose === 'alien'
    ? terminal(10, 4.5, (screen) => screen.print(4.5, 1.75, [glyphs.alien], '#080d19', '#ff8147'), {
        still: true,
        ...extra,
      })
    : terminal(
        20,
        4.5,
        (screen) => {
          for (const slot of SLOTS) screen.print(slot * 4 - 0.5, 1.75, [glyphs.player], COLORS.bullet.player)
        },
        { still: true, ...extra },
      )

const shots: Graphic[] = [
  {
    id: 'blast-final',
    name: 'Last alien',
    note: 'The last hit gets six ticks to itself before the fireworks and fanfare.',
    views: [
      ...both({
        crop: [HOME * 8 + 28 - 180, row(ALIEN_ROW) + 16 - 180, 360, 360],
        loop: 6 + IMPACT_TICKS,
        pose: 9,
        frame: (t) => (t < 6 ? moment(t, 1, entities(lastTarget)) : clearedFrame(t, 2)),
      }),
      terminal(
        46,
        23,
        (screen, t) => {
          if (t < 6) return screen.print(20, 11, alienFrame(lastTarget, 'a', false), COLORS.alien.squid)
          const hit = finalHitFrame(clearedFrame(t, 2), false)!
          for (const cell of finalHitCells(hit)) {
            screen.print(cell.x - HOME + 20, cell.y - ALIEN_ROW + 11, [cell.text], cell.color)
          }
        },
        { loop: 6 + IMPACT_TICKS, pose: 9 },
      ),
    ],
  },
  {
    id: 'shot-players',
    name: 'Player shots',
    note: 'One colour for each pilot in the browser. The terminal’s are all white.',
    words: 'bullet laser missile',
    views: [
      ...both({
        crop: [404, shotCrop[1], 160, 92],
        frame: (t) =>
          moment(t, 1, {
            ...entities(...SLOTS.map((slot) => shot(`s${slot}`, 50 + slot * 4, SHOT_ROW, `player-${slot}`))),
            crew: SLOTS.map((slot) => pilot(slot, { x: 4 })),
          }),
      }),
      textShots(SPRITES.bullet, 'player'),
      textShots(ASCII_SPRITES.bullet, 'player', { label: 'plain text' }),
    ],
  },
  {
    id: 'shot-alien',
    name: 'Alien shot',
    note: 'The same for every alien, so danger always looks alike.',
    words: 'bullet laser missile enemy',
    views: [
      ...both({
        crop: shotCrop,
        frame: (t) => moment(t, 1, entities(shot('a', 60, SHOT_ROW, null))),
      }),
      textShots(SPRITES.bullet, 'alien'),
      textShots(ASCII_SPRITES.bullet, 'alien', { label: 'plain text' }),
    ],
  },
  {
    id: 'shot-flagship',
    name: 'Flagship cannon shot',
    note: 'A heavier bolt in Cel. The other styles use the ordinary alien shot.',
    words: 'bullet laser missile enemy boss',
    views: both({
      crop: [shotCrop[0], row(SHOT_ROW) + 8 - 100, 80, 150],
      frame: (t) => moment(t, 8, entities(shot('ab_0_e_1_0', 60, SHOT_ROW, null))),
    }),
  },
  {
    id: 'shot-fired',
    name: 'Muzzle flash',
    note: 'The flash at the nose as a shot leaves. Browser only.',
    words: 'firing shoot fire',
    views: both({
      crop: [60 * 8 + 4 - 40, SHIP_TOP - 72, 80, 132],
      loop: 14,
      pose: 4,
      me,
      frame: (t) =>
        moment(t, 1, {
          crew: [pilot(1, { lastShotTick: t < 2 ? -99 : 2 })],
          ...entities(...(t < 2 ? [] : [shot('fired', 60, LAYOUT.PLAYER_Y - t, me)])),
        }),
    }),
  },
  {
    id: 'shot-impact',
    name: 'Shot hitting a barrier',
    note: 'A spark and a flash on the block: an alien’s shot, then yours. Step through it, because it is over in a blink.',
    views: [
      ...both({
        crop: [396, row(LAYOUT.BARRIER_Y) - 44, 160, 120],
        loop: 30,
        pose: 5,
        frame: (t) => {
          const hurt = worn(4).map((s) => {
            const hit =
              (s.offsetX === 2 && s.offsetY === 0 && t >= 6) || (s.offsetX === 0 && s.offsetY === 1 && t >= 20)
            return hit ? { ...s, health: 3 as const } : s
          })
          return moment(t, 1, {
            crew: [pilot(1, { x: 4 })],
            ...entities(
              bunker(hurt),
              ...(t < 6 ? [shot('down', 59, LAYOUT.BARRIER_Y - 6 + t, null)] : []),
              ...(t > 13 && t < 20 ? [shot('up', 53, LAYOUT.BARRIER_Y + 23 - t, me)] : []),
            ),
          })
        },
      }),
      scatter('shimmer', SPRITES.barrier[4], COLORS.barrier[4], 3, SPRITES.barrier[3], COLORS.barrier[3]),
    ],
  },
  {
    id: 'blast-alien',
    name: 'Alien explosion',
    note: 'Debris takes the alien’s colours. Most terminal aliens just vanish.',
    views: [
      ...blast([27, 22], 1, () => alien('squid', HOME, ALIEN_ROW), burstCrop),
      scatter('dissolve', SPRITES.alien.squid.a, COLORS.alien.squid),
    ],
  },
  {
    id: 'blast-saucer',
    name: 'Saucer explosion',
    note: 'When you hit the mystery saucer.',
    views: [
      ...blast([27, 22], 1, () => ({ ...saucer, x: HOME, y: ALIEN_ROW }), burstCrop),
      scatter('ufo_explosion', SPRITES.ufo.a, '#ff55ff'),
    ],
  },
  {
    id: 'blast-ship',
    name: 'Ship explosion',
    note: 'Your own ship. The browser also shakes the screen and tints it red for a moment.',
    views: [
      ...both(
        {
          crop: [60 * 8 + 4 - 80, SHIP_TOP - 64, 160, 136],
          loop: 28,
          pose: 9,
          me,
          frame: (t) => moment(t, 1, { crew: [pilot(1, t < 6 ? {} : { alive: false, lives: 2 })] }),
        },
        { loop: 22, pose: 8 },
      ),
      scatter('shrapnel', SPRITES.player.a, COLORS.player[1]),
    ],
  },
  {
    id: 'blast-wing',
    name: 'Flagship wing explosion',
    note: 'When an armour section breaks off.',
    views: blast(
      [33, 22],
      8,
      () => ({ ...flagship(undefined, [1])[0], x: HOME, y: ALIEN_ROW, hp: undefined }),
      burstCrop,
    ),
  },
  {
    id: 'blast-core',
    name: 'Flagship core explosion',
    note: 'The biggest blast in the game.',
    views: blast(
      [33, 22],
      8,
      () => ({ ...flagship(undefined, [2])[0], x: HOME, y: ALIEN_ROW, hp: undefined }),
      coreCrop,
    ),
  },
]

// ─── Barriers ────────────────────────────────────────────────────────────────

const bunker = (segments: BarrierSegment[], x = 52): BarrierEntity => ({ kind: 'barrier', id: `b${x}`, x, segments })
const worn = (health: 1 | 2 | 3 | 4) => createBarrierSegments().map((s) => ({ ...s, health }))

type Sprites = typeof SPRITES | typeof ASCII_SPRITES
function terminalBarrier(screen: Screen, segments: BarrierSegment[], x: number, y: number, sprites: Sprites) {
  for (const { offsetX, offsetY, health } of segments) {
    if (health !== 0) screen.print(x + offsetX * 3, y + offsetY * 2, sprites.barrier[health], COLORS.barrier[health])
  }
}

function barrier(id: string, name: string, note: string, segments: BarrierSegment[]): Graphic {
  const crop = [52 * 8 - 20, row(LAYOUT.BARRIER_Y) - 10, 160, 84] as const
  const text = (sprites: Sprites) => (screen: Screen) => terminalBarrier(screen, segments, 2.5, 0.625, sprites)
  return {
    id,
    name,
    note,
    views: [
      ...both({ crop, still: true, frame: () => moment(1, 1, entities(bunker(segments))) }),
      terminal(20, 5.25, text(SPRITES), { still: true }),
      terminal(20, 5.25, text(ASCII_SPRITES), { still: true, label: 'plain text' }),
    ],
  }
}

const barriers: Graphic[] = [
  barrier('barrier-4', 'Barrier, undamaged', 'Every block can take four hits.', worn(4)),
  barrier('barrier-3', 'Barrier, one hit each', 'Three hits left in every block.', worn(3)),
  barrier('barrier-2', 'Barrier, two hits each', 'Two hits left in every block.', worn(2)),
  barrier('barrier-1', 'Barrier, nearly gone', 'One hit left in every block.', worn(1)),
  barrier(
    'barrier-mixed',
    'Barrier, partly shot away',
    'How cover looks in a real fight.',
    createBarrierSegments().map((s, i) => ({ ...s, health: ([4, 2, 0, 1, 3, 4, 3, 0, 2] as const)[i] ?? 4 })),
  ),
]

// ─── Waves and Titles ────────────────────────────────────────────────────────

const WAVES = [1, 2, 3, 4, 5, 6, 7, 8] as const

/** The wave exactly as the server deals it, with cover and a pilot. */
function field(wave: number, crew = [pilot(1)]): GameState {
  const state = moment(0, wave, { crew, nextEntityId: 1 })
  const fleet = createWave(state, getScaledConfig(crew.length, wave, DEFAULT_DIFFICULTY))
  const cover = [23, 53, 83].map((x) => bunker(worn(4), x))
  return { ...state, score: 1240 * wave, entities: [...fleet, ...cover] }
}

// The terminal's playfield without its score line. The stars and sprites are its own.
const border = ({ print }: Screen, ink: string) => {
  print(0, 0, [`┌${'─'.repeat(118)}┐`, ...Array.from({ length: 32 }, () => '│'), `└${'─'.repeat(118)}┘`], ink)
  print(
    119,
    1,
    Array.from({ length: 32 }, () => '│'),
    ink,
  )
}
function terminalScene(wave: number, over: Partial<View> & { hurt?: number } = {}): View {
  const { hurt, ...view } = over
  const start = field(wave)
  const sky = new StarfieldSystem({ width: 120, height: 34, density: 0.015, unicode: true })
  return terminal(
    120,
    34,
    (still, t) => {
      const shift = hurt === undefined ? 0 : ([1, -1, 1, -1][t - hurt] ?? 0)
      const screen: Screen = { ...still, print: (x, ...rest) => still.print(x + shift, ...rest) }
      for (const s of sky.getCells(t, wave)) screen.print(Math.floor(starX(s, t, 120)), s.y, [s.char], s.color)
      const red = hurt !== undefined && t >= hurt && t < hurt + 6
      border(screen, red ? COLORS.ui.error : COLORS.ui.border)
      const step = wave === 6 ? 0 : 2 * (Math.floor(t / 18) % 2)
      const fleet = start.entities.filter((e) => e.kind === 'alien').map((a) => ({ ...a, x: a.x + step }))
      for (const a of fleet) {
        terminalAlien(screen, a, a.x, a.y - 2, formationPose(fleet, t))
        if (a.hp)
          screen.print(
            Math.floor(a.x + 3.5 - `[${a.hp}]`.length / 2),
            a.y,
            [`[${a.hp}]`],
            ROLE_COLORS[a.role ?? 'wing'].bright,
          )
      }
      for (const e of start.entities) {
        if (e.kind === 'barrier') terminalBarrier(screen, e.segments, e.x, LAYOUT.BARRIER_Y - 2, SPRITES)
      }
      if (hurt !== undefined && t >= hurt) screen.print(57, LAYOUT.PLAYER_Y - 1, [' - + - '], COLORS.ui.label)
      else drawShip(screen, 1, 57, LAYOUT.PLAYER_Y - 2)
      screen.print(60, LAYOUT.PLAYER_Y, ['^P1'], '#080d19', COLORS.player[1])
    },
    view,
  )
}

const WHATS_NEW = {
  1: 'Seven columns in the first solo wave. Cel starts under the blue sky.',
  2: 'The fleet grows to nine columns.',
  3: 'The full eleven columns.',
  4: 'Divers join the front.',
  5: 'Hunters, escorts, a commander and splitters. Classic starts to redraw its aliens.',
  6: 'Weavers loop across the sky and never fire. Cel moves to the red sky.',
  7: 'Captors bring the tractor beam. Classic ships are redrawn.',
  8: 'Five armoured sections in one hull. Cel moves to the space station.',
}
const scenes: Graphic[] = WAVES.map((wave) => {
  const start = field(wave)
  return {
    id: `scene-${wave}`,
    name: `Wave ${wave}: ${titled(waveTitle(wave))}`,
    note: WHATS_NEW[wave],
    views: [
      ...both({
        crop: FULL,
        scene: true,
        me,
        frame: (tick) => {
          const step = 2 * (Math.floor(tick / 18) % 2)
          const list = start.entities.map((e) => (e.kind === 'alien' && wave !== 6 ? { ...e, x: e.x + step } : e))
          return { ...start, tick, entities: list }
        },
      }),
      terminalScene(wave),
    ],
  }
})

scenes.push({
  id: 'hurt',
  name: 'Screen when you are hit',
  note: 'The browser shakes and turns red. The terminal shakes and its border turns red.',
  words: 'damage shake flash',
  views: [
    ...both({
      crop: FULL,
      scene: true,
      me,
      loop: 40,
      pose: 8,
      hurt: 6,
      frame: (t) => ({ ...field(3), tick: t, players: { [me]: pilot(1, t < 6 ? {} : { alive: false, lives: 2 }) } }),
    }),
    terminalScene(3, { loop: 40, pose: 8, hurt: 6 }),
  ],
})

function terminalTitle(wave: number): View {
  const digits = composeDigits(wave)
  const title = waveTitle(wave)
  const brief = waveBrief(wave)
  const colours = gradientMultiline(digits.text, getWaveGradient(wave))
  const [, accent] = waveColors(wave)
  const contentWidth = Math.max(digits.width, title.length, brief.length) + 4
  const contentHeight = digits.height + 6
  const [boxWidth, boxHeight] = [Math.max(contentWidth + 6, 72), 27]
  const [left, top] = [Math.floor((120 - boxWidth) / 2), 4]
  const middle = (text: string) => Math.floor((120 - text.length) / 2)
  const y = top + Math.floor((boxHeight - contentHeight) / 2)
  let border: WaveBorderAnimation | undefined
  let drawn = -1
  return terminal(120, 36, (screen, tick) => {
    border ??= new WaveBorderAnimation({
      boxWidth,
      boxHeight,
      waveNumber: wave,
      contentWidth,
      contentHeight,
      innerPadding: Math.floor((boxWidth - contentWidth) / 2) - 1,
    })
    // The terminal moves it every 47 ms. Two paintings in three is close.
    if (drawn < 0 || (tick !== drawn && tick % 3)) border.update()
    drawn = tick
    for (const c of border.getCells()) screen.print(left + c.x, top + c.y, [c.char], c.color)
    screen.print(middle('WAVE'), y, ['WAVE'], accent)
    screen.gradient(Math.floor((120 - digits.width) / 2), y + 2, colours)
    screen.print(middle(title), y + 3 + digits.height, [title], accent)
    screen.print(middle(brief), y + 5 + digits.height, [brief], '#ffffff')
  })
}

const { EXIT_TICKS, HOLD_TICKS, REVEAL_TICKS } = WIPE_TIMING
const lastTarget = alien('squid', HOME, ALIEN_ROW)
function clearedFrame(tick: number, wave: number): GameState {
  const { id, x, y } = lastTarget
  return moment(tick, wave, {
    status: 'wipe_exit',
    wipeTicksRemaining: EXIT_TICKS - (tick - 6),
    finalHit: { id, x, y, tick: 6 },
  })
}
/** From the last kill to the next wave's first moment. */
function change(next: number) {
  const old = field(next - 1)
  const fresh = field(next)
  const cleared = { ...old, wave: next, entities: old.entities.filter((e) => e.kind !== 'alien') }
  return (tick: number): GameState => {
    if (tick < 6) return { ...cleared, wave: next - 1, tick, entities: [...cleared.entities, lastTarget] }
    let t = tick - 6
    if (t < EXIT_TICKS)
      return { ...clearedFrame(tick, next), players: old.players, score: old.score, entities: cleared.entities }
    t -= EXIT_TICKS
    const wipe = { ...fresh, tick, wipeWaveNumber: next }
    if (t < HOLD_TICKS) return { ...wipe, status: 'wipe_hold', wipeTicksRemaining: HOLD_TICKS - t }
    t -= HOLD_TICKS
    if (t < REVEAL_TICKS) return { ...wipe, status: 'wipe_reveal', wipeTicksRemaining: REVEAL_TICKS - t }
    return { ...fresh, tick }
  }
}

const nightSky = new StarfieldSystem({ width: 120, height: 34, density: 0.015, unicode: true })
function clearText(screen: Screen, next: number, t: number) {
  const state = clearedFrame(t + 6, next)
  for (const s of nightSky.getCells(t, displayedWave(state)))
    screen.print(Math.floor(starX(s, t, 120)), s.y, [s.char], s.color)
  border(screen, COLORS.ui.border)
  for (const x of [23, 53, 83]) terminalBarrier(screen, worn(4), x, LAYOUT.BARRIER_Y - 2, SPRITES)
  drawShip(screen, 1, 57, LAYOUT.PLAYER_Y - 2)
  screen.print(60, LAYOUT.PLAYER_Y, ['^P1'], '#080d19', COLORS.player[1])
  const hit = finalHitFrame(state, false)
  if (hit) for (const cell of finalHitCells(hit)) screen.print(cell.x, cell.y, [cell.text], cell.color)
  const remaining = clearCountdown(state)
  if (remaining === null) return
  const clear = waveClearFrame(next, remaining, false)
  for (const spark of clear.sparks) {
    const char = spark.alpha < 0.5 ? '.' : spark.id % 2 === 0 ? '*' : '+'
    screen.print(Math.round(spark.x * 120), Math.round(spark.y * 34), [char], spark.color)
  }
  const title = clearTitle(next)
  if (clear.alpha > 0) screen.print(Math.floor((120 - title.length) / 2), 17, [title], clear.color, '#080d19')
}

const titles: Graphic[] = [
  ...WAVES.map((wave) => ({
    id: `title-${wave}`,
    name: `Wave ${wave} title: ${titled(waveTitle(wave))}`,
    views: [
      ...both({
        crop: FULL,
        scene: true,
        frame: (t) =>
          moment(t, wave, { status: 'wipe_hold', wipeWaveNumber: wave, wipeTicksRemaining: HOLD_TICKS - 12 }),
      }),
      terminalTitle(wave),
    ],
  })),
  ...(
    [
      ['title-cleared', 'Wave cleared', 'Fireworks after the last alien falls.', 3],
      ['title-chapter', 'Chapter cleared', 'The same moment after each flagship, every eighth wave.', 9],
    ] as const
  ).map(([id, name, note, wave]) => ({
    id,
    name,
    note,
    views: [
      ...both({
        crop: FULL,
        scene: true,
        loop: EXIT_TICKS,
        pose: 24,
        frame: (t) => change(wave)(t + 6),
      }),
      terminal(120, 34, (screen, t) => clearText(screen, wave, t), { loop: EXIT_TICKS, pose: 24 }),
    ],
  })),
  {
    id: 'title-change',
    name: 'Wave change, start to finish',
    note: 'Cleared, title, the new fleet flying in, then FIGHT! The terminal has the same steps.',
    views: both({
      crop: FULL,
      scene: true,
      me,
      loop: 6 + EXIT_TICKS + HOLD_TICKS + REVEAL_TICKS + 36,
      pose: 116,
      frame: change(5),
    }),
  },
]

// ─── Score Line ──────────────────────────────────────────────────────────────

const hudCrew = (count: number) =>
  SLOTS.slice(0, count).map((slot) =>
    pilot(slot, {
      name: ['Ada', 'Ben', 'Cleo', 'Dev'][slot - 1],
      x: slot * 24,
      kills: 31 - slot * 6,
      lives: count > 2 ? 5 - slot : 3,
    }),
  )

// The terminal's two text lines, laid out as client/src/components/GameScreen.tsx does.
type Run = [text: string, ink: string]
function runs(screen: Screen, x: number, list: Run[]) {
  let at = x
  for (const [text, ink] of list) {
    screen.print(at, 0.5, [text], ink)
    at += [...text].length
  }
}
const long = (list: Run[]) => list.reduce((n, [text]) => n + [...text].length, 0)
function topLine(screen: Screen, state: GameState) {
  const crew = Object.values(state.players)
  const [you] = crew
  const { ui } = COLORS
  const status = localStatus(you, state.tick, state.config.tickIntervalMs)
  runs(screen, 1, [
    ['VADERS  ', ui.title],
    [`${state.mode === 'solo' ? 'SOLO' : `${crew.length}P CO-OP`}  `, ui.label],
    [`YOU ^P${you.slot}  `, COLORS.player[you.slot]],
    [status, ui.warning],
  ])
  const right = Object.values(tallies(state)).flat()
  runs(screen, 119 - long(right), right)
}
/** The right half of the top line, piece by piece. */
function tallies(state: GameState) {
  const { ui } = COLORS
  const [{ lives }] = Object.values(state.players)
  return {
    score: [[`SCORE:${String(state.score).padStart(6, '0')}  `, ui.score]] as Run[],
    wave: [[`WAVE:${state.wave}  `, ui.wave]] as Run[],
    lives: [
      [`LIVES ${'♥'.repeat(lives)}`, ui.lives],
      ['♡'.repeat(Math.max(0, state.maxLives - lives)), ui.label],
    ] as Run[],
  }
}
/** What the bottom line says of one pilot, in this many cells. */
function pilotRuns(p: Player, tick: number, width: number): Run[] {
  const status = p.id === me ? '' : shipStatus(p, tick)
  const tag = `${p.id === me ? '^' : ''}P${p.slot} `
  const stats = `:${p.kills} ♥${p.lives}`
  const name = (status || p.name).slice(0, width - 1 - tag.length - stats.length)
  const ink = COLORS.player[p.slot]
  return [
    [tag, ink],
    [name, status ? COLORS.ui.warning : ink],
    [stats, COLORS.ui.label],
  ]
}
function bottomLine(screen: Screen, state: GameState) {
  const crew = Object.values(state.players)
  const keys = `Arrows Move SPACE Shoot M/N Mute X ${crew.length > 1 ? 'Menu' : 'End'} Q Quit`
  runs(screen, 1, [[keys, COLORS.ui.label]])
  const width = Math.floor(72 / crew.length)
  for (const [i, p] of crew.entries()) {
    const text = pilotRuns(p, state.tick, width)
    runs(screen, 119 - (crew.length - 1 - i) * width - long(text), text)
  }
}

const scoreLines: Graphic[] = [1, 2, 3, 4].flatMap((count): Graphic[] => {
  const crew = hudCrew(count)
  const max = count === 1 ? 3 : count === 2 ? 4 : 5
  const frame = (tick: number) => moment(tick, 5, { crew, score: 4820, maxLives: max, lives: max })
  const people = count === 1 ? 'solo' : `${count} players`
  const state = frame(0)
  const line = (scale: number, height: number, label?: string) =>
    both({ crop: [0, 0, 960, height], scene: true, me, scale, label, frame })
  return [
    {
      id: `score-${count}`,
      name: `Score line, ${people}`,
      note:
        count === 1
          ? 'Your ship, score, wave and lives.'
          : 'Each pilot’s kills and lives, the wave and the team’s score.',
      shape: 'strip',
      words: 'hud lives hearts kills status',
      views: [
        ...line(1, 48),
        ...line(0.5, 56, 'on a phone'),
        terminal(120, 2, (screen) => topLine(screen, state), { still: true, label: 'top line' }),
        terminal(120, 2, (screen) => bottomLine(screen, state), { still: true, label: 'bottom line' }),
      ],
    },
  ]
})

/** One piece of the score line on its own, cut from where the game draws it. */
function scorePiece(piece: string, count: number, name: string, note: string, text?: Run[], lost = 0): Graphic {
  const max = count === 1 ? 3 : count === 2 ? 4 : 5
  const crew = hudCrew(count).map((p) => (lost ? { ...p, lives: max - lost } : p))
  const state = (tick: number) => moment(tick, 5, { crew, score: 4820, maxLives: max, lives: max - lost })
  const id = `score-${piece}`
  return {
    id,
    name,
    note,
    words: `hud status ${piece === 'lives' ? 'hearts' : ''}`,
    views: [
      ...(['cel', 'classic'] as const).flatMap((look) => {
        const [x, , w] =
          scoreLine(state(0), look, false).find((part) => part.of === id && part.key !== 'line')?.box ?? []
        if (x === undefined || w === undefined) return []
        const crop = [Math.floor(x * 8) - 2, 0, Math.ceil(w * 8) + 4, look === 'cel' ? 30 : 44] as const
        return playfield(look, { crop, scene: 'hud', me, frame: state })
      }),
      ...(text
        ? [terminal(Math.ceil((long(text) + 2) / 5) * 5, 2, (screen) => runs(screen, 1, text), { still: true })]
        : []),
    ],
  }
}
const inWords = moment(0, 5, { crew: [{ ...hudCrew(1)[0], lives: 2 }], score: 4820, maxLives: 3, lives: 2 })
scoreLines.push(
  scorePiece('score', 1, 'Score', 'Your points, or the team’s.', tallies(inWords).score),
  scorePiece('wave', 1, 'Wave number', 'Which wave this is.', tallies(inWords).wave),
  scorePiece('lives', 1, 'Lives', 'Ships left. The empty hearts are ships you lost.', tallies(inWords).lives, 1),
  scorePiece('badge', 1, 'Player badge', 'Which ship is yours. The terminal writes “YOU ^P1”.', [
    ['YOU ^P1', COLORS.player[1]],
  ]),
  scorePiece('kills', 4, 'Kills', 'What each pilot has shot, in a team game.', pilotRuns(hudCrew(4)[1], 0, 24)),
  scorePiece('team', 2, 'Team score', 'What the team has scored together.'),
)

// ─── Skies ───────────────────────────────────────────────────────────────────

const sky = (wave: number) => ({
  crop: [0, 50, 960, 526] as const,
  scene: true,
  frame: (t: number) => moment(t, wave),
})
const stars = (wave: number) => {
  const field = new StarfieldSystem({ width: 120, height: 34, density: 0.015, unicode: true })
  return terminal(120, 34, (screen, t) => {
    for (const s of field.getCells(t, wave)) screen.print(Math.floor(starX(s, t, 120)), s.y, [s.char], s.color)
  })
}

/** A tick whose shooting star crosses the middle of the sky. */
const METEOR = 900

const skies: Graphic[] = [
  ...(
    [
      ['blue', 'Blue sky', 'Waves 1 to 5.', 1],
      ['red', 'Red sky', 'Waves 6 and 7.', 6],
      ['station', 'Space station sky', 'Wave 8, behind the flagship.', 8],
    ] as const
  ).map(([id, name, note, wave]) => ({
    id: `sky-${id}`,
    name,
    note,
    views: [playfield('cel', sky(wave))],
  })),
  {
    id: 'stars',
    name: 'Starfield',
    note: 'Classic adds glowing clouds and a distant planet. The stars take a faint tint from each wave’s colour.',
    words: 'planet nebula space background',
    views: [playfield('classic', sky(1)), stars(1)],
  },
  {
    id: 'shooting-star',
    name: 'Shooting star',
    note: 'Classic only. One crosses the sky about every five seconds.',
    words: 'meteor comet',
    views: [
      playfield('classic', {
        crop: [0, 50, 960, 526],
        scene: true,
        loop: 26,
        pose: 8,
        frame: (t) => moment(t + METEOR, 1),
      }),
    ],
  },
]

// ─── Menus ───────────────────────────────────────────────────────────────────

const plain = (width: number, height: number, paint: View['paint'], over: Partial<View> = {}): View => ({
  look: 'cel',
  width,
  height,
  ...over,
  paint(ctx, tick) {
    ctx.fillStyle = GROUND[over.look ?? 'cel']
    ctx.fillRect(0, 0, width, height)
    paint(ctx, tick)
  },
})

// The hero painters clear their canvas first, so give them one of their own.
function aside(width: number, height: number, draw: (ctx: CanvasRenderingContext2D, tick: number) => void): View {
  let canvas: HTMLCanvasElement | undefined
  return plain(width, height, (ctx, tick) => {
    canvas ??= Object.assign(document.createElement('canvas'), { width: width * 2, height: height * 2 })
    const own = canvas.getContext('2d')
    if (!own) return
    own.setTransform(2, 0, 0, 2, 0, 0)
    own.clearRect(0, 0, width, height)
    draw(own, tick)
    ctx.drawImage(canvas, 0, 0, width, height)
  })
}

const logoText = (text: string, cols: number) =>
  terminal(cols, 8, (screen) => screen.gradient(2, 1, gradientMultiline(text, GRADIENT_PRESETS.vaders)), {
    still: true,
  })

const LETTERING = {
  LOBBY: 'While a team gathers.',
  'GET READY': 'Replaces “Lobby” for the last second before launch.',
  'GAME OVER': 'Above the results.',
  VICTORY: 'Drawn and ready, but the game has no win yet.',
  CONTROLS: 'Above the list of keys.',
  MENU: 'The pause menu on a phone.',
}

const menus: Graphic[] = [
  ...SLOTS.map((slot) => ({
    id: `portrait-${slot}`,
    name: `Player ${slot} portrait (${shipNames[slot]})`,
    note: 'For the lobby and results. The engines light when a pilot is ready.',
    shape: 'portrait' as const,
    views: [
      { ...aside(190, 184, (ctx, t) => void drawCelPortrait(ctx, slot, 190, 165, t, true)), label: 'ready' },
      {
        ...aside(190, 184, (ctx) => void drawCelPortrait(ctx, slot, 190, 165, 0, false)),
        label: 'waiting',
        still: true,
      },
    ],
  })),
  {
    id: 'logo',
    name: 'Vaders logo',
    note: 'The top of the launch screen.',
    views: [
      plain(800, 160, (ctx) => drawCelLogo(ctx, 400, 80, 740), { still: true }),
      plain(
        800,
        160,
        (ctx) => {
          const width = 'VADERS'.length * 56 * 1.9
          const fill = ctx.createLinearGradient(400 - width / 2, 0, 400 + width / 2, 0)
          fill.addColorStop(0, '#00ffff')
          fill.addColorStop(0.5, '#ff55ff')
          fill.addColorStop(1, '#ffff00')
          ctx.fillStyle = fill
          ctx.font = `56px ${FONT_DISPLAY}`
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          for (const [i, letter] of [...'VADERS'].entries()) ctx.fillText(letter, 400 + (i - 2.5) * 110, 84)
        },
        { look: 'classic', still: true },
      ),
      logoText(LOGO_ASCII, 54),
      { ...logoText(ASCII_LOGO, 36), label: 'plain text' },
    ],
  },
  ...Object.entries(LETTERING).map(([text, note]) => ({
    id: `lettering-${text.toLowerCase().replace(' ', '-')}`,
    name: `“${titled(text)}” heading`,
    note,
    views: [
      plain(
        850,
        130,
        (ctx) => {
          ctx.save()
          ctx.translate(425, 66)
          ctx.scale(0.5, 0.5)
          drawCelTitle(ctx, text, 0)
          ctx.restore()
        },
        { still: true },
      ),
    ],
  })),
  {
    id: 'heroes-launch',
    name: 'Launch screen art',
    note: 'The menu sits between the pilots and the fleet.',
    views: [aside(900, 900, (ctx, t) => drawCelHeroes(ctx, 900, 900, t, false, 'launch', 60))],
  },
  {
    id: 'heroes-results',
    name: 'Results screen art',
    note: 'The fleet that won, around the final score.',
    views: [aside(900, 900, (ctx, t) => drawCelHeroes(ctx, 900, 900, t, false, 'defeat', 60))],
  },
]

// ─── Messages ────────────────────────────────────────────────────────────────

function said(look: Look, message: Message): View {
  if (look !== 'terminal') return { look, width: 500, height: 84, still: true, message, paint() {} }
  const text = message.award ? message.text : ` ${message.text} `
  const [ink, paper] = message.award ? [COLORS.ui.score, '#080d19'] : [COLORS.ui.selectedText, '#262138']
  return terminal(52, 4.375, (screen) => screen.print((52 - text.length) / 2, 1.6875, [text], ink, paper), {
    still: true,
  })
}
const captive = {
  ...entities(alien('captor', HOME, ALIEN_ROW, { captive: 2, captiveUntil: 150 })),
  crew: [pilot(1), pilot(2, { alive: false, captured: true })],
}
const alone = { teamStats, crew: [pilot(1), pilot(2, { alive: false, lives: 0 })] }

const messages: Graphic[] = (
  [
    ['captured', 'Teammate captured', 'A tractor beam takes a ship.', 'P2 CAPTURED  /  SHOOT THE CAPTOR', 'capture'],
    ['captive', 'Rescue timer', 'How long is left to free them.', chapterBanner(moment(1, 7, captive))],
    ['rescued', 'Teammate rescued', 'You shoot the captor.', 'P1 RESCUED P2', 'rescue'],
    ['freed', 'Pilot freed', 'A captor falls without a rescuer.', 'P2 FREED', 'rescue'],
    ['lost', 'Rescue failed', 'The timer runs out.', 'P2 LOST  /  RESCUE FAILED', 'warning'],
    [
      'commander',
      'Commander destroyed',
      'The fleet stops firing for a while.',
      'COMMANDER DOWN  /  FLEET DISRUPTED',
      'warning',
    ],
    ['saved', 'Teammate saved', 'You shoot a diver aimed at someone else.', 'P1 SAVED P2  +50', 'intercept'],
    ['last-stand', 'Last stand', 'One pilot is left in a team game.', chapterBanner(moment(1, 5, alone))],
    ['squad', 'Squad saved', 'The last pilot clears the wave.', 'P1 SAVED THE SQUAD', 'award'],
    ['perfect', 'Perfect wave', 'A team clears a wave without losing a ship.', 'PERFECT WAVE!', 'award'],
  ] as const
).map(([id, name, note, text, kind]) => {
  const message: Message = kind === 'award' ? { text, award: true } : { text, kind }
  return {
    id: `message-${id}`,
    name,
    note,
    words: text,
    views: (['cel', 'classic', 'terminal'] as const).map((look) => said(look, message)),
  }
})

/** What is heard with it, and a wave that is sure to have it. */
const HEARD: Record<string, SoundId[]> = {
  'ship-1': ['shoot', 'player_died'],
  'alien-saucer': ['ufo'],
  'flagship-hit': ['armour_hit'],
  'dive-warning': ['dive_warning'],
  'tractor-beam': ['beam_warning'],
  captive: ['capture'],
  rescue: ['rescue'],
  'shot-players': ['shoot'],
  'shot-fired': ['shoot'],
  'blast-alien': ['alien_killed'],
  'blast-final': ['final_hit'],
  'blast-ship': ['player_died'],
  'message-captured': ['capture'],
  'message-rescued': ['rescue'],
  'message-saved': ['intercept'],
  'title-cleared': ['wave_complete'],
  'title-chapter': ['wave_complete'],
  'heroes-results': ['game_over'],
}
const FOUND: [RegExp, wave: number][] = [
  [/^(dive-warning|lock-|dive$)/, 4],
  [/^(tractor-beam|captive|rescue)$/, 7],
  [/^(flagship-|shot-flagship|blast-(wing|core)|sky-station)/, 8],
  [/^sky-red$/, 6],
]
const about = (graphic: Graphic): Graphic => {
  const wave =
    Number(/^(?:scene|title)-(\d)$/.exec(graphic.id)?.[1]) ||
    roster.find(({ kind }) => graphic.id === `alien-${kind}`)?.first ||
    FOUND.find(([like]) => like.test(graphic.id))?.[1]
  return { ...graphic, wave, sounds: HEARD[graphic.id] }
}

export const SECTIONS: Section[] = [
  { id: 'aliens', title: 'Aliens', words: 'enemy enemies invader', list: aliens.map(about) },
  { id: 'flagship', title: 'Flagship', words: 'enemy boss', list: [0, 6, 7, 1, 2, 3, 4, 5].map((i) => about(boss[i])) },
  { id: 'ships', title: 'Player ships', short: 'Ships', list: ships.map(about) },
  {
    id: 'attacks',
    title: 'Special attacks',
    short: 'Attacks',
    list: [0, 1, 2, 5, 3, 4, 6].map((i) => about(attacks[i])),
  },
  { id: 'effects', title: 'Shots and explosions', short: 'Explosions', list: shots.map(about) },
  { id: 'barriers', title: 'Barriers', words: 'shelter shield cover bunker', list: barriers.map(about) },
  { id: 'score', title: 'Score line', list: scoreLines.map(about) },
  { id: 'messages', title: 'Messages', words: 'banner callout text', list: messages.map(about) },
  { id: 'waves', title: 'Waves in play', short: 'Waves', list: scenes.map(about) },
  { id: 'titles', title: 'Wave titles', list: titles.map(about) },
  { id: 'skies', title: 'Skies', words: 'sky background space', list: skies.map(about) },
  { id: 'menus', title: 'Menu art', short: 'Menus', list: menus.map(about) },
]

/** The strip across the top of the page: four pilots facing a mixed fleet. */
export const PARADE: View = playfield('cel', {
  crop: [0, 292, 960, 268],
  scene: true,
  frame: (tick) => {
    const step = 2 * (Math.floor(tick / 18) % 2)
    const line: Kind[] = ['squid', 'commander', 'hunter', 'captor', 'splitter', 'octopus']
    const second: Kind[] = ['escort', 'crab', 'diver', 'weaver', 'crab', 'escort']
    const fleet = [line, second].flatMap((kinds, r) =>
      kinds.map((kind, c) => alien(kind, 60 + c * 9 + step, 20 + r * 3, { row: 1 + r, col: c, id: `${r}-${c}` })),
    )
    return moment(tick, 1, {
      ...entities(...fleet),
      crew: SLOTS.map((slot) => pilot(slot, { x: 62 + (slot - 1) * 14 })),
    })
  },
})
