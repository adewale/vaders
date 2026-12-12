import type { GameState } from '../../shared/types'

/** Dev-only values exposed once the first game sync arrives. */
export interface GameWindow extends Window {
  __VADERS_STATE__: GameState
  __VADERS_CONNECTED__: boolean
  __VADERS_PLAYER_ID__: string
}
