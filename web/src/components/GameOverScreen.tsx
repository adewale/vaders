import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useDevice } from './DeviceGate'
import type { GameState, Player, PlayerSlot } from '../../../shared/types'
import { matchHighlight, waveTitle } from '../../../shared/chapter'
import { teamSummary } from '../../../shared/team'
import { type BestResult, bestLine } from '../../../client-core/src/best'
import { explainDefeat } from '../../../client-core/src/defeat'
import { COLORS } from '../../../client-core/src/sprites/colors'
import { MenuHeroes } from './MenuHeroes'
import { PilotPortrait } from './PilotPortrait'
import { MenuBackground } from './MenuBackground'
import { CelHeading } from './CelHeading'
import { useArtStyle } from './ArtStyle'
import { PlayerShipIcon } from './PlayerShipIcon'
import { HintsBar } from './HintsBar'
import { ReservedSeats } from './ReservedSeats'

interface LeaderboardEntry {
  player: Player
  rank: number // Dense ranking (1, 2, 2, 4)
  isTopScorer: boolean
}

/**
 * Rank players by kills descending and compute dense rankings.
 * All players tied for first receive a trophy (isTopScorer = true).
 * Ties below first share a rank (dense ranking: 1, 2, 2, 4).
 */
function rankPlayers(players: Record<string, Player>): LeaderboardEntry[] {
  const sorted = Object.values(players)
    .slice()
    .sort((a, b) => b.kills - a.kills)
  if (sorted.length === 0) return []
  const topKills = sorted[0].kills
  const result: LeaderboardEntry[] = []
  for (let i = 0; i < sorted.length; i++) {
    const p = sorted[i]
    // Dense ranking: rank = 1 + number of players strictly ahead on kills
    const rank = 1 + sorted.filter((q) => q.kills > p.kills).length
    result.push({
      player: p,
      rank,
      isTopScorer: p.kills === topKills,
    })
  }
  return result
}

interface GameOverScreenProps {
  state: GameState
  playerId: string | null
  best?: BestResult | null
  onReplay: () => void
  onRematch?: (want: boolean) => void
  onQuit: () => void
}

export function GameOverScreen({ state, playerId, best, onReplay, onRematch, onQuit }: GameOverScreenProps) {
  const { touch } = useDevice()
  const cel = useArtStyle() === 'cel'
  const isVictory = state.result === 'victory'
  const player = playerId ? state.players[playerId] : null
  const leaderboard = useMemo(() => rankPlayers(state.players), [state.players])

  // Team stats arrived with voting and survive a switch to solo when a
  // teammate leaves. Older Workers send mode=coop but cannot accept votes.
  const rematch = !!state.teamStats
  const summary = teamSummary(state)
  const defeat = explainDefeat(state, playerId)
  // A reserved seat still blocks the lobby until the teammate returns or expires.
  const votes = leaderboard.filter(
    ({ player }) => player.rejoinUntil == null && state.readyPlayerIds.includes(player.id),
  ).length
  const voted = !!player && state.readyPlayerIds.includes(player.id)
  const canVote = !!onRematch && !!player && player.rejoinUntil == null
  const replayLabel = rematch
    ? voted
      ? 'Withdraw vote'
      : 'Rematch'
    : state.mode === 'coop'
      ? 'Play Solo'
      : 'Play Again'
  const leaveLabel = rematch || state.mode === 'coop' ? 'Leave' : touch ? 'Menu' : 'Quit'

  const handleReplay = useCallback(() => {
    if (!rematch) onReplay()
    else if (canVote) onRematch?.(!voted)
  }, [rematch, onReplay, canVote, onRematch, voted])

  const headline = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    // Announce the final score and team stats once, without stealing focus on votes.
    headline.current?.focus({ preventScroll: true })
  }, [])

  const handleShare = useCallback(() => {
    const origin = typeof window !== 'undefined' ? window.location.href : ''
    const text = `I scored ${state.score} on wave ${state.wave} in Vaders! Play at ${origin}`
    const url = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`
    window.open(url, '_blank')
  }, [state.score, state.wave])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.repeat) {
        if (e.key === 'Enter') e.preventDefault()
        return
      }
      if (e.key === 'Enter' && e.target instanceof HTMLButtonElement) return
      if (e.key === 'r' || e.key === 'R' || e.key === 'Enter') {
        e.preventDefault()
        handleReplay()
      } else if (e.key === 'q' || e.key === 'Q' || e.key === 'Escape') {
        onQuit()
      } else if (e.key === 'x' || e.key === 'X') {
        handleShare()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [handleReplay, onQuit, handleShare])

  return (
    <MenuBackground wave={state.wave}>
      {cel && !touch && !isVictory && <MenuHeroes scene="defeat" menu={leaderboard.length > 2 ? 1000 : 740} />}
      <div
        className={cel && !touch ? 'vaders-screen results-screen desk' : 'vaders-screen results-screen'}
        style={
          touch || cel
            ? undefined
            : {
                width: '100%',
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'safe center',
                position: 'relative',
                maxHeight: '100dvh',
                top: '50%',
                transform: 'translateY(-50%)',
                overflowY: 'auto',
                fontFamily: 'var(--font-body)',
                fontSize: 18,
                boxSizing: 'border-box',
              }
        }
      >
        <h1
          ref={headline}
          tabIndex={-1}
          aria-describedby="match-score"
          data-testid="game-over-headline"
          className={`vaders-headline ${isVictory ? 'vaders-headline--victory' : 'vaders-headline--defeat'}`}
          style={
            cel
              ? undefined
              : {
                  color: isVictory ? COLORS.ui.success : COLORS.ui.error,
                  fontFamily: 'var(--font-display)',
                  fontSize: touch ? undefined : 'min(8vw, 56px)',
                  letterSpacing: '0.18em',
                  fontWeight: 'bold',
                  textShadow: isVictory
                    ? '0 0 28px rgba(0, 255, 0, 0.7), 0 0 56px rgba(0, 255, 0, 0.35)'
                    : '0 0 28px rgba(255, 0, 0, 0.7), 0 0 56px rgba(255, 0, 0, 0.35)',
                  margin: 0,
                }
          }
        >
          {cel ? <CelHeading title={isVictory ? 'VICTORY' : 'GAME OVER'} /> : isVictory ? 'VICTORY' : 'GAME OVER'}
        </h1>

        <div
          id="match-score"
          className="match-score"
          style={
            cel
              ? undefined
              : {
                  marginTop: touch ? 0 : 12,
                  color: COLORS.ui.selectedText,
                  textAlign: 'center',
                  border: `1px solid ${COLORS.ui.border}`,
                  padding: touch ? 8 : '10px 24px',
                  background: 'rgba(0, 0, 0, 0.45)',
                  borderRadius: 4,
                }
          }
        >
          <p style={cel ? undefined : { color: COLORS.ui.score, fontSize: 24, margin: 0 }}>
            Score: {cel ? <strong>{state.score}</strong> : state.score}
          </p>
          <div className="match-stats" style={cel ? undefined : { color: COLORS.ui.label }}>
            <span>
              {touch || cel ? 'Wave' : 'Wave reached:'} {state.wave}
              {cel && !touch && <em> {waveTitle(state.wave)}</em>}
            </span>
            {player && (
              <span>
                {touch || cel ? 'Your kills' : 'Aliens destroyed this run:'} {player.kills}
              </span>
            )}
          </div>
          {summary && (
            <p className="team-summary" data-testid="team-summary">
              {summary}
            </p>
          )}
          {best && (
            <p className={best.newScore ? 'best-score new' : 'best-score'} data-testid="best-score">
              {bestLine(best)}
            </p>
          )}
        </div>

        {defeat && (
          <div className="defeat-reason" data-testid="defeat-reason">
            <p>
              <strong>{defeat.reason}</strong> {defeat.tip}
            </p>
            {defeat.tally && <p>{defeat.tally}</p>}
          </div>
        )}

        {leaderboard.length > 0 && (
          <div
            className="scoreboard"
            data-testid="leaderboard"
            style={
              cel
                ? undefined
                : {
                    marginTop: touch ? 0 : 12,
                    minWidth: touch ? 0 : 360,
                    border: `1px solid ${COLORS.ui.border}`,
                    padding: touch ? 8 : '12px 20px',
                    background: 'rgba(0, 0, 0, 0.45)',
                    borderRadius: 4,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }
            }
          >
            <div
              style={
                cel
                  ? undefined
                  : {
                      color: COLORS.ui.selectedText,
                      fontWeight: 'bold',
                      marginBottom: 4,
                      textAlign: 'center',
                      letterSpacing: '0.08em',
                    }
              }
            >
              MATCH SCOREBOARD
            </div>
            {leaderboard.map(({ player: p, rank, isTopScorer }) => {
              const slotColor = COLORS.player[p.slot as PlayerSlot]
              const isYou = p.id === playerId
              const highlight = matchHighlight(p)
              const rankGlyph = isTopScorer ? (cel ? '★' : '🏆') : `${rank}.`
              return (
                <div
                  key={p.id}
                  className="score-row"
                  data-testid="leaderboard-row"
                  data-slot={p.slot}
                  data-rank={rank}
                  data-is-you={isYou ? 'true' : 'false'}
                  data-kills={p.kills}
                  style={
                    cel
                      ? undefined
                      : {
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          fontFamily: 'var(--font-body)',
                        }
                  }
                >
                  <span
                    className="rank"
                    style={
                      cel
                        ? undefined
                        : {
                            minWidth: 32,
                            textAlign: 'center',
                            color: isTopScorer ? COLORS.ui.score : COLORS.ui.label,
                          }
                    }
                  >
                    {rankGlyph}
                  </span>
                  {cel && !touch && p.slot && <PilotPortrait slot={p.slot} lit={isTopScorer} />}
                  {cel && touch && p.slot && <PlayerShipIcon slot={p.slot} />}
                  <span
                    className="pilot-tag"
                    data-testid="slot-badge"
                    style={cel ? undefined : { color: slotColor, fontWeight: 'bold' }}
                  >
                    {cel ? `P${p.slot}` : `[${p.slot}]`}
                  </span>
                  <span
                    className="score-pilot"
                    style={cel ? undefined : { color: slotColor, flexGrow: 1, minWidth: 0 }}
                  >
                    <span style={{ display: 'flex' }}>
                      <span className="player-label">{p.name}</span>
                      {isYou && <span style={{ whiteSpace: 'pre' }}> (you)</span>}
                    </span>
                    {highlight && (
                      <span className="match-highlight" data-testid="match-highlight">
                        {highlight}
                      </span>
                    )}
                  </span>
                  <span
                    className="kills"
                    style={
                      cel
                        ? undefined
                        : {
                            color: COLORS.ui.selectedText,
                            textAlign: 'right',
                            minWidth: 48,
                          }
                    }
                  >
                    {p.kills}
                  </span>
                </div>
              )
            })}
          </div>
        )}

        {rematch && (
          <div className="rematch-status">
            <output data-testid="rematch-votes" aria-atomic="true">
              Rematch votes {votes}/{leaderboard.length}
            </output>
            <ReservedSeats state={state} playerId={playerId} />
            <p id="rematch-rule">Everyone who stays must vote, then ready up in this lobby.</p>
          </div>
        )}

        <div className="match-actions">
          <button
            type="button"
            onClick={handleReplay}
            data-testid={rematch ? 'rematch-button' : 'replay-button'}
            disabled={rematch && !canVote}
            aria-describedby={rematch ? 'rematch-rule' : undefined}
            className={cel ? 'vaders-menu-item primary' : 'vaders-menu-item'}
          >
            {replayLabel}
          </button>
          <button type="button" onClick={onQuit} data-testid="quit-button" className="vaders-menu-item">
            {leaveLabel}
          </button>
          <button type="button" onClick={handleShare} data-testid="share-button" className="vaders-menu-item">
            Share Score
          </button>
        </div>

        <HintsBar
          screen="game-over"
          hints={[
            ['R / ENTER', replayLabel],
            ['X', 'Share Score'],
            ['Q / ESC', leaveLabel],
            ['?', 'Help'],
          ]}
        />
      </div>
    </MenuBackground>
  )
}
