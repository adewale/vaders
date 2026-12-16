// client/src/components/WaveAnnounce.tsx
// Dramatic wave announcement: gradient digits + animated braille border.
//
// Three degradation tiers:
// - Truecolor + Unicode: gradient digits, animated braille border + ripple
// - 256-color + Unicode: flat color digits, animated braille border + ripple
// - ASCII-only: plain ASCII digit font, no animation

import { useState, useEffect, useMemo } from 'react'
import { waveBrief, waveTitle } from '../../../shared/chapter'
import { GradientText } from './GradientText'
import { composeDigits } from '../digitFont'
import { waveColors } from '../../../client-core/src/animation/waveTheme'
import { isReduceMotionEnabled } from '../hooks/useDamageFeedback'
import { getWaveGradient } from '../gradient'
import { WaveBorderAnimation, type BorderCell } from '../animation/waveBorder'
import { supportsRichColor, supportsBraille, getTerminalCapabilities, convertColorForTerminal } from '../terminal'

const ANIMATION_INTERVAL_MS = 47

interface WaveAnnounceProps {
  waveNumber: number
  terminalWidth: number
  terminalHeight: number
}

export function WaveAnnounce({ waveNumber, terminalWidth, terminalHeight }: WaveAnnounceProps) {
  const caps = getTerminalCapabilities()
  const reducedMotion = isReduceMotionEnabled()
  const [, accent] = waveColors(waveNumber)
  const richColor = supportsRichColor(caps)
  const braille = supportsBraille(caps)
  const title = waveTitle(waveNumber)
  const brief = waveBrief(waveNumber)

  // Compose digit art
  const {
    text: digitText,
    width: digitWidth,
    height: digitHeight,
  } = useMemo(() => composeDigits(waveNumber, !braille), [waveNumber, braille])

  // Select gradient
  const gradientColors = useMemo(() => getWaveGradient(waveNumber), [waveNumber])

  // Leave the entire announcement clear of the animated ripple, including the hint.
  const contentWidth = Math.max(digitWidth, title.length, brief.length) + 4
  const contentHeight = digitHeight + 6 // three text rows and three gaps
  const boxWidth = Math.max(contentWidth + 6, Math.floor(terminalWidth * 0.6))
  const boxHeight = Math.max(digitHeight + 12, Math.floor(terminalHeight * 0.75))
  const boxLeft = Math.max(0, Math.floor((terminalWidth - boxWidth) / 2))
  const boxTop = Math.max(0, Math.floor((terminalHeight - boxHeight) / 2))
  const contentTop = boxTop + Math.floor((boxHeight - contentHeight) / 2)
  const labelColor = richColor && braille ? accent : convertColorForTerminal('#ffff00', caps)

  // Build animation config (shared between initial frame and effect)
  const animConfig = useMemo(
    () => ({
      boxWidth,
      boxHeight,
      waveNumber,
      contentWidth,
      contentHeight,
      innerPadding: Math.floor((boxWidth - contentWidth) / 2) - 1,
    }),
    [boxWidth, boxHeight, waveNumber, contentWidth, contentHeight],
  )

  // Compute first frame synchronously so the initial render isn't empty
  const initialCells = useMemo(() => {
    if (!braille) return []
    const anim = new WaveBorderAnimation(animConfig)
    anim.update()
    return anim.getCells()
  }, [braille, animConfig])

  // Animation state — seeded with the first frame to avoid flash
  const [borderCells, setBorderCells] = useState<BorderCell[]>(initialCells)

  useEffect(() => {
    // Sync initial cells when config changes (useMemo runs before useEffect)
    setBorderCells(initialCells)
  }, [initialCells])

  useEffect(() => {
    if (!braille || reducedMotion) return

    const anim = new WaveBorderAnimation(animConfig)
    // Skip ahead past frame 0 since initialCells already rendered it
    anim.update()

    const id = setInterval(() => {
      anim.update()
      setBorderCells(anim.getCells())
    }, ANIMATION_INTERVAL_MS)

    return () => clearInterval(id)
  }, [braille, animConfig, reducedMotion])

  return (
    <box width={terminalWidth} height={terminalHeight}>
      <box
        position="absolute"
        top={contentTop}
        width={terminalWidth}
        alignItems="center"
        flexDirection="column"
        gap={1}
      >
        <text fg={labelColor}>
          <b>WAVE</b>
        </text>
        {richColor && braille ? (
          <GradientText text={digitText} colors={gradientColors} />
        ) : (
          <text width={digitWidth} height={digitHeight} fg={labelColor}>
            <b>{digitText}</b>
          </text>
        )}
        <text fg={labelColor}>
          <b>{title}</b>
        </text>
        <text fg="#ffffff">{brief}</text>
      </box>

      {/* Braille border + ripple cells */}
      {braille &&
        borderCells.map((cell, _i) => (
          <text
            key={`${cell.x}-${cell.y}`}
            position="absolute"
            top={boxTop + cell.y}
            left={boxLeft + cell.x}
            fg={convertColorForTerminal(cell.color, caps)}
          >
            {cell.char}
          </text>
        ))}
    </box>
  )
}
