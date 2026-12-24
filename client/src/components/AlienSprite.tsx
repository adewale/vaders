import { ROLE_COLORS } from '../../../client-core/src/sprites/chapter'
import { alienFrame, beamRows, lockText } from '../../../client-core/src/sprites/terminal'
import { beamRemaining, LOCK_Y } from '../../../client-core/src/animation/encounters'
import { batteryPorts, diveLock } from '../../../shared/chapter'
import { LAYOUT, type AlienEntity, type FlagshipSalvo } from '../../../shared/types'
import { COLORS, getPlayerColor, GRADIENT_COLORS, SPRITE_SIZE } from '../sprites'
import { getTerminalCapabilities, supportsBraille } from '../terminal'

export { alienFrame } from '../../../client-core/src/sprites/terminal'

interface AlienSpriteProps {
  alien: AlienEntity
  x: number
  y: number
  pose: 'a' | 'b'
  glint: boolean
  salvo?: FlagshipSalvo
}

export function AlienSprite({ alien, x, y, pose, glint, salvo }: AlienSpriteProps) {
  const caps = getTerminalCapabilities()
  const frame = alienFrame(alien, pose, supportsBraille(caps))
  const { role, flight, captive, hp } = alien
  const gradient = (role && ROLE_COLORS[role]) ?? GRADIENT_COLORS.alien[alien.type]
  const warning = flight?.phase === 'warning'
  const ports: readonly number[] = hp && salvo ? batteryPorts(alien, salvo) : []

  return (
    <box
      position="absolute"
      top={y}
      left={x}
      width={SPRITE_SIZE.alien.width}
      flexDirection="column"
      alignItems="center"
      zIndex={flight && !warning ? 2 : warning || captive || hp ? 1 : 0}
    >
      <text fg={glint ? '#ffffff' : warning ? COLORS.ui.warning : gradient.bright}>{frame[0]}</text>
      <text fg={glint ? '#fff6c4' : caps.supportsTrueColor ? gradient.dark : gradient.bright}>{frame[1]}</text>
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
      {ports.length > 0 && (
        <text fg={COLORS.ui.warning}>
          <b>{Array.from({ length: LAYOUT.ALIEN_WIDTH }, (_, i) => (ports.includes(i) ? 'v' : ' ')).join('')}</b>
        </text>
      )}
    </box>
  )
}

export function DiveLock({ alien, tick }: { alien: AlienEntity; tick: number }) {
  const lock = diveLock(alien, tick)
  if (!lock) return null
  const color =
    alien.role === 'captor' ? ROLE_COLORS.captor.bright : lock.committed ? COLORS.ui.lives : COLORS.ui.warning
  return (
    <text position="absolute" top={LOCK_Y} left={lock.x} fg={color} bg="#160c19">
      <b>{lockText(lock.committed)}</b>
    </text>
  )
}

// Draw one strip behind the action. Its rails mark the inclusive edges of
// the seven-cell lane, with the current running up the centre at x + 3.
export function TractorBeam({ alien, tick, motionTick }: { alien: AlienEntity; tick: number; motionTick: number }) {
  const top = alien.y + SPRITE_SIZE.alien.height
  const height = LAYOUT.PLAYER_Y - top + 1
  if (height <= 0 || alien.beamUntil == null) return null
  const rows = beamRows(top, height, beamRemaining(alien.beamUntil, tick), motionTick, supportsBraille())
  return (
    <text position="absolute" top={top} left={alien.x} fg={ROLE_COLORS.captor.bright} bg="#37194d">
      {rows.join('\n')}
    </text>
  )
}
