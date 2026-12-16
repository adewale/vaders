import { chapterBitmap } from '../../../client-core/src/sprites/chapter'
import { LAYOUT, type AlienEntity, type AlienRole } from '../../../shared/types'
import {
  ASCII_SPRITES,
  COLORS,
  GRADIENT_COLORS,
  SPRITES,
  SPRITE_SIZE,
  getPlayerColor,
  pixelsToBraille,
  type AnimatedSprite,
} from '../sprites'
import { getTerminalCapabilities, supportsBraille } from '../terminal'

// Match the chapter palette across clients. In particular the core needs to
// stand out from the contiguous wings, even on a single-colour-per-sprite terminal.
const ROLE_COLORS: Record<AlienRole, { bright: string; dark: string }> = {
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

const ASCII_CHAPTER: Record<AlienRole, AnimatedSprite> = {
  diver: { a: ['\\o===o/', ' \\_V_/ '], b: [' >===< ', '\\__V__/'] },
  hunter: { a: ['\\o-^-o/', '=|=V=|='], b: ['<o-^-o>', '=/=V=\\='] },
  escort: { a: [' /-^-\\ ', '=/===\\='], b: [' /-^-\\ ', '=\\===/='] },
  weaver: { a: ['~<o=o>~', ' /~~~\\ '], b: ['~<o=o>~', ' \\~~~/ '] },
  splitter: { a: ['(o> <o)', ' \\) (/ '], b: ['<o) (o>', '/_) (_\\'] },
  shard: { a: ['  /o\\  ', '  \\v/  '], b: ['  <o>  ', '  /v\\  '] },
  commander: { a: ['|^|^|^|', '<=o=o=>'], b: ['\\^|^|^/', '<=O=O=>'] },
  captor: { a: [' /===\\ ', '(=o=o=)'], b: [' /===\\ ', '{=O=O=}'] },
  wing: { a: ['__===__', '==#=#=='], b: ['__===__', '===#==='] },
  core: { a: ['=([*])=', '##===##'], b: ['=([O])=', '##=*=##'] },
}

// The shared art reuses each bitmap. Convert once per pose, even across syncs.
const brailleFrames = new WeakMap<number[][], string[]>()

export function alienFrame(alien: AlienEntity, pose: 'a' | 'b', braille: boolean): readonly string[] {
  const pixels = chapterBitmap(alien, pose)
  if (!pixels || !alien.role) return (braille ? SPRITES : ASCII_SPRITES).alien[alien.type][pose]
  if (!braille) return ASCII_CHAPTER[alien.role][pose]
  let frame = brailleFrames.get(pixels)
  if (!frame) {
    frame = pixelsToBraille(pixels)
    brailleFrames.set(pixels, frame)
  }
  return frame
}

interface AlienSpriteProps {
  alien: AlienEntity
  x: number
  y: number
  pose: 'a' | 'b'
}

export function AlienSprite({ alien, x, y, pose }: AlienSpriteProps) {
  const caps = getTerminalCapabilities()
  const frame = alienFrame(alien, pose, supportsBraille(caps))
  const { role, flight, captive, hp } = alien
  const gradient = (role && ROLE_COLORS[role]) ?? GRADIENT_COLORS.alien[alien.type]
  const warning = flight?.phase === 'warning'

  return (
    <box
      position="absolute"
      top={y}
      left={x}
      width={SPRITE_SIZE.alien.width}
      flexDirection="column"
      alignItems="center"
      zIndex={flight || captive || hp ? 1 : 0}
    >
      <text fg={warning ? COLORS.ui.warning : gradient.bright}>{frame[0]}</text>
      <text fg={caps.supportsTrueColor ? gradient.dark : gradient.bright}>{frame[1]}</text>
      {/* The gap between ranks is outside the two-row hitbox. */}
      {warning && (
        <text fg="#080d19" bg={COLORS.ui.warning}>
          <b>! P{flight.target} !</b>
        </text>
      )}
      {captive && (
        <text fg={getPlayerColor(captive)}>
          <b>\P{captive}/</b>
        </text>
      )}
      {hp !== undefined && <text fg={hp === 1 ? COLORS.ui.lives : gradient.bright}>[{hp}]</text>}
    </box>
  )
}

// Draw one strip behind the action. Its rails mark the inclusive edges of
// the seven-cell lane, with the current running up the centre at x + 3.
export function TractorBeam({ alien, tick }: { alien: AlienEntity; tick: number }) {
  const top = alien.y + SPRITE_SIZE.alien.height
  const height = LAYOUT.PLAYER_Y - top + 1
  if (height <= 0) return null
  const rail = supportsBraille() ? '│' : ':'
  const rows = Array.from({ length: height }, (_, row) => {
    const current = (row + Math.floor(tick / 4)) % 3 === 0 ? '^' : '.'
    return `${rail}  ${current}  ${rail}`
  })
  return (
    <text position="absolute" top={top} left={alien.x} fg={ROLE_COLORS.captor.bright} bg="#37194d">
      {rows.join('\n')}
    </text>
  )
}
