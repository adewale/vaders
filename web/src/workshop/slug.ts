/** "Player 1 ship (cyan)" becomes "player-1-ship-cyan". */
export const slug = (name: string) =>
  name
    .toLowerCase()
    .replace(/[’'“”]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
