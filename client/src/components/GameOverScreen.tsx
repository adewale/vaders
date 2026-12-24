// client/src/components/GameOverScreen.tsx
// Game over screen with final stats

import { useState, useEffect } from 'react'
import type { GameState } from '../../../shared/types'
import { type BestResult, bestLine } from '../../../client-core/src/best'
import { explainDefeat } from '../../../client-core/src/defeat'
import { matchHighlight } from '../../../shared/chapter'
import { teamSummary } from '../../../shared/team'
import { ASCII_BORDER, ASCII_SYMBOLS, UNICODE_SYMBOLS } from '../capabilities'
import { useSeatNotice } from './TeamControls'
import { isReduceMotionEnabled } from '../hooks/useDamageFeedback'
import { COLORS, getPlayerColor } from '../sprites'
import { useTerminalSize } from '../hooks/useTerminalSize'
import { GradientText } from './GradientText'
import { GRADIENT_PRESETS, interpolateGradient } from '../gradient'
import { supportsBraille, supportsRichColor, getTerminalCapabilities, convertColorForTerminal } from '../terminal'
import { ConfettiSystem, getConfettiDisplayColor } from '../animation/confetti'

interface GameOverScreenProps {
  state: GameState
  currentPlayerId: string
  selectedIndex: number
  best?: BestResult | null
  news?: string
  onPlayAgain?: () => void
  onMainMenu?: () => void
}

export function isVictory(state: GameState): boolean {
  return state.result === 'victory'
}

export function rematchStatus(state: GameState, currentPlayerId: string) {
  if (state.status !== 'game_over' || !state.teamStats) return null
  // A reserved seat still counts until the server removes it. Its vote is withdrawn on disconnect.
  const players = Object.values(state.players)
  const votes = players.filter((p) => state.readyPlayerIds.includes(p.id)).length
  return { votes, total: players.length, voted: state.readyPlayerIds.includes(currentPlayerId) }
}

export function GameOverScreen({
  state,
  currentPlayerId,
  selectedIndex,
  best,
  news,
  onPlayAgain,
  onMainMenu,
}: GameOverScreenProps) {
  const { terminalWidth, terminalHeight, gameWidth } = useTerminalSize()
  const players = Object.values(state.players).sort((a, b) => b.kills - a.kills)
  const victory = isVictory(state)
  const richColor = supportsRichColor()
  const caps = getTerminalCapabilities()
  const unicode = supportsBraille(caps)
  const symbols = unicode ? UNICODE_SYMBOLS : ASCII_SYMBOLS
  const reducedMotion = isReduceMotionEnabled()
  const rematch = rematchStatus(state, currentPlayerId)
  const notice = useSeatNotice(state, currentPlayerId)
  const summary = teamSummary(state)
  const defeat = explainDefeat(state, currentPlayerId)
  const retryLabel = rematch
    ? rematch.voted
      ? 'Withdraw Vote'
      : 'Vote for Rematch'
    : state.mode === 'coop'
      ? 'Play Solo'
      : 'Play Again'

  const menuItems = [
    ...(onPlayAgain ? [{ label: retryLabel, key: 'R' }] : []),
    ...(onMainMenu ? [{ label: rematch ? 'Leave to Main Menu' : 'Main Menu', key: 'M' }] : []),
    { label: 'Quit', key: 'Q' },
  ]

  const ascii = (text: string) => (unicode ? text : text.replaceAll('’', "'"))
  const boxWidth = Math.min(70, gameWidth - 4)

  // Victory confetti
  const [confettiParticles, setConfettiParticles] = useState<
    Array<{ x: number; y: number; char: string; color: string }>
  >([])

  useEffect(() => {
    if (!victory || reducedMotion) return

    const system = new ConfettiSystem(
      { width: terminalWidth, height: terminalHeight },
      { maxParticles: 100, particlesPerBurst: 20, useAscii: !unicode },
    )
    system.start()

    const id = setInterval(() => {
      system.update()
      if (!system.isRunning() && !system.hasVisibleParticles()) {
        clearInterval(id)
        setConfettiParticles([])
        return
      }
      setConfettiParticles(
        system.getVisibleParticles().map((p) => ({
          x: Math.round(p.x),
          y: Math.round(p.y),
          char: p.char,
          color: getConfettiDisplayColor(p.color, p.opacity),
        })),
      )
    }, 50)

    return () => clearInterval(id)
  }, [victory, terminalWidth, terminalHeight, reducedMotion, unicode])

  // Header text
  const headerText = victory ? `${symbols.star} VICTORY ${symbols.star}` : `${symbols.cross} GAME OVER ${symbols.cross}`
  const headerPreset = victory ? GRADIENT_PRESETS.victory : GRADIENT_PRESETS.danger
  const headerFallback = victory ? COLORS.ui.success : COLORS.ui.error

  return (
    <box width={terminalWidth} height={terminalHeight} justifyContent="center" alignItems="center">
      {/* Confetti behind dialog */}
      {confettiParticles.map((p, i) => (
        <text key={`c-${i}`} position="absolute" top={p.y} left={p.x} fg={convertColorForTerminal(p.color, caps)}>
          {p.char}
        </text>
      ))}

      <box
        flexDirection="column"
        width={boxWidth}
        borderStyle="double"
        customBorderChars={unicode ? undefined : ASCII_BORDER}
        backgroundColor="#080d19"
        zIndex={1}
        borderColor={headerFallback}
        paddingLeft={2}
        paddingRight={2}
        paddingTop={1}
        paddingBottom={1}
      >
        {richColor ? (
          <GradientText text={headerText} colors={headerPreset} fallbackColor={headerFallback} richColor={richColor} />
        ) : (
          <text fg={headerFallback}>
            <b>{headerText}</b>
          </text>
        )}
        <box height={1} />
        {richColor ? (
          <GradientText
            text={`Final Score: ${state.score}`}
            colors={GRADIENT_PRESETS.victory}
            fallbackColor={COLORS.ui.score}
            richColor={richColor}
          />
        ) : (
          <text fg={COLORS.ui.score}>Final Score: {state.score}</text>
        )}
        {richColor ? (
          <GradientText
            text={`Wave Reached: ${state.wave}`}
            colors={GRADIENT_PRESETS.ocean}
            fallbackColor={COLORS.ui.wave}
            richColor={richColor}
          />
        ) : (
          <text fg={COLORS.ui.wave}>Wave Reached: {state.wave}</text>
        )}
        {best && <text fg={best.newScore ? COLORS.ui.success : COLORS.ui.label}>{bestLine(best)}</text>}
        {summary && <text fg={COLORS.ui.selectedText}>{summary}</text>}
        {defeat && (
          <box flexDirection="column" marginTop={1}>
            <text fg={COLORS.ui.warning}>{ascii(defeat.reason)}</text>
            {defeat.tip && <text fg={COLORS.ui.selectedText}>{ascii(defeat.tip)}</text>}
            {defeat.tally && <text fg={COLORS.ui.label}>{ascii(defeat.tally)}</text>}
          </box>
        )}
        <box height={1} />
        <text fg={COLORS.ui.selectedText}>
          <b>Player Stats:</b>
        </text>
        {players.map((p, i) => {
          const playerColor = getPlayerColor(p.slot)
          const highlight = matchHighlight(p)
          return (
            <box key={p.id} flexDirection="column">
              <box flexDirection="row" height={1}>
                <text fg={i === 0 ? COLORS.ui.score : playerColor}>
                  {i + 1}. P{p.slot} {p.name.replace(/\s/g, ' ')}
                  {p.id === currentPlayerId ? ' (you)' : ''}
                </text>
                <box flexGrow={1} />
                <text fg={COLORS.ui.selectedText}>{p.kills} kills</text>
              </box>
              {highlight && <text fg={playerColor}>{`      ${highlight}`}</text>}
            </box>
          )
        })}
        {(news || notice) && <text fg={COLORS.ui.warning}>{news || notice}</text>}
        {rematch && (
          <>
            <box height={1} />
            <text fg={COLORS.ui.title}>
              <b>
                Rematch votes: {rematch.votes}/{rematch.total}
              </b>
              {'  '}Room {state.roomCode}
            </text>
            <text fg={COLORS.ui.label}>Everyone who stays must vote to return to this lobby.</text>
            <text fg={COLORS.ui.label}>{notice ? 'Reserved seats count too. ' : ''}Ready up again to start.</text>
          </>
        )}
        <box height={1} />
        <box flexDirection="column">
          {menuItems.map((item, i) => {
            const selected = selectedIndex === i
            const labelColors =
              selected && richColor ? interpolateGradient(GRADIENT_PRESETS.vaders, item.label.length) : null
            return (
              <box key={item.key} flexDirection="row" height={1}>
                <text fg={COLORS.ui.selected}>{selected ? '> ' : '  '}</text>
                <text fg={selected ? COLORS.ui.selectedText : COLORS.ui.label}>
                  <span fg={COLORS.ui.hotkey}>[{item.key}]</span>{' '}
                  {labelColors
                    ? item.label.split('').map((ch, ci) => (
                        <span key={ci} fg={labelColors[ci]}>
                          {ch}
                        </span>
                      ))
                    : item.label}
                </text>
              </box>
            )
          })}
        </box>
        <box height={1} />
        <text fg={COLORS.ui.label}>{'Up/Down Navigate   Enter Select'}</text>
      </box>
    </box>
  )
}

// Helper to get menu item count for this screen
export function getGameOverMenuItemCount(hasPlayAgain: boolean, hasMainMenu: boolean): number {
  return (hasPlayAgain ? 1 : 0) + (hasMainMenu ? 1 : 0) + 1 // +1 for Quit
}
