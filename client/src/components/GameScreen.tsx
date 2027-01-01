// client/src/components/GameScreen.tsx
// Main game screen rendering with 2-line sprites and color cycling effects

import { useEffect, useRef } from 'react'
import { TextAttributes } from '@opentui/core'
import type { GameState, Player, BarrierEntity, UFOEntity } from '../../../shared/types'
import { LAYOUT, getAliens, getBullets, getBarriers, getUFOs } from '../../../shared/types'
import type { ServerEvent } from '../../../shared/protocol'
import { isTeamGame, waveAward } from '../../../shared/team'
import { chapterBanner, clearTitle, lastStand } from '../../../shared/chapter'
import { getSprites, SPRITE_SIZE, COLORS, GRADIENT_COLORS, getPlayerColor, getAnimationFrame } from '../sprites'
import { interpolateGradient } from '../gradient'
import { localStatus, shipMarkers, shipStatus, type ShipMarker } from '../gameReadability'
import { MusicManager } from '../audio/MusicManager'
import { ASCII_BORDER, ASCII_SYMBOLS, UNICODE_SYMBOLS } from '../capabilities'
import { TeamControls } from './TeamControls'
import { AlienSprite, DiveLock, TractorBeam } from './AlienSprite'
import { useTerminalSize } from '../hooks/useTerminalSize'
import { useInterpolation } from '../hooks/useInterpolation'
import { useDissolveEffects } from '../hooks/useDissolveEffects'
import { isReduceMotionEnabled, useDamageFeedback } from '../hooks/useDamageFeedback'
import { clearCountdown, displayedWave, waveClearFrame } from '../../../client-core/src/animation/waveTheme'
import { finalHitCells, finalHitFrame } from '../../../client-core/src/animation/finalHit'
import { useStarfield } from '../hooks/useStarfield'
import { starX } from '../animation/starfield'
import { armourGlint, chargingSalvo } from '../../../client-core/src/animation/encounters'
import { formationPose, formationY } from '../../../client-core/src/animation/formation'
import { convertColorForTerminal, getTerminalCapabilities, supportsBraille } from '../terminal'

// Terminal-compatible color cycling effects
import { getUFOColor } from '../effects'

const MARKER_Y = LAYOUT.PLAYER_Y + SPRITE_SIZE.player.height
const BACKGROUND = '#080d19'
const STAND_PULSE = interpolateGradient(['#703b10', BACKGROUND, '#703b10'], 31)

interface GameScreenProps {
  state: GameState
  currentPlayerId: string
  isMuted?: boolean
  isMusicMuted?: boolean
  confirmForfeit?: boolean
  news?: string
  lastEvent?: ServerEvent | null
  prevState?: GameState | null
}

export function GameScreen({
  state,
  currentPlayerId,
  isMuted = false,
  isMusicMuted = false,
  confirmForfeit = false,
  news = '',
  lastEvent = null,
  prevState = null,
}: GameScreenProps) {
  const { terminalWidth, terminalHeight, gameWidth, gameHeight, offsetX, isTooSmall } = useTerminalSize()
  const caps = getTerminalCapabilities()
  const unicode = supportsBraille(caps)
  const symbols = unicode ? UNICODE_SYMBOLS : ASCII_SYMBOLS
  const shots = getSprites().bullet

  const { entities, players, score, wave, mode, status } = state
  const aliens = getAliens(entities).filter((a) => a.alive)
  const bullets = getBullets(entities)
  const barriers = getBarriers(entities)
  const ufos = getUFOs(entities)
  const roster = Object.values(players).sort((a, b) => a.slot - b.slot)
  const currentPlayer = players[currentPlayerId]
  const myLives = currentPlayer?.lives ?? 0
  const maxLives = state.maxLives

  // ─── Movement Interpolation ───────────────────────────────────────────────────
  const { updateEntities, getPosition: getInterpolatedPosition, markTick } = useInterpolation()
  const lastTickRef = useRef<number | null>(null)

  // Update interpolation system when entities change
  useEffect(() => {
    // Only interpolate during active gameplay
    if (status !== 'playing' || lastTickRef.current === state.tick) return

    const tick = state.tick

    // Mark new tick start for interpolation timing
    lastTickRef.current = tick
    markTick(tick)

    // Update all moving entities for interpolation
    const movingEntities = [
      // Players
      ...Object.values(players)
        .filter((p) => p.alive && p.id !== currentPlayerId)
        .map((p) => ({
          id: `player-${p.id}`,
          x: p.x,
          y: LAYOUT.PLAYER_Y,
        })),
      // Bullets (move every tick)
      ...bullets.map((b) => ({
        id: `bullet-${b.id}`,
        x: b.x,
        y: b.y,
      })),
    ]

    updateEntities(movingEntities, tick)
  }, [state.tick, status, players, bullets, currentPlayerId, updateEntities, markTick])

  // Get interpolated position for a player
  const getPlayerVisualX = (player: Player): number => {
    if (status !== 'playing' || player.id === currentPlayerId) return player.x
    const pos = getInterpolatedPosition(`player-${player.id}`)
    return pos?.x ?? player.x
  }

  // Get interpolated position for a bullet
  const getBulletVisualPosition = (bullet: { id: string; x: number; y: number }): { x: number; y: number } => {
    if (status !== 'playing') return { x: bullet.x, y: bullet.y }
    const pos = getInterpolatedPosition(`bullet-${bullet.id}`)
    return pos ?? { x: bullet.x, y: bullet.y }
  }

  // ─── Starfield Background ─────────────────────────────────────────────────
  const getStarCells = useStarfield({ unicode: caps.supportsUnicode })
  const reducedMotion = isReduceMotionEnabled()
  const motionTick = reducedMotion ? 0 : state.tick
  const pose = formationPose(aliens, motionTick)
  const salvo = chargingSalvo(state)
  const visibleWave = displayedWave(state)
  const starCells = getStarCells(motionTick, visibleWave)
  const hit = finalHitFrame(state, reducedMotion)
  const salute = clearCountdown(state)
  const clear = salute === null ? null : waveClearFrame(wave, salute, reducedMotion)
  const award = clear && (chapterBanner(state) || waveAward(state))
  const survivor = lastStand(state)

  // ─── Dissolve Effects ──────────────────────────────────────────────────────
  const { cells: dissolveCells } = useDissolveEffects(state, prevState, lastEvent)

  // ─── Damage Feedback (local player hit: brief shake + red border) ─────────
  const damage = useDamageFeedback(state, prevState, currentPlayerId)

  // If terminal too small, show warning
  if (isTooSmall) {
    return (
      <box
        width={terminalWidth}
        height={terminalHeight}
        justifyContent="center"
        alignItems="center"
        flexDirection="column"
      >
        <text fg={COLORS.ui.error}>
          <b>Terminal Too Small</b>
        </text>
        <box height={1} />
        <text fg={COLORS.ui.selectedText}>
          Required: {gameWidth}x{gameHeight}
        </text>
        <text fg={COLORS.ui.dim}>
          Current: {terminalWidth}x{terminalHeight}
        </text>
        <box height={1} />
        <text fg={COLORS.ui.unselected}>Please resize your terminal.</text>
      </box>
    )
  }

  const markers = shipMarkers(roster, currentPlayerId, getPlayerVisualX)
  const statusText = currentPlayer && localStatus(currentPlayer, state.tick, state.config.tickIntervalMs)
  // With no margin a shake can clip the ship or its ID at the wall. Keep the damage flash.
  const shakeDx = offsetX > 0 ? damage.shakeDx : 0

  return (
    // Outer box fills terminal, inner box is centered game
    <box width={terminalWidth} height={terminalHeight} justifyContent="center" alignItems="center">
      <box flexDirection="column" width={gameWidth} height={gameHeight} backgroundColor={BACKGROUND}>
        {/* Header */}
        <box flexDirection="row" height={1} paddingLeft={1} paddingRight={1} gap={2}>
          <text fg={COLORS.ui.title}>
            <b>VADERS</b>
          </text>
          <text fg={COLORS.ui.label}>{mode === 'solo' ? 'SOLO' : `${roster.length}P CO-OP`}</text>
          {currentPlayer && (
            <text fg={getPlayerColor(currentPlayer.slot)}>
              <b>YOU ^P{currentPlayer.slot}</b>
            </text>
          )}
          {statusText && (
            <text fg={COLORS.ui.warning}>
              <b>{statusText}</b>
            </text>
          )}
          {isMuted && <text fg={COLORS.ui.label}>SFX OFF</text>}
          {isMusicMuted && <text fg={COLORS.ui.label}>MUSIC OFF</text>}
          {MusicManager.getInstance().hasError() && <text fg={COLORS.ui.lives}>MUSIC ERR</text>}
          <box flexGrow={1} />
          <text fg={COLORS.ui.score}>SCORE:{score.toString().padStart(6, '0')}</text>
          <text fg={COLORS.ui.wave}>WAVE:{visibleWave}</text>
          <text fg={COLORS.ui.lives}>
            LIVES {symbols.heart.repeat(myLives)}
            <span fg={COLORS.ui.label}>{symbols.heartEmpty.repeat(Math.max(0, maxLives - myLives))}</span>
          </text>
        </box>

        {/* Countdown overlay */}
        {status === 'countdown' && state.countdownRemaining !== null && (
          <box position="absolute" width={gameWidth} height={gameHeight} justifyContent="center" alignItems="center">
            <box flexDirection="column" alignItems="center">
              <text fg={COLORS.ui.warning}>
                <b>GET READY!</b>
              </text>
              <box height={1} />
              <text fg={COLORS.ui.selectedText}>
                <b>{state.countdownRemaining}</b>
              </text>
            </box>
          </box>
        )}

        {/* Game Area */}
        <box height={gameHeight - 2} position="relative" left={shakeDx} overflow="hidden">
          {/* Starfield background — rendered first so everything draws on top */}
          {starCells.map((star) => (
            <text
              key={`s-${star.x}-${star.y}`}
              position="absolute"
              top={star.y}
              left={Math.floor(starX(star, motionTick, gameWidth))}
              fg={convertColorForTerminal(star.color, caps)}
            >
              {star.char}
            </text>
          ))}

          {/* A layout border would inset every coordinate, losing the last ship column and marker row. */}
          <box
            position="absolute"
            width={gameWidth}
            height={gameHeight - 2}
            border
            shouldFill={false}
            customBorderChars={unicode ? undefined : ASCII_BORDER}
            borderColor={damage.flash ? COLORS.ui.error : COLORS.ui.border}
          />

          {/* UFOs - top of screen */}
          {ufos
            .filter((u) => u.alive)
            .map((ufo) => (
              <UFOSprite key={`ufo-${ufo.id}`} ufo={ufo} tick={state.tick} />
            ))}

          {status === 'playing' &&
            aliens.map((alien) =>
              alien.beamUntil !== undefined && state.tick < alien.beamUntil ? (
                <TractorBeam key={`beam-${alien.id}`} alien={alien} motionTick={motionTick} tick={state.tick} />
              ) : alien.flight ? (
                <DiveLock key={`lock-${alien.id}`} alien={alien} tick={state.tick} />
              ) : null,
            )}

          {aliens.map((alien) => (
            <AlienSprite
              key={`alien-${alien.id}`}
              x={alien.x}
              y={Math.round(formationY(alien, state))}
              alien={alien}
              pose={pose}
              glint={armourGlint(alien, state.tick, reducedMotion)}
              salvo={salvo}
            />
          ))}

          {/* Barriers - 2 line sprites */}
          {barriers.map((barrier) => (
            <Barrier key={barrier.id} barrier={barrier} />
          ))}

          {/* Dissolve/shimmer effects — index keys are correct here because the
             entire array is replaced each frame (no stable identity needed) */}
          {dissolveCells.map(
            (cell, i) =>
              cell.y < MARKER_Y && (
                <text
                  key={`d-${i}`}
                  position="absolute"
                  top={cell.y}
                  left={cell.x}
                  fg={convertColorForTerminal(cell.color, caps)}
                >
                  {cell.char}
                </text>
              ),
          )}

          {hit &&
            finalHitCells(hit, caps.supportsTrueColor ? hit.color : '#ffff00').map((cell) => (
              <text
                key={cell.key}
                position="absolute"
                left={cell.x}
                top={cell.y}
                fg={convertColorForTerminal(cell.color, caps)}
              >
                <b>{cell.text}</b>
              </text>
            ))}
          {clear?.sparks.map((spark) => (
            <text
              key={`wave-${spark.id}`}
              position="absolute"
              top={Math.round(spark.y * (gameHeight - 2))}
              left={Math.round(spark.x * gameWidth)}
              fg={convertColorForTerminal(spark.color, caps)}
            >
              {spark.alpha < 0.5 ? '.' : spark.id % 2 === 0 ? '*' : '+'}
            </text>
          ))}
          {clear && clear.alpha > 0 && (
            <box
              position="absolute"
              top={Math.floor((gameHeight - 2) / 2)}
              width={gameWidth}
              alignItems="center"
              zIndex={7}
            >
              <text bg={BACKGROUND} fg={caps.supportsTrueColor ? clear.color : '#ffffff'}>
                <b>{clearTitle(wave)}</b>
              </text>
              {award && (
                <text bg={BACKGROUND} fg={COLORS.ui.score}>
                  <b>{award}</b>
                </text>
              )}
            </box>
          )}

          {roster.map((player) =>
            !player.alive && player.rescueY !== undefined ? (
              <ReturningShip key={player.id} player={player} y={player.rescueY} />
            ) : null,
          )}
          {markers.map((marker) => (
            <PlayerShip
              key={marker.player.id}
              marker={marker}
              tick={state.tick}
              glow={marker.player.id === survivor?.id ? STAND_PULSE[motionTick % STAND_PULSE.length] : undefined}
            />
          ))}

          {/* A single solid cell for danger, above debris, ships and crossing friendly shots. */}
          {bullets.map((bullet) => {
            const pos = getBulletVisualPosition(bullet)
            const y = Math.round(pos.y)
            if (y <= 0 || y >= MARKER_Y) return null
            const enemy = bullet.dy > 0
            return (
              <text
                key={`bullet-${bullet.id}`}
                position="absolute"
                top={y}
                left={Math.round(pos.x)}
                zIndex={enemy ? 5 : 4}
                fg={enemy ? (caps.supportsTrueColor ? '#ff8147' : '#ffff00') : COLORS.bullet.player}
                bg={BACKGROUND}
                attributes={enemy ? TextAttributes.INVERSE | TextAttributes.BOLD : TextAttributes.NONE}
              >
                {enemy ? shots.alien : shots.player}
              </text>
            )
          })}
        </box>

        {/* Status Bar */}
        <box flexDirection="row" height={1} paddingLeft={1} paddingRight={1}>
          <text fg={COLORS.ui.label}>
            Arrows Move SPACE Shoot {isTeamGame(state) ? 'X Menu' : 'P Pause X End'} ? Help Q Quit
          </text>
          <box flexGrow={1} />
          <PlayerScores roster={roster} currentPlayerId={currentPlayerId} tick={state.tick} heart={symbols.heart} />
        </box>
        <TeamControls state={state} playerId={currentPlayerId} news={news} confirmForfeit={confirmForfeit} />
      </box>
    </box>
  )
}

// ─── Game Sprites ──────────────────────────────────────────────────────────────

// Rescues descend at server coordinates without a marker or respawn ghost on the ground.
function ReturningShip({ player, y }: { player: Player; y: number }) {
  const sprite = getSprites().player.a
  return (
    <text
      position="absolute"
      top={Math.round(y)}
      left={player.x - Math.floor(SPRITE_SIZE.player.width / 2)}
      fg={getPlayerColor(player.slot)}
      zIndex={1}
    >
      {`v${sprite[0].slice(1, -1)}v\n${sprite[1]}`}
    </text>
  )
}

function PlayerShip({ marker, tick, glow }: { marker: ShipMarker; tick: number; glow?: string }) {
  const { player, local, x, left, label } = marker
  const shield = shipStatus(player, tick) === 'SHIELD'
  const color = getPlayerColor(player.slot)
  const sprite = getSprites().player.a
  const nose = sprite[0].slice(1, -1)
  const top = shield ? `[${nose}]` : glow ? `>${nose}<` : sprite[0]

  return (
    <>
      <box
        position="absolute"
        top={LAYOUT.PLAYER_Y}
        left={x - Math.floor(SPRITE_SIZE.player.width / 2)}
        width={SPRITE_SIZE.player.width}
        height={SPRITE_SIZE.player.height}
        flexDirection="column"
        zIndex={!player.alive ? 1 : local ? 3 : 2}
      >
        {player.alive ? (
          <>
            <text
              fg={shield ? COLORS.ui.selectedText : GRADIENT_COLORS.player[player.slot].bright}
              bg={glow ?? BACKGROUND}
            >
              {top}
            </text>
            <text fg={color} bg={glow}>
              {sprite[1]}
            </text>
          </>
        ) : (
          <text fg={COLORS.ui.label} top={1}>
            {' - + - '}
          </text>
        )}
      </box>
      <text
        position="absolute"
        top={MARKER_Y}
        left={left}
        zIndex={6}
        fg={color}
        bg={BACKGROUND}
        attributes={local ? TextAttributes.BOLD | TextAttributes.INVERSE : TextAttributes.BOLD}
      >
        {label}
      </text>
    </>
  )
}

function PlayerScores({
  roster,
  currentPlayerId,
  tick,
  heart,
}: {
  roster: Player[]
  currentPlayerId: string
  tick: number
  heart: string
}) {
  // Allow 72 cells beside the controls, even with four long or wide names.
  // A solo player gets 48, as the solo controls are longer.
  if (!roster.length) return null
  const width = Math.min(48, Math.floor(72 / roster.length))
  return (
    <box flexDirection="row">
      {roster.map((p) => {
        const local = p.id === currentPlayerId
        const status = local ? '' : shipStatus(p, tick)
        const tag = `${local ? '^' : ''}P${p.slot} `
        const stats = `:${p.kills} ${heart}${p.lives}`
        // At four players there are seven cells beside a three-digit kill count.
        const name =
          status === 'CAPTURED' ? 'HELD' : status === 'RETURNING' ? 'RESCUED' : status || p.name.replace(/\s/g, ' ')
        return (
          <box key={p.id} flexDirection="row" width={width} height={1} paddingLeft={1} justifyContent="flex-end">
            <text fg={getPlayerColor(p.slot)}>{tag}</text>
            <text
              fg={status ? COLORS.ui.warning : getPlayerColor(p.slot)}
              maxWidth={Math.max(0, width - 1 - tag.length - stats.length)}
              wrapMode="none"
            >
              {name}
            </text>
            <text fg={COLORS.ui.label}>{stats}</text>
          </box>
        )
      })}
    </box>
  )
}

// 2-line barrier segments
function Barrier({ barrier }: { barrier: BarrierEntity }) {
  return (
    <>
      {barrier.segments
        .filter((s) => s.health > 0)
        .map((seg) => {
          const sprite = getSprites().barrier[seg.health as 1 | 2 | 3 | 4]
          const color = COLORS.barrier[seg.health as 1 | 2 | 3 | 4] || COLORS.ui.dim
          return (
            <box
              key={`${seg.offsetX}-${seg.offsetY}`}
              position="absolute"
              top={LAYOUT.BARRIER_Y + seg.offsetY * SPRITE_SIZE.barrier.height}
              left={barrier.x + seg.offsetX * SPRITE_SIZE.barrier.width}
              flexDirection="column"
            >
              <text fg={color}>{sprite[0]}</text>
              <text fg={color}>{sprite[1]}</text>
            </box>
          )
        })}
    </>
  )
}

// UFO sprite - mystery ship at top of screen with color cycling
function UFOSprite({ ufo, tick }: { ufo: UFOEntity; tick: number }) {
  const color = getUFOColor(tick)
  const frame = getAnimationFrame<readonly [string, string]>(getSprites().ufo, tick)

  return (
    <box position="absolute" top={ufo.y} left={ufo.x} width={SPRITE_SIZE.ufo.width} flexDirection="column">
      <text fg={color}>{frame[0]}</text>
      <text fg={color}>{frame[1]}</text>
    </box>
  )
}
