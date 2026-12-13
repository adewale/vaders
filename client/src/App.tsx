// client/src/App.tsx
// Main application component

import { useRef, useCallback, useEffect, useLayoutEffect, useState } from 'react'
import { useKeyboard, useRenderer } from '@opentui/react'
import { useGameConnection } from './hooks/useGameConnection'
import { LaunchScreen } from './components/LaunchScreen'
import { LobbyScreen, getLobbyMenuItemCount } from './components/LobbyScreen'
import { GameScreen } from './components/GameScreen'
import { GameOverScreen, getGameOverMenuItemCount } from './components/GameOverScreen'
import { Spinner } from './components/Spinner'
import { WaveAnnounce } from './components/WaveAnnounce'
import { TeamControls } from './components/TeamControls'
import { isTeamGame } from './gameReadability'
import { normalizeKey, createHeldKeysTracker } from './input'
import { usesDiscreteMovement } from './terminal'
import { debugLog, clearDebugLog } from './debug'
import { useTerminalSize, STANDARD_WIDTH, STANDARD_HEIGHT } from './hooks/useTerminalSize'
import { useGameAudio, playShootSound, playMenuNavigateSound, playMenuSelectSound } from './hooks/useGameAudio'
import { AudioManager, MusicManager } from './audio'
import { resolveServerUrl } from './serverUrl'
import { createShotGate, shotGateTimingFromConfig, canLocalPlayerShoot } from '../../client-core/src/input/shotGate'
import { readRoomCode } from '../../client-core/src/connection/roomResponse'
import { DEFAULT_CONFIG } from '../../shared/types'

const VERSION = '1.0.0'
// Default to the production server (matching the launcher in bin/vaders.ts) so
// running the client directly doesn't silently target a dead localhost.
const SERVER_URL = resolveServerUrl(process.env.VADERS_SERVER)
const LOG_PATH = process.env.VADERS_LOG_PATH ?? ''

/** Construct WebSocket URL for a room from the HTTP server URL */
function getRoomWsUrl(roomCode: string): string {
  return `${SERVER_URL.replace('http', 'ws')}/room/${roomCode}/ws`
}

type AppScreen = 'launch' | 'connecting' | 'game' | 'quitting'

interface AppState {
  screen: AppScreen
  roomUrl: string | null
  playerName: string
  error: string | null
  autoStartSolo?: boolean
}

export function App({
  roomCode: initialRoomCode,
  playerName: initialPlayerName,
  matchmake: initialMatchmake,
  solo: initialSolo,
}: {
  roomCode?: string
  playerName: string
  matchmake: boolean
  solo: boolean
}) {
  const renderer = useRenderer()

  const [appState, setAppState] = useState<AppState>({
    screen: initialRoomCode || initialMatchmake || initialSolo ? 'connecting' : 'launch',
    roomUrl: null,
    playerName: initialPlayerName,
    error: null,
  })

  const enterRoom = useCallback((code: string, autoStartSolo = false) => {
    setAppState((s) => ({ ...s, screen: 'game', roomUrl: getRoomWsUrl(code), autoStartSolo, error: null }))
  }, [])

  const requestRoom = useCallback(
    async (mode: 'solo' | 'create' | 'matchmake') => {
      setAppState((s) => ({ ...s, screen: 'connecting', error: null }))
      try {
        const match = mode === 'matchmake'
        const response = match
          ? await fetch(`${SERVER_URL}/matchmake`)
          : await fetch(`${SERVER_URL}/room`, { method: 'POST' })
        const code = await readRoomCode(response, match ? 'matchmake' : 'create room')
        enterRoom(code, mode === 'solo')
      } catch (err) {
        const error = err instanceof Error ? err.message : 'Failed to contact the room server'
        setAppState((s) => ({ ...s, screen: 'launch', roomUrl: null, autoStartSolo: false, error }))
      }
    },
    [enterRoom],
  )

  useEffect(() => {
    if (initialRoomCode) enterRoom(initialRoomCode)
    else if (initialMatchmake) void requestRoom('matchmake')
    else if (initialSolo) void requestRoom('solo')
  }, [initialRoomCode, initialMatchmake, initialSolo, enterRoom, requestRoom])

  const handleStartSolo = useCallback(() => requestRoom('solo'), [requestRoom])
  const handleCreateRoom = useCallback(() => requestRoom('create'), [requestRoom])
  const handleJoinRoom = useCallback((code: string) => enterRoom(code), [enterRoom])
  const handleMatchmake = useCallback(() => requestRoom('matchmake'), [requestRoom])
  const handleMainMenu = useCallback(() => {
    setAppState((s) => ({ ...s, screen: 'launch', roomUrl: null, error: null, autoStartSolo: false }))
  }, [])
  const handleQuit = useCallback(() => {
    setAppState((s) => ({ ...s, screen: 'quitting', roomUrl: null }))
  }, [])

  // Unmount the connection first so its clean-close handler runs before exit.
  useEffect(() => {
    if (appState.screen !== 'quitting') return
    MusicManager.getInstance().stop()
    renderer.destroy()
    process.exit(0)
  }, [appState.screen, renderer])

  const { terminalWidth, terminalHeight, isTooSmall } = useTerminalSize()
  if (appState.screen === 'quitting') return null

  // Show warning if terminal is too small
  if (isTooSmall) {
    return (
      <box
        width={terminalWidth}
        height={terminalHeight}
        justifyContent="center"
        alignItems="center"
        flexDirection="column"
      >
        <text fg="red">
          <b>Terminal Too Small</b>
        </text>
        <box height={1} />
        <text fg="white">
          Required: {STANDARD_WIDTH}×{STANDARD_HEIGHT}
        </text>
        <text fg="gray">
          Current: {terminalWidth}×{terminalHeight}
        </text>
        <box height={1} />
        <text fg="gray">Please resize your terminal.</text>
      </box>
    )
  }

  // Render based on screen state
  if (appState.screen === 'launch') {
    return (
      <LaunchScreen
        onStartSolo={handleStartSolo}
        onCreateRoom={handleCreateRoom}
        onJoinRoom={handleJoinRoom}
        onMatchmake={handleMatchmake}
        error={appState.error}
        version={VERSION}
        serverUrl={SERVER_URL}
        logPath={LOG_PATH}
      />
    )
  }

  if (appState.screen === 'connecting' || !appState.roomUrl) {
    return (
      <box width={terminalWidth} height={terminalHeight} justifyContent="center" alignItems="center">
        <text fg="cyan">Connecting to server... </text>
        <Spinner fg="cyan" />
      </box>
    )
  }

  return (
    <GameContainer
      roomUrl={appState.roomUrl}
      playerName={appState.playerName}
      autoStartSolo={appState.autoStartSolo ?? false}
      onPlayAgain={handleStartSolo}
      onMainMenu={handleMainMenu}
      onQuit={handleQuit}
    />
  )
}

// Separate component with unified keyboard handling for all game screens
function GameContainer({
  roomUrl,
  playerName,
  autoStartSolo,
  onPlayAgain,
  onMainMenu,
  onQuit,
}: {
  roomUrl: string
  playerName: string
  autoStartSolo: boolean
  onPlayAgain: () => void
  onMainMenu: () => void
  onQuit: () => void
}) {
  const {
    getRenderState,
    playerId,
    send,
    connected,
    reconnecting,
    error,
    updateInput,
    move,
    shoot,
    lastEvent,
    prevState,
  } = useGameConnection(roomUrl, playerName)

  // Check if we should use discrete movement (for terminals without key release events)
  const discreteMovement = usesDiscreteMovement()

  // Clear debug log on mount
  useEffect(() => {
    clearDebugLog()
    debugLog('init', 'GameContainer mounted')
  }, [])

  // Track held keys for continuous movement input using tested helper
  const keyTracker = useRef(createHeldKeysTracker())
  const autoStartSent = useRef(false)
  const initialSoloLobby = useRef(autoStartSolo)

  // Menu selection state for lobby and game over screens
  const [menuIndex, setMenuIndex] = useState(0)
  const [confirmForfeit, setConfirmForfeit] = useState(false)
  const confirmingRef = useRef(false)
  const showConfirmation = useCallback((open: boolean) => {
    confirmingRef.current = open
    setConfirmForfeit(open)
  }, [])

  // Audio mute states (separate for SFX and music)
  const [isMuted, setIsMuted] = useState(() => AudioManager.getInstance().isMuted())
  const [isMusicMuted, setIsMusicMuted] = useState(() => MusicManager.getInstance().isMuted())

  // GameScreen interpolates peers and bullets itself. Use the latest
  // snapshot with local prediction to avoid smoothing their motion twice.
  const state = getRenderState(1)
  const gameStatus = state?.status
  const active =
    gameStatus === 'playing' || gameStatus === 'wipe_exit' || gameStatus === 'wipe_hold' || gameStatus === 'wipe_reveal'
  const activeTeam = connected && active && !!state && isTeamGame(state)
  useLayoutEffect(() => {
    if (!activeTeam && confirmingRef.current) showConfirmation(false)
    // Returning to this room after a co-op result always requires a fresh Ready.
    if (gameStatus && gameStatus !== 'waiting') initialSoloLobby.current = false
  }, [activeTeam, gameStatus, showConfirmation])
  const playerCount = state ? Object.keys(state.players).length : 0
  const isReady = state && playerId ? state.readyPlayerIds.includes(playerId) : false
  const localPlayerAlive = state && playerId ? (state.players[playerId]?.alive ?? true) : true

  // Use refs for values that need to be current inside keyboard callback
  // This prevents stale closure issues where the callback captures old values
  const gameStatusRef = useRef(gameStatus)
  const menuIndexRef = useRef(menuIndex)
  const playerCountRef = useRef(playerCount)
  const isReadyRef = useRef(isReady)
  const localPlayerAliveRef = useRef(localPlayerAlive)

  // Keep refs in sync with state - use useLayoutEffect for synchronous updates
  // This ensures refs are updated before the next keyboard event can fire
  useLayoutEffect(() => {
    gameStatusRef.current = gameStatus
  }, [gameStatus])
  useLayoutEffect(() => {
    menuIndexRef.current = menuIndex
  }, [menuIndex])
  useLayoutEffect(() => {
    playerCountRef.current = playerCount
  }, [playerCount])
  useLayoutEffect(() => {
    isReadyRef.current = isReady
  }, [isReady])
  useLayoutEffect(() => {
    localPlayerAliveRef.current = localPlayerAlive
  }, [localPlayerAlive])

  // Honest shoot sound: the sound follows the server's shot rule (fire now,
  // fire when a buffered shot comes off cooldown, or drop). Presentation only;
  // every press is still sent. See client-core/src/input/shotGate.ts.
  const stateRef = useRef(state)
  const playerIdRef = useRef(playerId)
  stateRef.current = state
  playerIdRef.current = playerId
  const shotGateRef = useRef<ReturnType<typeof createShotGate> | null>(null)
  if (!shotGateRef.current) {
    shotGateRef.current = createShotGate(() => shotGateTimingFromConfig(stateRef.current?.config ?? DEFAULT_CONFIG))
  }
  const queuedShotSoundRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    return () => {
      if (queuedShotSoundRef.current) clearTimeout(queuedShotSoundRef.current)
    }
  }, [])
  const playShotIfFired = useCallback(() => {
    const gate = shotGateRef.current!
    if (!canLocalPlayerShoot(stateRef.current, playerIdRef.current)) {
      gate.reset()
      return
    }
    const decision = gate.onPress(performance.now())
    if (decision.kind === 'fire') {
      playShootSound()
    } else if (decision.kind === 'queued') {
      if (queuedShotSoundRef.current) clearTimeout(queuedShotSoundRef.current)
      queuedShotSoundRef.current = setTimeout(() => {
        queuedShotSoundRef.current = null
        if (canLocalPlayerShoot(stateRef.current, playerIdRef.current)) playShootSound()
      }, decision.delayMs)
    }
  }, [])

  // Track previous status to detect transitions
  const prevStatusRef = useRef(gameStatus)

  // Audio hook - triggers sounds on state changes
  useGameAudio(state, playerId)

  // Reset menu index when screen changes, only reset keys when LEAVING gameplay
  useEffect(() => {
    setMenuIndex(0)
    const prevStatus = prevStatusRef.current
    prevStatusRef.current = gameStatus

    debugLog('status', 'Game status changed', {
      from: prevStatus,
      to: gameStatus,
      heldBefore: { ...keyTracker.current.held },
    })

    // Only reset held keys when leaving gameplay (to menu screens)
    // Don't reset when entering gameplay (would clear legitimate key presses)
    const wasInGameplay = prevStatus === 'playing' || prevStatus === 'countdown'
    const nowInGameplay = gameStatus === 'playing' || gameStatus === 'countdown'
    if (wasInGameplay && !nowInGameplay) {
      debugLog('status', 'Resetting key tracker (leaving gameplay)')
      keyTracker.current.cleanup() // Clear any pending timeouts
      keyTracker.current = createHeldKeysTracker()
    }
  }, [gameStatus])

  // Auto-start solo mode when connected and in waiting state
  useEffect(() => {
    if (initialSoloLobby.current && connected && state?.status === 'waiting' && !autoStartSent.current) {
      autoStartSent.current = true
      send({ type: 'start_solo' })
    }
  }, [connected, state?.status, send])

  // Note: Movement is now discrete (one step per key press/repeat)
  // No continuous interval needed - each keyboard event triggers movement

  // Get menu item count for current screen (uses ref for current value)
  const getMenuItemCount = useCallback((): number => {
    const status = gameStatusRef.current
    if (!status) return 0
    switch (status) {
      case 'waiting':
        return getLobbyMenuItemCount(playerCountRef.current)
      case 'game_over':
        return getGameOverMenuItemCount(true, true) // Play Again + Main Menu + Quit
      default:
        return 0
    }
  }, [])

  // Handle menu selection for lobby (uses refs for current values)
  const handleLobbySelect = useCallback(
    (index: number) => {
      if (playerCountRef.current === 1) {
        if (index === 0) {
          // Ready/Unready
          if (isReadyRef.current) send({ type: 'unready' })
          else send({ type: 'ready' })
        } else if (index === 1) {
          // Start Solo
          send({ type: 'start_solo' })
        }
      } else {
        // Only ready/unready option
        if (isReadyRef.current) send({ type: 'unready' })
        else send({ type: 'ready' })
      }
    },
    [send],
  )

  // Both the R shortcut and the menu use the latest server vote. Only the
  // server moves co-op players off the results screen and back to waiting.
  const playAgain = useCallback(() => {
    const result = stateRef.current
    const id = playerIdRef.current
    if (!result || result.status !== 'game_over' || !id) return
    // Older Workers support co-op but have neither team stats nor votes.
    if (result.teamStats) {
      send({ type: 'rematch', want: !result.readyPlayerIds.includes(id) })
    } else {
      onPlayAgain()
    }
  }, [send, onPlayAgain])

  // Handle menu selection for game over
  const handleGameOverSelect = useCallback(
    (index: number) => {
      switch (index) {
        case 0: // Play Again
          playAgain()
          break
        case 1: // Main Menu
          onMainMenu()
          break
        case 2: // Quit
          onQuit()
          break
      }
    },
    [playAgain, onMainMenu, onQuit],
  )

  // Single unified keyboard handler - uses refs to avoid stale closures
  // Wrapped in try-catch to prevent uncaught errors from killing the handler
  useKeyboard(
    (event) => {
      try {
        const isPress = event.eventType === 'press'
        const isRelease = event.eventType === 'release'
        const isRepeated = event.repeated

        const key = normalizeKey(event)
        if (!key) return

        // Read current values from refs (not stale closure values)
        const currentStatus = gameStatusRef.current
        const currentMenuIndex = menuIndexRef.current
        const currentPlayerCount = playerCountRef.current

        // Debug log every keyboard event
        debugLog('key', 'Keyboard event', {
          keyType: key.type,
          keyValue: key.type === 'key' ? key.key : key.char,
          eventType: event.eventType,
          repeated: isRepeated,
          status: currentStatus,
          held: { ...keyTracker.current.held },
        })

        // Handle Q to quit from any screen (non-repeated only)
        if (key.type === 'key' && key.key === 'q' && isPress && !isRepeated) {
          onQuit()
          return
        }

        // The team keeps playing. Never let movement, firing, X repeats or
        // the normal Enter action accidentally confirm a team-wide forfeit.
        if (confirmingRef.current) {
          if (!isPress || isRepeated) return
          const choice = key.type === 'char' ? key.char.toLowerCase() : key.key
          if (choice === 'y' && activeTeam) {
            showConfirmation(false)
            send({ type: 'forfeit', confirmTeam: true })
          } else if (choice === 'l') {
            showConfirmation(false)
            onMainMenu()
          } else if (choice === 'escape' || choice === 'enter' || choice === 'n') {
            showConfirmation(false)
          }
          return
        }

        if (
          currentStatus === 'waiting' &&
          isPress &&
          !isRepeated &&
          key.type === 'char' &&
          key.char.toLowerCase() === 'l'
        ) {
          onMainMenu()
          return
        }

        // Handle M to toggle sound effects mute (skip in game_over - M is Main Menu hotkey)
        if (key.type === 'key' && key.key === 'm' && isPress && !isRepeated) {
          if (currentStatus !== 'game_over') {
            const muted = AudioManager.getInstance().toggleMute()
            setIsMuted(muted)
            return
          }
        }

        // Handle N to toggle music mute from any screen
        if (key.type === 'key' && key.key === 'n' && isPress && !isRepeated) {
          const musicMuted = MusicManager.getInstance().toggleMute()
          setIsMusicMuted(musicMuted)
          // If unmuting and game is playing, restart music
          if (!musicMuted && (currentStatus === 'playing' || currentStatus === 'countdown')) {
            MusicManager.getInstance().start()
          }
          return
        }

        if (key.type === 'key' && key.key === 'x' && isPress && !isRepeated && connected && active) {
          if (activeTeam) {
            const { left, right } = keyTracker.current.held
            keyTracker.current.cleanup()
            keyTracker.current = createHeldKeysTracker()
            if (left || right) updateInput(keyTracker.current.held)
            showConfirmation(true)
          } else {
            send({ type: 'forfeit' })
          }
          return
        }

        // IMPORTANT: Always process key releases for movement keys, regardless of game status
        // This prevents "stuck" keys when transitioning between screens mid-keypress
        if (isRelease) {
          const changed = keyTracker.current.onRelease(key)
          debugLog('release', 'Key release processed', {
            keyType: key.type,
            keyValue: key.type === 'key' ? key.key : key.char,
            changed,
            held: { ...keyTracker.current.held },
          })
          if (changed) {
            // Only send update if still in gameplay (avoid sending during menus)
            if (currentStatus === 'playing' || currentStatus === 'countdown') {
              updateInput(keyTracker.current.held)
            }
          }
          // Always return early for release events to prevent further processing
          if (key.type === 'key' && (key.key === 'left' || key.key === 'right')) {
            return
          }
        }

        // During gameplay: handle movement and shooting
        if (currentStatus === 'playing' || currentStatus === 'countdown') {
          // Skip input for dead players
          if (!localPlayerAliveRef.current) return

          // Movement keys
          if (key.type === 'key' && (key.key === 'left' || key.key === 'right')) {
            if (isPress) {
              if (discreteMovement) {
                // Discrete mode: each press/repeat moves one step (no skating on release)
                move(key.key)
                debugLog('press', 'Discrete move', { key: key.key })
              } else {
                // Held state mode: track held state for continuous movement
                keyTracker.current.onPress(key)
                debugLog('press', 'Movement key pressed', {
                  key: key.key,
                  held: { ...keyTracker.current.held },
                })
                updateInput(keyTracker.current.held)
              }
            }
            // Note: releases are handled above before the status check
            return
          }

          // Shoot on press only (non-repeated)
          if (key.type === 'key' && key.key === 'space' && isPress && !isRepeated) {
            shoot()
            playShotIfFired()
            return
          }
        }

        // Menu navigation (waiting, game_over screens) - skip repeated keys
        if (currentStatus === 'waiting' || currentStatus === 'game_over') {
          if (!isPress || isRepeated) return

          const itemCount = getMenuItemCount()
          if (itemCount === 0) return

          if (key.type === 'key') {
            switch (key.key) {
              case 'up':
                setMenuIndex((i) => (i - 1 + itemCount) % itemCount)
                playMenuNavigateSound()
                break
              case 'down':
                setMenuIndex((i) => (i + 1) % itemCount)
                playMenuNavigateSound()
                break
              case 'enter':
              case 'space':
                playMenuSelectSound()
                if (currentStatus === 'waiting') {
                  handleLobbySelect(currentMenuIndex)
                } else if (currentStatus === 'game_over') {
                  handleGameOverSelect(currentMenuIndex)
                }
                break
              // Hotkeys for game over
              case 'r':
                if (currentStatus === 'game_over') {
                  playAgain()
                }
                break
              case 'm':
                if (currentStatus === 'game_over') {
                  onMainMenu()
                }
                break
            }
          }

          // Hotkey: S for solo start
          if (key.type === 'key' && key.key === 's' && currentStatus === 'waiting' && currentPlayerCount === 1) {
            send({ type: 'start_solo' })
          }
        }
      } catch (err) {
        // Log but don't re-throw - prevents errors from killing the keyboard handler
        debugLog('error', 'Keyboard handler error', { error: String(err), stack: (err as Error)?.stack })
        // eslint-disable-next-line no-console
        console.error('Keyboard handler error:', err)
      }
    },
    { release: true },
  )

  const { terminalWidth, terminalHeight } = useTerminalSize()

  // Render appropriate screen
  if (!connected || !state || !playerId) {
    // Show reconnecting state if we had a connection before
    if (reconnecting) {
      return (
        <box
          width={terminalWidth}
          height={terminalHeight}
          justifyContent="center"
          alignItems="center"
          flexDirection="column"
        >
          <text fg="yellow">Reconnecting... </text>
          <Spinner fg="yellow" />
        </box>
      )
    }
    // Show error if reconnection failed
    if (error) {
      return (
        <box
          width={terminalWidth}
          height={terminalHeight}
          justifyContent="center"
          alignItems="center"
          flexDirection="column"
        >
          <text fg="red">{error}</text>
          <box height={1} />
          <text fg="gray">Press Q to quit</text>
        </box>
      )
    }
    return (
      <box width={terminalWidth} height={terminalHeight} justifyContent="center" alignItems="center">
        <text fg="cyan">Connecting to server... </text>
        <Spinner fg="cyan" />
      </box>
    )
  }

  switch (state.status) {
    case 'waiting':
      // Skip lobby when autoStartSolo - show "Starting..." to avoid flash
      if (initialSoloLobby.current) {
        return (
          <box width={terminalWidth} height={terminalHeight} justifyContent="center" alignItems="center">
            <text fg="cyan">Starting game... </text>
            <Spinner fg="cyan" />
          </box>
        )
      }
      return (
        <LobbyScreen
          state={state}
          currentPlayerId={playerId}
          selectedIndex={menuIndex}
          onReady={() => send({ type: 'ready' })}
          onUnready={() => send({ type: 'unready' })}
          onStartSolo={() => send({ type: 'start_solo' })}
        />
      )
    case 'countdown':
      // Co-op countdown: "GET READY! 3...2...1"
      return (
        <box
          width={terminalWidth}
          height={terminalHeight}
          justifyContent="center"
          alignItems="center"
          flexDirection="column"
        >
          <text fg="cyan">
            <b>GET READY!</b>
          </text>
          <box height={1} />
          <text fg="yellow">
            <b>{state.countdownRemaining ?? ''}</b>
          </text>
        </box>
      )
    case 'wipe_hold':
      // Wave transition: dramatic announcement with gradient digits + braille border
      return (
        <box width={terminalWidth} height={terminalHeight}>
          <WaveAnnounce
            waveNumber={state.wipeWaveNumber ?? state.wave}
            terminalWidth={terminalWidth}
            terminalHeight={terminalHeight}
          />
          <TeamControls state={state} playerId={playerId} confirmForfeit={confirmForfeit} />
        </box>
      )
    case 'wipe_exit':
    case 'wipe_reveal':
    case 'playing':
      return (
        <GameScreen
          state={state}
          currentPlayerId={playerId}
          isMuted={isMuted}
          isMusicMuted={isMusicMuted}
          confirmForfeit={confirmForfeit}
          lastEvent={lastEvent}
          prevState={prevState}
        />
      )
    case 'game_over':
      return (
        <GameOverScreen
          state={state}
          currentPlayerId={playerId}
          selectedIndex={menuIndex}
          onPlayAgain={playAgain}
          onMainMenu={onMainMenu}
        />
      )
    default:
      return null
  }
}
