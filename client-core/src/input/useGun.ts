import { useCallback, useEffect, useRef, useState } from 'react'
import { DEFAULT_CONFIG, type GameState } from '../../../shared/types'
import { createAutoFire } from './autoFire'
import { canLocalPlayerShoot, createShotGate, shotGateTimingFromConfig } from './shotGate'

/**
 * The trigger. Every pull that could fire goes to the server, which decides.
 * `onShot` runs when we expect the shot to leave the gun: now, or when the
 * cooldown ends if the pull was a little early. It never runs for a pull the
 * server will drop, so the sound and the flash stay honest.
 */
export function useGun(state: GameState | null, playerId: string | null, shoot: () => void, onShot: () => void) {
  const canShoot = canLocalPlayerShoot(state, playerId)
  const latest = useRef({ canShoot, config: DEFAULT_CONFIG, shoot, onShot })
  latest.current = { canShoot, config: state?.config ?? DEFAULT_CONFIG, shoot, onShot }

  const early = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [gate] = useState(() => createShotGate(() => shotGateTimingFromConfig(latest.current.config)))
  /** Fire once. For keyboards that report a press but not its end. */
  const tap = useCallback(() => {
    if (!latest.current.canShoot) {
      gate.reset()
      return
    }
    latest.current.shoot()
    const decision = gate.onPress(performance.now())
    if (decision.kind === 'fire') latest.current.onShot()
    if (decision.kind === 'queued') {
      clearTimeout(early.current)
      early.current = setTimeout(() => latest.current.canShoot && latest.current.onShot(), decision.delayMs)
    }
  }, [gate])

  const [trigger] = useState(() =>
    createAutoFire(tap, () => shotGateTimingFromConfig(latest.current.config).cooldownMs),
  )
  useEffect(() => {
    if (canShoot) trigger.ready()
  }, [canShoot, trigger])
  useEffect(
    () => () => {
      trigger.release()
      clearTimeout(early.current)
    },
    [trigger],
  )
  const [gun] = useState({ tap, press: trigger.press, release: trigger.release })
  return gun
}
