// Every picture in the game, by its plain name. The test beside this file
// fails if an alien, a ship or a drawing on a sheet has no row here.
import { DissolveSystem, type DissolveVariant } from '../../../client-core/src/animation/dissolve'
import { beamRemaining } from '../../../client-core/src/animation/encounters'
import { formationPose } from '../../../client-core/src/animation/formation'
import { getWaveGradient, GRADIENT_PRESETS, gradientMultiline } from '../../../client-core/src/animation/gradient'
import { StarfieldSystem, starX } from '../../../client-core/src/animation/starfield'
import { WaveBorderAnimation } from '../../../client-core/src/animation/waveBorder'
import { waveColors } from '../../../client-core/src/animation/waveTheme'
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
import {
  batteryPorts,
  BEAM_TICKS,
  COMMIT_TICKS,
  DIVE_TICKS,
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
import {
  alien,
  both,
  entities,
  flagship,
  FLAGSHIP_CENTRE,
  GROUND,
  HOME,
  isClassic,
  march,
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
  note: string
  views: View[]
  /** How much of the page a row takes. Unset, it is a name with small tiles beside it. */
  shape?: 'wide' | 'strip' | 'card' | 'half'
}
export interface Section {
  id: string
  title: string
  /** For the links at the top. */
  short?: string
  list: Graphic[]
}

const SLOTS = [1, 2, 3, 4] as const
const SHIP_TOP = LAYOUT.PLAYER_Y * 8 * 2
const row = (y: number) => y * 16

// ─── Ships ───────────────────────────────────────────────────────────────────

const shipCrop = [60 * 8 + 4 - 60, SHIP_TOP - 28, 120, 90] as const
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
      terminal(15, 5.625, (screen) => drawShip(screen, slot, 4, 2), { still: true }),
      terminal(15, 5.625, (screen) => drawShip(screen, slot, 4, 2, true), { still: true, label: 'plain text' }),
    ],
  }
})

const stackCrop = [400, SHIP_TOP - 28, 168, 126] as const
const wideShipCrop = [404, SHIP_TOP - 28, 160, 108] as const
const me = 'player-1'

ships.push(
  {
    id: 'ship-marker',
    name: 'Your ship’s marker',
    note: 'The white arrowhead on your own ship. Other pilots don’t see it.',
    views: [
      ...both({ crop: shipCrop, me, frame: (t) => moment(t, 1, { crew: [pilot(1)] }) }),
      terminal(
        15,
        6,
        (screen) => {
          drawShip(screen, 1, 4, 1)
          screen.print(7, 3, ['^P1'], '#080d19', COLORS.player[1])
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
        6,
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
    note: 'The engines, or the whole hull in Classic, blink red on your last life.',
    views: both({ crop: shipCrop, me, frame: (t) => moment(t, 1, { crew: [pilot(1, { lives: 1 })] }) }),
  },
  {
    id: 'ship-stack',
    name: 'Ships in the same place',
    note: 'Pilots can overlap. Numbers and coloured edges keep them apart.',
    views: both({
      crop: stackCrop,
      me,
      frame: (t) => moment(t, 1, { crew: SLOTS.map((slot) => pilot(slot, { x: 58 + slot })) }),
    }),
  },
  {
    id: 'ship-last-stand',
    name: 'Last stand glow',
    note: 'A gold pulse around the only pilot left in a team game.',
    views: both({
      crop: wideShipCrop,
      me,
      frame: (t) => moment(t, 1, { teamStats, crew: [pilot(1), pilot(2, { alive: false, lives: 0, x: 20 })] }),
    }),
  },
  {
    id: 'ship-respawn',
    name: 'Respawn countdown',
    note: 'Shown where your next ship will appear.',
    views: both({
      crop: [364, SHIP_TOP + 22, 240, 66],
      me,
      loop: 32,
      frame: (t) => moment(t, 1, { crew: [pilot(1, { alive: false, lives: 2, respawnAtTick: 31 })] }),
    }),
  },
)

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
const alienCrop = [HOME * 8 + 28 + 8 - 60, row(ALIEN_ROW) - 24, 120, 80] as const

function terminalAlien(screen: Screen, a: AlienEntity, x: number, y: number, pose: 'a' | 'b', braille = true) {
  const { bright, dark } = (a.role && ROLE_COLORS[a.role]) ?? GRADIENT_COLORS.alien[a.type]
  screen.print(x, y, alienFrame(a, pose, braille), [bright, dark])
}

type Kind = AlienRole | ClassicAlienType
const roster: { kind: Kind; name: string; note: string; from: number }[] = [
  { kind: 'squid', name: 'Squid', note: 'Top row of the fleet.', from: 8 },
  { kind: 'crab', name: 'Crab', note: 'The two rows below the squids.', from: 7 },
  { kind: 'octopus', name: 'Octopus', note: 'Front rows, closest to you.', from: 5 },
  { kind: 'diver', name: 'Diver', note: 'Leaves formation to ram you. First seen in wave 4.', from: 4 },
  { kind: 'hunter', name: 'Hunter', note: 'Follows you while it dives. First seen in wave 5.', from: 5 },
  { kind: 'escort', name: 'Escort', note: 'Dives on either side of a hunter. First seen in wave 5.', from: 5 },
  { kind: 'commander', name: 'Commander', note: 'Destroy it to silence the fleet. First seen in wave 5.', from: 5 },
  { kind: 'splitter', name: 'Splitter', note: 'Breaks into two shards when hit. First seen in wave 5.', from: 5 },
  { kind: 'shard', name: 'Shard', note: 'Half of a splitter. Dives at once.', from: 5 },
  { kind: 'weaver', name: 'Weaver', note: 'Bonus target in wave 6. Never fires.', from: 6 },
  { kind: 'captor', name: 'Captor', note: 'Carries the tractor beam. First seen in wave 7.', from: 7 },
]

const aliens: Graphic[] = roster.map(({ kind, name, note, from }) => {
  const frame = (wave: number) => (t: number) =>
    moment(t, wave, entities(alien(kind, kind === 'weaver' ? HOME + 1 : march(t), ALIEN_ROW)))
  const text = (braille: boolean) => (screen: Screen, t: number) => {
    const a = alien(kind, kind === 'weaver' ? HOME + 1 : march(t), ALIEN_ROW)
    terminalAlien(screen, a, a.x - HOME + 3, 1.5, formationPose([a], t), braille)
  }
  const early = isClassic(kind) || kind === 'weaver'
  return {
    id: `alien-${kind}`,
    name,
    note,
    views: [
      playfield('cel', { crop: alienCrop, frame: frame(from) }),
      ...(early
        ? [
            playfield('classic', {
              crop: alienCrop,
              label: isClassic(kind) ? `waves 1 to ${from - 1}` : 'back row',
              frame:
                kind === 'weaver'
                  ? (t) => moment(t, 6, entities(alien(kind, HOME + 1, ALIEN_ROW, { row: 0 })))
                  : frame(1),
            }),
          ]
        : []),
      playfield('classic', {
        crop: alienCrop,
        frame: frame(from),
        label: isClassic(kind) ? `wave ${from} onwards` : early ? 'front rows' : undefined,
      }),
      terminal(15, 5, text(true)),
      terminal(15, 5, text(false), { label: 'plain text' }),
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
const saucerCrop = [50 * 8 + 28 - 60, 32 - 40, 120, 80] as const
const terminalSaucer = (sprites: Sprites) => (screen: Screen, t: number) =>
  screen.print(4, 1.5, getAnimationFrame<readonly string[]>(sprites.ufo, t), getUFOColor(t))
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
    terminal(15, 5, terminalSaucer(SPRITES)),
    terminal(15, 5, terminalSaucer(ASCII_SPRITES), { label: 'plain text' }),
  ],
})

// ─── Flagship ────────────────────────────────────────────────────────────────

const hullCrop = [FLAGSHIP_CENTRE - 160, row(6) - 32, 320, 120] as const
const hullText = (cols: number[], braille: boolean) => (screen: Screen) => {
  for (const [i, a] of flagship(undefined, cols).entries()) {
    terminalAlien(screen, a, (cols.length > 1 ? 2 : 4) + i * 7, 1, 'a', braille)
    screen.print(
      (cols.length > 1 ? 5.5 : 7.5) + i * 7 - `[${a.hp}]`.length / 2,
      3,
      [`[${a.hp}]`],
      ROLE_COLORS[a.role ?? 'wing'].bright,
    )
  }
}
const sections = ['left wing tip', 'left wing', 'core', 'right wing', 'right wing tip']

const boss: Graphic[] = [
  {
    id: 'flagship-whole',
    name: 'The flagship',
    note: 'The wave 8 boss: five sections, each with its own armour. Marks below count the hits left.',
    shape: 'wide',
    views: [
      ...both({ crop: hullCrop, frame: (t) => moment(t, 8, entities(...flagship())) }),
      terminal(39, 5, hullText([0, 1, 2, 3, 4], true), { still: true }),
      terminal(39, 5, hullText([0, 1, 2, 3, 4], false), { still: true, label: 'plain text' }),
    ],
  },
  ...sections.map((name, col): Graphic => {
    const [part] = flagship(undefined, [col])
    const crop = [part.x * 8 + 28 - 60, row(6) - 20, 120, 80] as const
    return {
      id: `flagship-${col}`,
      name: `Flagship ${name}`,
      note: col === 2 ? 'Takes 11 hits in a first solo fight.' : 'Takes 5 hits in a first solo fight.',
      views: [
        ...both({ crop, frame: (t) => moment(t, 8, entities(...flagship(undefined, [col]))) }),
        terminal(15, 5, hullText([col], true), { still: true }),
        terminal(15, 5, hullText([col], false), { still: true, label: 'plain text' }),
      ],
    }
  }),
  {
    id: 'flagship-charge',
    name: 'Flagship guns charging',
    note: 'Glows and arrows show which guns fire next: the outer guns, then the inner ones.',
    shape: 'wide',
    views: [
      ...both({
        crop: hullCrop,
        frame: (t) => {
          const turn = Math.floor(t / 30)
          const charging = t % 30 < 16
          const salvo = { at: charging ? t + 5 : 0, outer: turn % 2 === 0, fan: turn % 4 === 3 }
          return moment(t, 8, { ...entities(...flagship()), chapter: { started: 0, salvo } })
        },
      }),
      terminal(39, 6, (screen, t) => {
        const turn = Math.floor(t / 30)
        hullText([0, 1, 2, 3, 4], true)(screen)
        if (t % 30 >= 16) return
        const salvo = { at: 0, outer: turn % 2 === 0, fan: turn % 4 === 3 }
        for (const [i, a] of flagship().entries()) {
          for (const port of batteryPorts(a, salvo)) screen.print(2 + i * 7 + port, 4, ['v'], COLORS.ui.warning)
        }
      }),
    ],
  },
  {
    id: 'flagship-hit',
    name: 'Flagship armour hit',
    note: 'A section flashes white when a shot damages it.',
    shape: 'wide',
    views: both({
      crop: hullCrop,
      frame: (t) =>
        moment(
          t,
          8,
          entities(
            ...flagship((col) => {
              const last = Math.floor(t / 20) * 20
              return (last / 20) % 5 === col ? { hitTick: last } : {}
            }),
          ),
        ),
    }),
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

const lockAt = (committed: boolean) => {
  const a = alien('diver', HOME, 18, { flight: flight({ start: 0, aim: HOME }) })
  return (t: number) => {
    // Hold the clock inside one phase of the dive, and let the glow keep moving.
    const f = flight({ start: t - (committed ? COMMIT_TICKS + 1 : COMMIT_TICKS - 4), aim: HOME })
    return moment(t, 4, entities({ ...a, flight: f }))
  }
}
const lockCrop = [HOME * 8 + 28 - 60, row(LAYOUT.PLAYER_Y - 2) - 32, 120, 80] as const
const lockView = (committed: boolean) =>
  terminal(
    15,
    3,
    (screen) => screen.print(4, 1, [lockText(committed)], committed ? COLORS.ui.lives : COLORS.ui.warning, '#160c19'),
    { still: true },
  )

const BEAM_TOP = 22
const captorCrop = [HOME * 8 + 28 - 130, row(BEAM_TOP) - 16, 260, 200] as const
const captor = (over: Partial<AlienEntity>) =>
  alien('captor', HOME, BEAM_TOP, { flight: flight({ phase: 'dive', start: -80, aim: HOME, homeY: 12 }), ...over })

const attacks: Graphic[] = [
  {
    id: 'dive-warning',
    name: 'Dive warning',
    note: 'An arrow under the alien that is about to dive.',
    views: [
      ...both({
        crop: [HOME * 8 + 28 - 60, row(ALIEN_ROW) - 20, 120, 80],
        frame: (t) =>
          moment(t, 4, entities(alien('diver', HOME, ALIEN_ROW, { flight: flight({ phase: 'warning', start: t }) }))),
      }),
      terminal(
        15,
        5,
        (screen) => {
          const a = alien('diver', HOME, ALIEN_ROW)
          const frame = alienFrame(a, 'a', true)
          screen.print(4, 1, frame, [COLORS.ui.warning, ROLE_COLORS.diver.dark])
          screen.print(4, 3, ['! P1 !'], '#080d19', COLORS.ui.warning)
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
    note: 'Warning, curve, landing and the flight home.',
    shape: 'wide',
    views: both({
      crop: [HOME * 8 - 220, row(ALIEN_ROW) - 30, 600, 392],
      loop: WARN + DIVE_TICKS + RETURN_TICKS + 14,
      pose: WARN + 30,
      me,
      frame: (t) => moment(t, 4, { ...entities(sortie(t)), crew: [pilot(1, { x: HOME + 27 })] }),
    }),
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
        32.5,
        12.5,
        (screen, t) => {
          const a = captor({})
          const top = BEAM_TOP + LAYOUT.ALIEN_HEIGHT
          const rows = beamRows(top, LAYOUT.PLAYER_Y - top + 1, beamRemaining(BEAM_TICKS, t), t, true)
          screen.print(12.75, 2.75, rows, ROLE_COLORS.captor.bright, '#37194d')
          terminalAlien(screen, a, 12.75, 0.75, 'a')
        },
        { loop: BEAM_TICKS, pose: 8 },
      ),
    ],
  },
  {
    id: 'captive',
    name: 'Captured ship',
    note: 'The captor carries a teammate’s ship. Shoot it to free them.',
    views: [
      ...both({
        crop: [HOME * 8 + 28 + 8 - 60, row(ALIEN_ROW) - 16, 120, 90],
        frame: (t) => moment(t, 7, entities(alien('captor', march(t), ALIEN_ROW, { captive: 2 }))),
      }),
      terminal(15, 5, (screen, t) => {
        const a = alien('captor', march(t), ALIEN_ROW)
        const x = a.x - HOME + 3
        terminalAlien(screen, a, x, 1, formationPose([a]))
        screen.print(x + 1, 3, ['\\P2/'], COLORS.player[2])
      }),
    ],
  },
  {
    id: 'rescue',
    name: 'Rescued ship coming home',
    note: 'A freed ship drifts down, then gets a brief shield.',
    views: [
      ...both({
        crop: [354, row(22) - 20, 260, 200],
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
        32.5,
        12.5,
        (screen, t) => {
          const [top, bottom] = SPRITES.player.a
          screen.print(12.75, Math.min(9, t) + 1, [`v${top.slice(1, -1)}v`, bottom], COLORS.player[2])
        },
        { loop: 21, pose: 6 },
      ),
    ],
  },
]

// ─── Shots, Hits and Explosions ──────────────────────────────────────────────

const shotCrop = [424, row(11), 120, 80] as const

/** A ship or alien stands for a moment, then is hit. */
function blast(
  loop: number,
  wave: number,
  target: () => AlienEntity | UFOEntity,
  crop: Parameters<typeof both>[0]['crop'],
) {
  return both({
    crop,
    loop,
    pose: 10,
    frame: (t) => {
      return moment(t, wave, entities({ ...target(), alive: t < 6 }))
    },
  })
}

function scatter(variant: DissolveVariant, lines: readonly string[], ink: string): View {
  let film: ReturnType<DissolveSystem['getCells']>[] | undefined
  return terminal(
    23,
    10,
    (screen, t) => {
      if (!film) {
        const system = new DissolveSystem()
        system.spawn(8, 4, 7, 2, ink, variant, lines)
        film = Array.from({ length: 20 }, () => {
          system.update()
          return system.getCells().map((c) => ({ ...c }))
        })
      }
      if (t < 6) return screen.print(8, 4, lines, ink)
      // The terminal draws these every 70 ms, or about two ticks.
      for (const cell of film[Math.floor((t - 6) / 2.1)] ?? []) screen.print(cell.x, cell.y, [cell.char], cell.color)
    },
    { loop: 26, pose: 12 },
  )
}

const burstCrop = [HOME * 8 + 28 - 92, row(ALIEN_ROW) + 16 - 80, 184, 160] as const

const shots: Graphic[] = [
  {
    id: 'shot-players',
    name: 'Player shots',
    note: 'One colour for each pilot in the browser.',
    views: [
      ...both({
        crop: shotCrop,
        loop: 8,
        frame: (t) => {
          const crew = SLOTS.map((slot) => pilot(slot, { x: 4 }))
          const list = SLOTS.flatMap((slot) =>
            [0, 8, 16].map((lag) => shot(`s${slot}-${lag}`, 51 + slot * 4 - 1, 26 - t - lag + 2, `player-${slot}`)),
          )
          return moment(t, 1, { ...entities(...list), crew })
        },
      }),
      terminal(
        15,
        5,
        (screen, t) => {
          for (const slot of SLOTS)
            screen.print(slot * 3 - 0.5, 5 - (t % 6), [SPRITES.bullet.player], COLORS.bullet.player)
        },
        { loop: 6 },
      ),
      terminal(
        15,
        5,
        (screen, t) => {
          for (const slot of SLOTS) screen.print(slot * 3 - 0.5, 5 - (t % 6), [ASCII_SPRITES.bullet.player], '#ffffff')
        },
        { loop: 6, label: 'plain text' },
      ),
    ],
  },
  {
    id: 'shot-alien',
    name: 'Alien shot',
    note: 'The same for every alien, so danger always looks alike.',
    views: [
      ...both({
        crop: shotCrop,
        loop: 12,
        frame: (t) => moment(t, 1, entities(...[0, 12, 24].map((lag) => shot(`a${lag}`, 60, t + lag - 2, null)))),
      }),
      terminal(15, 5, (screen, t) => screen.print(7, (t % 6) - 1, [SPRITES.bullet.alien], '#080d19', '#ff8147'), {
        loop: 6,
      }),
      terminal(15, 5, (screen, t) => screen.print(7, (t % 6) - 1, [ASCII_SPRITES.bullet.alien], '#080d19', '#ff8147'), {
        loop: 6,
        label: 'plain text',
      }),
    ],
  },
  {
    id: 'shot-flagship',
    name: 'Flagship cannon shot',
    note: 'A heavier bolt in Cel. Classic uses the ordinary alien shot.',
    views: both({
      crop: shotCrop,
      loop: 16,
      frame: (t) => moment(t, 8, entities(...[0, 16].map((lag) => shot(`ab_${lag}_e_1_0`, 60, t + lag, null)))),
    }),
  },
  {
    id: 'shot-fired',
    name: 'Firing',
    note: 'The flash at the nose as a shot leaves.',
    views: both({
      crop: [60 * 8 + 4 - 60, SHIP_TOP - 80, 120, 140],
      loop: 16,
      pose: 3,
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
    views: both({
      crop: [396, row(LAYOUT.BARRIER_Y) - 60, 160, 150],
      loop: 30,
      pose: 6,
      frame: (t) => {
        const hurt = worn(4).map((s) => {
          const hit = (s.offsetX === 2 && s.offsetY === 0 && t >= 6) || (s.offsetX === 0 && s.offsetY === 1 && t >= 20)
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
  },
  {
    id: 'blast-alien',
    name: 'Alien explosion',
    note: 'Debris takes the alien’s colours. Most terminal aliens just vanish.',
    views: [
      ...blast(26, 1, () => alien('squid', HOME, ALIEN_ROW), burstCrop),
      scatter('dissolve', SPRITES.alien.squid.a, COLORS.alien.squid),
    ],
  },
  {
    id: 'blast-saucer',
    name: 'Saucer explosion',
    note: 'When you hit the mystery saucer.',
    views: [
      ...blast(26, 1, () => ({ ...saucer, x: HOME, y: ALIEN_ROW }), burstCrop),
      scatter('ufo_explosion', SPRITES.ufo.a, '#ff55ff'),
    ],
  },
  {
    id: 'blast-ship',
    name: 'Ship explosion',
    note: 'Your own ship. The browser also shakes the screen and tints it red for a moment.',
    views: [
      ...both({
        crop: [60 * 8 + 4 - 92, SHIP_TOP - 94, 184, 160],
        loop: 36,
        pose: 10,
        me,
        hurt: 6,
        frame: (t) => moment(t, 1, { crew: [pilot(1, t < 6 ? {} : { alive: false, lives: 2 })] }),
      }),
      scatter('shrapnel', SPRITES.player.a, COLORS.player[1]),
    ],
  },
  {
    id: 'blast-wing',
    name: 'Flagship wing explosion',
    note: 'When an armour section breaks off.',
    views: blast(36, 8, () => ({ ...flagship(undefined, [1])[0], x: HOME, y: ALIEN_ROW, hp: undefined }), burstCrop),
  },
  {
    id: 'blast-core',
    name: 'Flagship core explosion',
    note: 'The biggest blast in the game.',
    views: blast(44, 8, () => ({ ...flagship(undefined, [2])[0], x: HOME, y: ALIEN_ROW, hp: undefined }), burstCrop),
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
  const crop = [52 * 8 - 20, row(LAYOUT.BARRIER_Y) - 18, 160, 100] as const
  const text = (sprites: Sprites) => (screen: Screen) => terminalBarrier(screen, segments, 2.5, 1.1, sprites)
  return {
    id,
    name,
    note,
    views: [
      ...both({ crop, still: true, frame: () => moment(1, 1, entities(bunker(segments))) }),
      terminal(20, 6.25, text(SPRITES), { still: true }),
      terminal(20, 6.25, text(ASCII_SPRITES), { still: true, label: 'plain text' }),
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

const FULL = [0, 0, 960, 576] as const
const WAVES = [1, 2, 3, 4, 5, 6, 7, 8] as const
const titleCase = (s: string) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())

/** The wave exactly as the server deals it, with cover and a pilot. */
function field(wave: number, crew = [pilot(1)]): GameState {
  const state = moment(0, wave, { crew, nextEntityId: 1 })
  const fleet = createWave(state, getScaledConfig(crew.length, wave, DEFAULT_DIFFICULTY))
  const cover = [23, 53, 83].map((x) => bunker(worn(4), x))
  return { ...state, score: 1240 * wave, entities: [...fleet, ...cover] }
}

// The terminal's playfield without its score line. The stars and sprites are its own.
function terminalScene(wave: number): View {
  const start = field(wave)
  const sky = new StarfieldSystem({ width: 120, height: 34, density: 0.015, unicode: true })
  return terminal(120, 34, (screen, t) => {
    for (const s of sky.getCells(t, wave)) screen.print(Math.floor(starX(s, t, 120)), s.y, [s.char], s.color)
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
    drawShip(screen, 1, 57, LAYOUT.PLAYER_Y - 2)
    screen.print(60, LAYOUT.PLAYER_Y, ['^P1'], '#080d19', COLORS.player[1])
  })
}

const scenes: Graphic[] = WAVES.map((wave) => {
  const start = field(wave)
  return {
    id: `scene-${wave}`,
    name: `Wave ${wave}: ${titleCase(waveTitle(wave))}`,
    note: 'The formation, sky and score line at the start of the wave.',
    shape: 'wide' as const,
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
/** From the last kill to the next wave's first moment. */
function change(next: number) {
  const old = field(next - 1)
  const fresh = field(next)
  const cleared = { ...old, wave: next, entities: old.entities.filter((e) => e.kind !== 'alien') }
  return (tick: number): GameState => {
    if (tick < 6) return { ...cleared, wave: next - 1, tick }
    let t = tick - 6
    if (t < EXIT_TICKS) return { ...cleared, tick, status: 'wipe_exit', wipeTicksRemaining: EXIT_TICKS - t }
    t -= EXIT_TICKS
    const wipe = { ...fresh, tick, wipeWaveNumber: next }
    if (t < HOLD_TICKS) return { ...wipe, status: 'wipe_hold', wipeTicksRemaining: HOLD_TICKS - t }
    t -= HOLD_TICKS
    if (t < REVEAL_TICKS) return { ...wipe, status: 'wipe_reveal', wipeTicksRemaining: REVEAL_TICKS - t }
    return { ...fresh, tick }
  }
}

const titles: Graphic[] = [
  ...WAVES.map((wave) => ({
    id: `title-${wave}`,
    name: `Wave ${wave} title: ${titleCase(waveTitle(wave))}`,
    note: 'Shown before the wave starts.',
    shape: 'wide' as const,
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
    shape: 'wide' as const,
    views: both({
      crop: FULL,
      scene: true,
      loop: EXIT_TICKS + 6,
      pose: 24,
      frame: (t) => (t < EXIT_TICKS ? change(wave)(t + 6) : change(wave)(0)),
    }),
  })),
  {
    id: 'title-change',
    name: 'Wave change, start to finish',
    note: 'Cleared, title, the new fleet flying in, then FIGHT!',
    shape: 'wide',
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
    pilot(slot, { x: slot * 24, kills: 31 - slot * 6, lives: count > 2 ? 5 - slot : 3 }),
  )

const scoreLines: Graphic[] = [1, 2, 3, 4].flatMap((count): Graphic[] => {
  const crew = hudCrew(count)
  const max = count === 1 ? 3 : count === 2 ? 4 : 5
  const frame = (tick: number) => moment(tick, 5, { crew, score: 4820, maxLives: max, lives: max })
  const people = count === 1 ? 'solo' : `${count} players`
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
      views: [...line(1, 48), ...line(0.5, 56, 'on a phone')],
    },
  ]
})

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
    shape: 'card' as const,
    views: [playfield('cel', sky(wave))],
  })),
  ...WAVES.map((wave) => ({
    id: `stars-${wave}`,
    name: `Starfield, wave ${wave}`,
    note: 'Classic adds clouds, a planet and shooting stars.',
    shape: 'half' as const,
    views: [playfield('classic', sky(wave)), stars(wave)],
  })),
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
    draw(own, tick)
    ctx.drawImage(canvas, 0, 0, width, height)
  })
}

const logoText = (text: string, cols: number) =>
  terminal(cols, 8, (screen) => screen.gradient(2, 1, gradientMultiline(text, GRADIENT_PRESETS.vaders)), {
    still: true,
  })

const LETTERING = ['LOBBY', 'GET READY', 'GAME OVER', 'VICTORY', 'CONTROLS', 'MENU'] as const

const menus: Graphic[] = [
  {
    id: 'logo',
    name: 'Vaders logo',
    note: 'The top of the launch screen.',
    shape: 'wide',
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
  ...SLOTS.map((slot) => ({
    id: `portrait-${slot}`,
    name: `Player ${slot} portrait (${shipNames[slot]})`,
    note: 'For the lobby and results. The engines light when a pilot is ready.',
    shape: 'half' as const,
    views: [
      { ...aside(190, 165, (ctx, t) => void drawCelPortrait(ctx, slot, 190, 165, t, true)), label: 'ready' },
      {
        ...aside(190, 165, (ctx) => void drawCelPortrait(ctx, slot, 190, 165, 0, false)),
        label: 'waiting',
        still: true,
      },
    ],
  })),
  ...LETTERING.map((text) => ({
    id: `lettering-${text.toLowerCase().replace(' ', '-')}`,
    name: `“${titleCase(text)}” heading`,
    note: text === 'VICTORY' ? 'Drawn and ready, but the game has no win yet.' : 'The heading at the top of a screen.',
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
    shape: 'card' as const,
  })),
  {
    id: 'heroes-launch',
    name: 'Launch screen art',
    note: 'The menu sits between the pilots and the fleet.',
    shape: 'card',
    views: [aside(900, 900, (ctx, t) => drawCelHeroes(ctx, 900, 900, t, false, 'launch', 60))],
  },
  {
    id: 'heroes-results',
    name: 'Results screen art',
    note: 'The fleet that won, around the final score.',
    shape: 'card',
    views: [aside(900, 900, (ctx, t) => drawCelHeroes(ctx, 900, 900, t, false, 'defeat', 60))],
  },
]

export const SECTIONS: Section[] = [
  { id: 'ships', title: 'Player ships', short: 'Ships', list: ships },
  { id: 'aliens', title: 'Aliens', list: aliens },
  { id: 'flagship', title: 'Flagship', list: boss },
  { id: 'attacks', title: 'Special attacks', short: 'Attacks', list: attacks },
  { id: 'effects', title: 'Shots and explosions', short: 'Explosions', list: shots },
  { id: 'barriers', title: 'Barriers', list: barriers },
  { id: 'score', title: 'Score line', list: scoreLines },
  { id: 'waves', title: 'Waves in play', short: 'Waves', list: scenes },
  { id: 'titles', title: 'Wave titles', list: titles },
  { id: 'skies', title: 'Skies', list: skies },
  { id: 'menus', title: 'Menu art', short: 'Menus', list: menus },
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
