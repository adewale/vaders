/**
 * The numbers that decide how the game feels under the fingers. They live in one
 * table because the workshop's Feel room changes them while a match is running.
 */
export const FEEL = {
  /** Press fire this many ticks before the gun is ready and the shot still counts. */
  shotBufferTicks: 4,
  /** How long your own shot stays on screen before the server confirms it. 0 waits for the server. */
  shotShownMs: 300,
  /** Kills this close together climb the scale. Long enough to line up the next alien, short enough to lose. */
  killStreakTicks: 30,
  /** How far the screen shakes when you are hit, in pixels, and for how many ticks. */
  shake: 2,
  shakeTicks: 10,
}
