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
import { HelpScreen } from './components/HelpScreen'
import { PausePanel } from './components/PausePanel'
import { TeamControls, useNews } from './components/TeamControls'
import { isTeamGame } from '../../shared/team'
import type { GameState } from '../../shared/types'
import { normalizeKey, createHeldKeysTracker } from './input'
import { COLORS } from './sprites'
import { usesDiscreteMovement } from './terminal'
import { debugLog, clearDebugLog } from './debug'
import { useTerminalSize, STANDARD_WIDTH, STANDARD_HEIGHT } from './hooks/useTerminalSize'
import { useGameAudio, playShootSound, playMenuNavigateSound, playMenuSelectSound } from './hooks/useGameAudio'
import { AudioManager, MusicManager } from './audio'
import { resolveServerUrl } from './serverUrl'
import { useGun } from '../../client-core/src/input/useGun'
import { useBest } from '../../client-core/src/best'
import { bestStore } from './config/userConfig'
import { readRoomCode } from '../../client-core/src/connection/roomResponse'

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
  const [help, setHelp] = useState(false)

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
      <>
        <LaunchScreen
          help={help}
          onHelp={setHelp}
          onStartSolo={handleStartSolo}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          onMatchmake={handleMatchmake}
          error={appState.error}
          version={VERSION}
          serverUrl={SERVER_URL}
          logPath={LOG_PATH}
        />
        {help && <HelpScreen />}
      </>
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
      help={help}
      onHelp={setHelp}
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
  help,
  onHelp,
  roomUrl,
  playerName,
  autoStartSolo,
  onPlayAgain,
  onMainMenu,
  onQuit,
}: {
  help: boolean
  onHelp: (open: boolean) => void
  roomUrl: string
  playerName: string
  autoStartSolo: boolean
  onPlayAgain: () => void
  onMainMenu: () => void
  onQuit: () => void
}) {
  const renderer = useRenderer()
  const {
    getRenderState,
    serverState,
    playerId,
    send,
    connected,
    reconnecting,
    error,
    updateInput,
    move,
    shoot,
    showShot,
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

  // Use refs for values that need to be current inside keyboard callback
  // This prevents stale closure issues where the callback captures old values
  const gameStatusRef = useRef(gameStatus)
  const menuIndexRef = useRef(menuIndex)
  const playerCountRef = useRef(playerCount)
  const isReadyRef = useRef(isReady)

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
  const stateRef = useRef(state)
  const playerIdRef = useRef(playerId)
  stateRef.current = state
  playerIdRef.current = playerId

  // The sound and the flash don't wait for the server.
  const [, redraw] = useState({})
  const onShot = useCallback(() => {
    playShootSound()
    showShot()
    redraw({})
  }, [showShot])
  const gun = useGun(serverState, playerId, shoot, onShot)

  // Only a match that began alone can stop. Turning to another window or
  // opening help stops it, and it waits until the player says to go on.
  const [blurred, setBlurred] = useState(false)
  useEffect(() => {
    const [blur, focus] = [() => setBlurred(true), () => setBlurred(false)]
    renderer.on('blur', blur).on('focus', focus)
    return () => void renderer.off('blur', blur).off('focus', focus)
  }, [renderer])
  const paused = !!state?.paused
  const solo = connected && active && !!state && !isTeamGame(state)
  const away = help || blurred
  useEffect(() => {
    if (solo && away && !paused) send({ type: 'pause', on: true })
  }, [solo, away, paused, send])
  useEffect(() => {
    MusicManager.getInstance().setPaused(paused)
    return () => MusicManager.getInstance().setPaused(false)
  }, [paused])

  // A key held when the player looks away, or when a question or the results
  // open, must not keep steering or firing. The terminal never says it lifted.
  const letGo = away || confirmForfeit || gameStatus === 'game_over'
  useLayoutEffect(() => {
    if (!letGo) return
    gun.release()
    if (keyTracker.current.reset()) updateInput(keyTracker.current.held)
  }, [letGo, gun, updateInput])

  const best = useBest(serverState, bestStore)
  const news = useNews(state, prevState, playerId, error)

  // Track previous status to detect transitions
  const prevStatusRef = useRef(gameStatus)

  // Audio hook - triggers sounds on state changes
  useGameAudio(serverState, playerId)

  // Reset menu index when screen changes
  useEffect(() => {
    setMenuIndex(0)
    const prevStatus = prevStatusRef.current
    prevStatusRef.current = gameStatus

    debugLog('status', 'Game status changed', {
      from: prevStatus,
      to: gameStatus,
      heldBefore: { ...keyTracker.current.held },
    })
  }, [gameStatus])

  // Auto-start solo mode when connected and in waiting state
  useEffect(() => {
    if (initialSoloLobby.current && connected && state?.status === 'waiting' && !autoStartSent.current) {
      autoStartSent.current = true
      send({ type: 'start_solo' })
    }
  }, [connected, state?.status, send])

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

        if (key.type === 'char' && key.char === '?' && isPress && !isRepeated) {
          onHelp(!help)
          return
        }
        if (help) {
          if (key.type === 'key' && key.key === 'escape' && isPress) onHelp(false)
          return
        }

        // Handle Q to quit from any screen (non-repeated only)
        if (key.type === 'key' && key.key === 'q' && isPress && !isRepeated) {
          onQuit()
          return
        }

        // Nothing to play yet, or no way back in. Offer a way out.
        if (!stateRef.current) {
          if (isPress && key.type === 'key' && (key.key === 'enter' || key.key === 'escape')) onMainMenu()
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
            showConfirmation(true)
          } else {
            send({ type: 'forfeit' })
          }
          return
        }

        if (key.type === 'key' && key.key === 'p' && isPress && !isRepeated) {
          if (solo) send({ type: 'pause', on: !paused })
          return
        }
        if (paused && key.type === 'key' && key.key === 'enter' && isPress && !isRepeated) {
          send({ type: 'pause', on: false })
          return
        }

        // Follow the keys through a lost ship, a title card and a pause, so one
        // that is still down works the moment the ship can move again.
        const inMenu = currentStatus === 'waiting' || currentStatus === 'game_over'
        if (key.type === 'key' && (key.key === 'left' || key.key === 'right')) {
          if (discreteMovement) {
            // One step for each press or repeat, so the ship never skates.
            if (isPress && currentStatus === 'playing' && !paused) move(key.key)
          } else if (isRelease ? keyTracker.current.onRelease(key) : !inMenu && keyTracker.current.onPress(key)) {
            updateInput(keyTracker.current.held)
          }
          return
        }
        if (key.type === 'key' && key.key === 'space' && !inMenu) {
          // Without releases, holding Space arrives as a press for each repeat.
          if (discreteMovement) {
            if (isPress) gun.tap()
          } else if (isRelease) gun.release()
          else gun.press()
          return
        }
        if (isRelease) {
          if (key.type === 'key' && key.key === 'space') gun.release()
          return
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
          <text fg={COLORS.ui.error}>{error}</text>
          <box height={1} />
          <text fg={COLORS.ui.label}>
            <span fg={COLORS.ui.hotkey}>[Enter]</span> Main menu{'   '}
            <span fg={COLORS.ui.hotkey}>[Q]</span> Quit
          </text>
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

  return (
    <>
      {screen(state, playerId)}
      {paused && active && !away && <PausePanel />}
      {help && <HelpScreen />}
    </>
  )

  function screen(state: GameState, playerId: string) {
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
          <>
            <LobbyScreen
              state={state}
              currentPlayerId={playerId}
              selectedIndex={menuIndex}
              onReady={() => send({ type: 'ready' })}
              onUnready={() => send({ type: 'unready' })}
              onStartSolo={() => send({ type: 'start_solo' })}
            />
            <TeamControls state={state} playerId={playerId} news={news} confirmForfeit={false} />
          </>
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
            <TeamControls state={state} playerId={playerId} news={news} confirmForfeit={confirmForfeit} />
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
            news={news}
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
            best={best}
            news={news}
            onPlayAgain={playAgain}
            onMainMenu={onMainMenu}
          />
        )
      default:
        return null
    }
  }
}
