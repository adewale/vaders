import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useDevice } from './DeviceGate'
import type { GameState, Player, PlayerSlot } from '../../../shared/types'
import { matchHighlight } from '../../../shared/chapter'
import { teamSummary } from '../../../shared/team'
import { COLORS } from '../../../client-core/src/sprites/colors'
import { MenuBackground } from './MenuBackground'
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
  onReplay: () => void
  onRematch?: (want: boolean) => void
  onQuit: () => void
}

export function GameOverScreen({ state, playerId, onReplay, onRematch, onQuit }: GameOverScreenProps) {
  const { touch } = useDevice()
  const isVictory = state.result === 'victory'
  const player = playerId ? state.players[playerId] : null
  const leaderboard = useMemo(() => rankPlayers(state.players), [state.players])

  // Team stats arrived with voting and survive a switch to solo when a
  // teammate leaves. Older Workers send mode=coop but cannot accept votes.
  const rematch = !!state.teamStats
  const summary = teamSummary(state)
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
    <MenuBackground>
      <div
        className="vaders-screen results-screen"
        style={
          touch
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
          style={{
            color: isVictory ? COLORS.ui.success : COLORS.ui.error,
            fontFamily: 'var(--font-display)',
            fontSize: touch ? undefined : 'min(8vw, 56px)',
            letterSpacing: '0.18em',
            fontWeight: 'bold',
            textShadow: isVictory
              ? '0 0 28px rgba(0, 255, 0, 0.7), 0 0 56px rgba(0, 255, 0, 0.35)'
              : '0 0 28px rgba(255, 0, 0, 0.7), 0 0 56px rgba(255, 0, 0, 0.35)',
            margin: 0,
          }}
        >
          {isVictory ? 'VICTORY' : 'GAME OVER'}
        </h1>

        <div
          id="match-score"
          className="match-score"
          style={{
            marginTop: touch ? 0 : 12,
            color: COLORS.ui.selectedText,
            textAlign: 'center',
            border: `1px solid ${COLORS.ui.border}`,
            padding: touch ? 8 : '10px 24px',
            background: 'rgba(0, 0, 0, 0.45)',
            borderRadius: 4,
          }}
        >
          <p style={{ color: COLORS.ui.score, fontSize: 24, margin: 0 }}>Score: {state.score}</p>
          <div className="match-stats" style={{ color: COLORS.ui.label }}>
            <span>
              {touch ? 'Wave' : 'Wave reached:'} {state.wave}
            </span>
            {player && (
              <span>
                {touch ? 'Your kills' : 'Aliens destroyed this run:'} {player.kills}
              </span>
            )}
          </div>
          {summary && (
            <p className="team-summary" data-testid="team-summary">
              {summary}
            </p>
          )}
        </div>

        {leaderboard.length > 0 && (
          <div
            data-testid="leaderboard"
            style={{
              marginTop: touch ? 0 : 12,
              minWidth: touch ? 0 : 360,
              border: `1px solid ${COLORS.ui.border}`,
              padding: touch ? 8 : '12px 20px',
              background: 'rgba(0, 0, 0, 0.45)',
              borderRadius: 4,
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
            }}
          >
            <div
              style={{
                color: COLORS.ui.selectedText,
                fontWeight: 'bold',
                marginBottom: 4,
                textAlign: 'center',
                letterSpacing: '0.08em',
              }}
            >
              MATCH SCOREBOARD
            </div>
            {leaderboard.map(({ player: p, rank, isTopScorer }) => {
              const slotColor = COLORS.player[p.slot as PlayerSlot]
              const isYou = p.id === playerId
              const highlight = matchHighlight(p)
              const rankGlyph = isTopScorer ? '🏆' : `${rank}.`
              return (
                <div
                  key={p.id}
                  data-testid="leaderboard-row"
                  data-slot={p.slot}
                  data-rank={rank}
                  data-is-you={isYou ? 'true' : 'false'}
                  data-kills={p.kills}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    fontFamily: 'var(--font-body)',
                  }}
                >
                  <span
                    style={{
                      minWidth: 32,
                      textAlign: 'center',
                      color: isTopScorer ? COLORS.ui.score : COLORS.ui.label,
                    }}
                  >
                    {rankGlyph}
                  </span>
                  <span data-testid="slot-badge" style={{ color: slotColor, fontWeight: 'bold' }}>
                    [{p.slot}]
                  </span>
                  <span style={{ color: slotColor, flexGrow: 1, minWidth: 0 }}>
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
                    style={{
                      color: COLORS.ui.selectedText,
                      textAlign: 'right',
                      minWidth: 48,
                    }}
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
            className="vaders-menu-item"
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
