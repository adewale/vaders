// client/src/sprites.ts
// Game sprites for 120x36 standard size - 7-wide braille sprites with animation frames

// Import standard dimensions from shared (single source of truth)
import { STANDARD_WIDTH, STANDARD_HEIGHT } from '../../shared/types'
export { STANDARD_WIDTH, STANDARD_HEIGHT }

// Bitmap data and colors live in client-core
export { PIXEL_ART, SPRITE_SIZE, getAnimationFrame, type AnimatedSprite } from '../../client-core/src/sprites/bitmaps'
import { COLORS } from '../../client-core/src/sprites/colors'
export { COLORS, GRADIENT_COLORS, getPlayerColor } from '../../client-core/src/sprites/colors'

// Import terminal capabilities for sprite selection and color conversion
import { getTerminalCapabilities, convertColorObject, supportsBraille } from './terminal'
import type { TerminalCapabilities } from './terminal'

// The drawings themselves are plain strings, shared with the sound and art preview page.
import {
  ASCII_LOGO,
  ASCII_SPINNER_FRAMES,
  ASCII_SPRITES,
  BRAILLE_SPINNER_FRAMES,
  LOGO_ASCII,
  SPRITES,
} from '../../client-core/src/sprites/terminal'
export {
  ALIEN_PARADE,
  ASCII_LOGO,
  ASCII_SPINNER_FRAMES,
  ASCII_SPRITES,
  BRAILLE_SPINNER_FRAMES,
  LOGO_ASCII,
  pixelsToBraille,
  SPRITES,
} from '../../client-core/src/sprites/terminal'

/**
 * Get spinner frames appropriate for the current terminal.
 * Returns braille frames for Unicode terminals, ASCII twirl for limited ones.
 */
export function getSpinnerFrames(caps?: TerminalCapabilities): readonly string[] {
  return supportsBraille(caps) ? BRAILLE_SPINNER_FRAMES : ASCII_SPINNER_FRAMES
}

// ─── Sprite Selection Based on Terminal Capabilities ─────────────────────────

/**
 * Get the appropriate sprites based on terminal capabilities.
 * Returns braille sprites for modern terminals, ASCII for limited ones.
 */
export function getSprites() {
  return supportsBraille() ? SPRITES : ASCII_SPRITES
}

/**
 * Get the appropriate logo based on terminal capabilities.
 */
export function getLogo() {
  const caps = getTerminalCapabilities()
  return caps.supportsUnicode ? LOGO_ASCII : ASCII_LOGO
}

// ─── Helper Functions ─────────────────────────────────────────────────────────

import type { PlayerSlot } from '../../shared/types'

// Color conversion is now handled by the terminal compatibility layer
// via convertColorForTerminal() and convertColorObject() imports

// Cache the converted colors (computed once at module load)
const _termCaps = getTerminalCapabilities()
const _needsConversion = !_termCaps.supportsTrueColor

/**
 * Get colors appropriate for the current terminal.
 * For true color terminals, returns original hex colors.
 * For 256-color terminals (Apple Terminal), returns converted colors.
 *
 * Usage: Replace `COLORS.alien.squid` with `getColors().alien.squid`
 */
export function getColors(): typeof COLORS {
  if (!_needsConversion) {
    return COLORS
  }
  // Return converted colors for 256-color terminals
  return convertColorObject(COLORS)
}

/**
 * Get a terminal-appropriate color for a player slot.
 * This is the terminal-aware version of getPlayerColor.
 */
export function getTerminalPlayerColor(slot: PlayerSlot, fallbackColor?: string): string {
  const colors = getColors()
  return colors.player[slot] ?? fallbackColor ?? colors.player[1]
}
