// How a real match went, wave by wave, for the game_over log line.
//
// The fields match GameResult in sim/runner.ts, so tools/difficulty-report.html
// can chart people and bots side by side. See specs/difficulty-tuning-spec.md §4.
import type { GameState, ServerEvent } from '../../shared/types'

export interface MatchRecord {
  playerCount: number // At the start. Someone may leave.
  livesLostByWave: number[] // index = wave, 0 unused
  waveClearTicks: number[] // index = wave, 0 unused. Only cleared waves.
  waveStart: number
  startedAt: number // Wall clock, to report the real tick rate
}

export function startRecord(playerCount: number): MatchRecord {
  return { playerCount, livesLostByWave: [0], waveClearTicks: [0], waveStart: 0, startedAt: Date.now() }
}

/** Note one tick. `before` is the state the tick started from. */
export function recordTick(
  record: MatchRecord,
  before: Pick<GameState, 'wave' | 'status'>,
  after: Pick<GameState, 'tick' | 'status'>,
  events: readonly ServerEvent[],
): void {
  const { livesLostByWave: lost, waveClearTicks: clear } = record
  while (lost.length <= before.wave) lost.push(0)
  if (after.status === 'playing' && before.status !== 'playing') record.waveStart = after.tick
  for (const event of events) {
    if (event.type !== 'event') continue
    if (event.name === 'player_died') lost[before.wave]++
    if (event.name === 'wave_complete') clear[before.wave] = after.tick - record.waveStart
  }
}
