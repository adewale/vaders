// Plays every wave on its own, many times, with bots, and writes what happened
// to src/workshop/measured.json for the workshop's Difficulty room.
//
//   cd web && bun run measure:waves            (a few minutes, on every core)
//
// Each game starts one wave with whole shelters and ships that always return,
// so a figure describes that wave and not how the waves before it went.
import { cpus } from 'node:os'
import { fileURLToPath } from 'node:url'
import { DEFAULT_DIFFICULTY } from '../../shared/types'
import { gameReducer } from '../../worker/src/game/reducer'
import { newMatch, orders } from '../src/workshop/game/room'

const WAVES = 32 // Four chapters. The last one repeats from there on.
const GAMES = 20
const LIMIT = 30 * 180 // Three minutes of play.
const SKILLS = ['competent', 'novice'] as const

interface Measure {
  /** Ships lost per player. */
  losses: number
  /** How far that average could be out: its standard error. */
  error: number
  /** Seconds to clear, the middle game. An unfinished game counts as three minutes. */
  seconds: number
  /** Share of games that ended with the aliens landing. */
  landed: number
}

function measure(wave: number, crew: number, skill: (typeof SKILLS)[number]): Measure {
  let landed = 0
  const lost: number[] = []
  const seconds: number[] = []
  for (let seed = 1; seed <= GAMES; seed++) {
    let state = newMatch({ wave, crew, from: 'start' }, seed * 7919)
    const start = state.tick
    let losses = 0
    while (state.status === 'playing' && state.tick - start < LIMIT) {
      for (const order of orders(state, skill, seed)) state = gameReducer(state, order).state
      const { state: next, events } = gameReducer(state, { type: 'TICK' })
      losses += events.filter((e) => e.name === 'player_died').length
      for (const p of Object.values(next.players)) p.lives = next.maxLives
      state = next
    }
    lost.push(losses / crew)
    if (state.status === 'game_over') landed++
    seconds.push((state.tick - start) / 30)
  }
  seconds.sort((a, b) => a - b)
  const losses = lost.reduce((a, b) => a + b) / GAMES
  const spread = lost.reduce((sum, n) => sum + (n - losses) ** 2, 0) / (GAMES - 1)
  const round = (n: number) => Math.round(100 * n) / 100
  return {
    losses: round(losses),
    error: round(Math.sqrt(spread / GAMES)),
    seconds: Math.round(seconds[GAMES / 2]),
    landed: landed / GAMES,
  }
}

const [share] = process.argv.slice(2)
const jobs = SKILLS.flatMap((skill) =>
  [1, 2, 3, 4].flatMap((crew) => Array.from({ length: WAVES }, (_, i) => ({ skill, crew, wave: i + 1 }))),
)
if (share) {
  const [mine, of] = share.split('/').map(Number)
  const done = jobs.map((job, i) => (i % of === mine ? { i, ...measure(job.wave, job.crew, job.skill) } : undefined))
  console.log(JSON.stringify(done.filter(Boolean)))
} else {
  const of = cpus().length
  const parts = await Promise.all(
    Array.from({ length: of }, async (_, mine) => {
      const part = Bun.spawn(['bun', fileURLToPath(import.meta.url), `${mine}/${of}`], { stdout: 'pipe' })
      return JSON.parse(await new Response(part.stdout).text()) as (Measure & { i: number })[]
    }),
  )
  const all = Object.fromEntries(SKILLS.map((s) => [s, [[], [], [], []] as Measure[][]]))
  for (const { i, ...found } of parts.flat()) all[jobs[i].skill][jobs[i].crew - 1][jobs[i].wave - 1] = found
  const file = fileURLToPath(new URL('../src/workshop/measured.json', import.meta.url))
  await Bun.write(file, `${JSON.stringify({ games: GAMES, difficulty: DEFAULT_DIFFICULTY, ...all })}\n`)
  console.log(`Wrote ${file}`)
}
