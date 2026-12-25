import { describe, expect, it } from 'vitest'
import { leaders } from './leaders'

type Box = [number, number, number, number]
const [WIDTH, HEIGHT] = [732, 458]
const thing = (name: string, ...box: Box) => ({ name, box })
/** Taken from the lobby and the results of a match with four players. */
const LOBBY = [
  thing('Background art', 0, 0, 1, 1),
  thing('Heading', 0.41, 0.12, 0.18, 0.08),
  thing('Room code', 0.27, 0.43, 0.25, 0.06),
  thing('Copy link button', 0.54, 0.43, 0.1, 0.05),
  thing('Room QR code', 0.66, 0.37, 0.08, 0.12),
  ...[0, 1, 2, 3].map((i) => thing(`Seat ${i + 1}`, 0.13 + i * 0.19, 0.56, 0.18, 0.28)),
  thing('Ready button', 0.46, 0.92, 0.08, 0.05),
]
const RESULTS = [
  thing('Heading', 0.32, 0.03, 0.36, 0.1),
  thing('Score', 0.41, 0.2, 0.17, 0.07),
  thing('Wave and kills', 0.39, 0.29, 0.22, 0.03),
  thing('Team summary', 0.37, 0.33, 0.26, 0.03),
  thing('Best score', 0.4, 0.37, 0.2, 0.03),
  thing('Scoreboard', 0.17, 0.5, 0.67, 0.4),
  ...[0, 1, 2, 3].map((i) => thing(`Scoreboard place ${i + 1}`, 0.17 + i * 0.172, 0.53, 0.155, 0.34)),
  thing('Rematch votes', 0.43, 0.88, 0.14, 0.03),
  thing('Rematch button', 0.35, 0.93, 0.09, 0.05),
  thing('Leave button', 0.45, 0.93, 0.07, 0.05),
  thing('Share score button', 0.53, 0.93, 0.12, 0.05),
]

describe('The lines from names to things', () => {
  it.each([
    ['lobby', LOBBY],
    ['results', RESULTS],
  ])('reach everything in the %s without running through anything else', (_, aside) => {
    const lines = leaders(aside, WIDTH, HEIGHT)
    expect(lines.map((l) => l.name).sort()).toEqual(aside.map((a) => a.name).sort())
    for (const { name, side, level, to } of lines) {
      const [from, until] = side === 'left' ? [0, to[0]] : [to[0], WIDTH]
      const own = aside.find((a) => a.name === name)!
      for (const other of aside) {
        const [x, y, w, h] = other.box
        if (other === own || w > 0.6 || name === 'Scoreboard') continue
        const hit = from < (x + w) * WIDTH && until > x * WIDTH && level > y * HEIGHT && level < (y + h) * HEIGHT
        expect(hit && `${name} runs through ${other.name}`).toBe(false)
      }
    }
  })

  it('keep their names apart, and inside the height of the picture', () => {
    for (const aside of [LOBBY, RESULTS]) {
      const lines = leaders(aside, WIDTH, HEIGHT)
      for (const side of ['left', 'right']) {
        const heights = lines
          .filter((l) => l.side === side)
          .map((l) => l.y)
          .sort((a, b) => a - b)
        for (let i = 1; i < heights.length; i++) expect(heights[i] - heights[i - 1]).toBeGreaterThanOrEqual(26)
        expect(Math.max(...heights)).toBeLessThanOrEqual(HEIGHT)
      }
    }
  })
})
