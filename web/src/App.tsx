import { type ReactNode, useState, useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { ArtStyleProvider, ArtStyleButton, useArtStyle } from './components/ArtStyle'
import { CelHeading } from './components/CelHeading'
import { LaunchScreen, PLAYER_NAME_STORAGE_KEY } from './components/LaunchScreen'
import { LobbyScreen } from './components/LobbyScreen'
import { TouchGame } from './components/TouchGame'
import { DeviceGate, PlayPrompt, useDevice } from './components/DeviceGate'
import { GameScreen } from './components/GameScreen'
import { ForfeitDialog } from './components/ForfeitDialog'
import { GameOverScreen } from './components/GameOverScreen'
import { LoadingSpinner } from './components/LoadingSpinner'
import { PauseOverlay } from './components/PauseOverlay'
import { ControlsCheatsheet } from './components/ControlsCheatsheet'
import { ErrorBoundary } from './components/ErrorBoundary'
import { ErrorToast } from './components/ErrorToast'
import { PlayerDepartureNotice } from './components/PlayerDepartureNotice'
import { useGameConnection } from '../../client-core/src/connection/useGameConnection'
import { detectAudioTriggers } from '../../client-core/src/audio/triggers'
import { didFormationStep } from '../../client-core/src/animation/formation'
import { createHeldKeysTracker } from '../../client-core/src/input/heldKeys'
import { createShotGate, shotGateTimingFromConfig, canLocalPlayerShoot } from '../../client-core/src/input/shotGate'
import { fleetRush } from '../../shared/chapter'
import { DEFAULT_CONFIG } from '../../shared/types'
import { WebInputAdapter } from './adapters/WebInputAdapter'
import { WebAudioAdapter } from './adapters/WebAudioAdapter'
import { useRoute } from './hooks/useRoute'
import { navigateTo } from './router'
import { createRoom, createSoloRoom, matchmake, buildWsUrl } from './api/roomApi'
import type { VadersKey } from '../../client-core/src/adapters'
import type { VadersKey as HeldVadersKey } from '../../client-core/src/input/types'

type AppScreen = 'launch' | 'game'

/**
 * Top-level export. Wraps `AppInner` in a catastrophic error boundary so a
 * crash in any screen/container that escapes the per-screen boundaries still
 * shows a reload UI instead of a blank page.
 */
export function App() {
  return (
    <ErrorBoundary name="App">
      <ArtStyleProvider>
        <DeviceGate>
          <AppInner />
        </DeviceGate>
      </ArtStyleProvider>
    </ErrorBoundary>
  )
}

function AppInner() {
  const route = useRoute()
  const artStyle = useArtStyle()
  const { touch, blocked } = useDevice()
  const [soloRequested, setSoloRequested] = useState(false)
  const [screen, setScreen] = useState<AppScreen>('launch')
  const [serverUrl, setServerUrl] = useState<string>('')
  const [playerName, setPlayerName] = useState<string>(() => {
    try {
      return localStorage.getItem(PLAYER_NAME_STORAGE_KEY) || 'Player'
    } catch {
      return 'Player'
    }
  })
  const [launchError, setLaunchError] = useState<string | null>(null)
  const [soloMode, setSoloMode] = useState(false)
  // Discard responses from an earlier navigation if Back or another action
  // wins the race. A history entry for a room only reconnects to its code.
  const requestId = useRef(0)
  const openRoom = useCallback(async (mode: 'solo' | 'create' | 'matchmake', replace = false) => {
    const id = ++requestId.current
    setLaunchError(null)
    try {
      const { roomCode, wsUrl } = await (mode === 'solo'
        ? createSoloRoom()
        : mode === 'create'
          ? createRoom()
          : matchmake())
      if (requestId.current !== id) return
      if (mode === 'solo') {
        setServerUrl(wsUrl)
        setSoloMode(true)
        setScreen('game')
      } else {
        navigateTo(`/room/${roomCode}`, { replace })
      }
    } catch (err) {
      if (requestId.current === id) setLaunchError(err instanceof Error ? err.message : 'Unable to open room')
    }
  }, [])

  useLayoutEffect(() => {
    requestId.current++
    setSoloMode(false)
    setSoloRequested(route.type === 'solo')
    setLaunchError(null)
    if (route.type === 'room') {
      setServerUrl(buildWsUrl(route.code))
      setScreen('game')
    } else {
      setServerUrl('')
      setScreen('launch')
      if (route.type === 'matchmake') void openRoom('matchmake', true)
    }
  }, [route, openRoom])

  // A solo link, launch or replay mustn't start a clock behind the prompt.
  useLayoutEffect(() => {
    if (soloRequested && !blocked) {
      setSoloRequested(false)
      void openRoom('solo')
    }
  }, [soloRequested, blocked, openRoom])

  // ── Audio: initialize lazily; resume() on user gesture ────────────────
  // Browsers block AudioContext playback until a user gesture; calling
  // getAudio().resume() from click/key handlers wakes it up.

  const audioRef = useRef<WebAudioAdapter | null>(null)
  const samplesLoadKickedRef = useRef(false)
  const getAudio = useCallback((): WebAudioAdapter => {
    if (!audioRef.current) {
      try {
        audioRef.current = new WebAudioAdapter(new AudioContext())
      } catch {
        audioRef.current = new WebAudioAdapter()
      }
    }
    return audioRef.current
  }, [])

  // Lazily kick off sample loading on the first user gesture. This both
  // satisfies the browser's "audio requires gesture" rule and delays the
  // network cost until the user actually opts into audio.
  const kickSamples = useCallback(() => {
    if (samplesLoadKickedRef.current) return
    samplesLoadKickedRef.current = true
    getAudio()
      .loadSamples({ includeMusic: artStyle === 'classic' })
      .catch(() => {})
  }, [getAudio, artStyle])

  const [muted, setMuted] = useState(false)
  const [musicMuted, setMusicMuted] = useState(false)
  const toggleAudio = useCallback(
    (channel: 'sfx' | 'music') => {
      const audio = getAudio()
      audio.resume()
      if (channel === 'sfx') {
        audio.setMuted(!audio.isMuted())
        setMuted(audio.isMuted())
      } else {
        audio.setMusicMuted(!audio.isMusicMuted())
        setMusicMuted(audio.isMusicMuted())
      }
    },
    [getAudio],
  )

  // Opening a room link bypasses the launch menu. A touch release is a
  // trusted activation on mobile browsers, including Safari.
  useEffect(() => {
    if (!touch) return
    const unlock = () => {
      getAudio().resume()
      kickSamples()
    }
    window.addEventListener('pointerup', unlock, true)
    return () => window.removeEventListener('pointerup', unlock, true)
  }, [touch, getAudio, kickSamples])

  const audioControls = touch && (
    <div className="touch-row">
      {screen === 'launch' && <ArtStyleButton />}
      <button type="button" aria-pressed={!muted} onClick={() => toggleAudio('sfx')}>
        SFX {muted ? 'off' : 'on'}
      </button>
      <button type="button" aria-pressed={!musicMuted} onClick={() => toggleAudio('music')}>
        Music {musicMuted ? 'off' : 'on'}
      </button>
    </div>
  )

  const refreshPlayerName = useCallback(() => {
    try {
      setPlayerName(localStorage.getItem(PLAYER_NAME_STORAGE_KEY) || 'Player')
    } catch {
      // ignore
    }
  }, [])

  const prepareLaunch = useCallback(() => {
    getAudio().resume()
    kickSamples()
    refreshPlayerName()
  }, [getAudio, kickSamples, refreshPlayerName])

  const handleStartSolo = useCallback(() => {
    prepareLaunch()
    setSoloRequested(true)
  }, [prepareLaunch])

  const handleCreateRoom = useCallback(() => {
    prepareLaunch()
    void openRoom('create')
  }, [prepareLaunch, openRoom])

  const handleJoinRoom = useCallback(
    (code: string) => {
      prepareLaunch()
      navigateTo(`/room/${code}`)
    },
    [prepareLaunch],
  )

  const handleMatchmake = useCallback(() => {
    prepareLaunch()
    void openRoom('matchmake')
  }, [prepareLaunch, openRoom])

  const handleBackToLaunch = useCallback(() => {
    refreshPlayerName()
    // Use replace so error-recovery paths back to `/` don't stack entries.
    // If the user was on `/room/XYZ` and hit an error, going back shouldn't
    // require pressing the browser-back button twice.
    navigateTo('/', { replace: true })
  }, [refreshPlayerName])

  if (soloRequested && blocked) {
    return (
      <PlayPrompt>
        <button type="button" onClick={handleBackToLaunch}>
          Back to menu
        </button>
      </PlayPrompt>
    )
  }

  if (screen === 'launch') {
    return (
      <ErrorBoundary name="Launch">
        <LaunchScreen
          onStartSolo={handleStartSolo}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          onMatchmake={handleMatchmake}
          audioControls={audioControls}
          onToggleMute={() => toggleAudio('sfx')}
          onToggleMusicMute={() => toggleAudio('music')}
          onMenuSound={(kind) => {
            const audio = getAudio()
            audio.resume()
            // Literal sound names (not a ternary) so the cross-frontend
            // audio-parity contract test's static extractor sees both
            // branches. See web/src/audio-parity.contract.test.ts.
            if (kind === 'navigate') audio.play('menu_navigate')
            else audio.play('menu_select')
          }}
          error={launchError}
        />
        <ControlsCheatsheet />
      </ErrorBoundary>
    )
  }

  return (
    <ErrorBoundary name="Game">
      <GameContainer
        key={serverUrl}
        serverUrl={serverUrl}
        playerName={playerName}
        soloMode={soloMode}
        onBackToLaunch={handleBackToLaunch}
        onReplay={handleStartSolo}
        getAudio={getAudio}
        kickSamples={kickSamples}
        audioControls={audioControls}
        toggleAudio={toggleAudio}
      />
      <PauseOverlay />
      <ControlsCheatsheet />
    </ErrorBoundary>
  )
}

// ─── Adapter key → heldKeys key conversion ──────────────────────────────────

/** Convert flat VadersKey (from adapters) to discriminated VadersKey (for heldKeys tracker) */
function toHeldKey(key: VadersKey): HeldVadersKey | null {
  const keyMap: Record<string, HeldVadersKey> = {
    left: { type: 'key', key: 'left' },
    right: { type: 'key', key: 'right' },
    shoot: { type: 'key', key: 'space' },
    enter: { type: 'key', key: 'enter' },
    escape: { type: 'key', key: 'escape' },
    quit: { type: 'key', key: 'q' },
    mute: { type: 'key', key: 'm' },
    solo: { type: 'key', key: 's' },
    ready: { type: 'key', key: 'r' },
    forfeit: { type: 'key', key: 'x' },
  }
  return keyMap[key] ?? null
}

// ─── GameContainer ──────────────────────────────────────────────────────────

function GameContainer({
  serverUrl,
  playerName,
  soloMode = false,
  onBackToLaunch,
  onReplay,
  getAudio,
  kickSamples,
  audioControls,
  toggleAudio,
}: {
  serverUrl: string
  playerName: string
  soloMode?: boolean
  onBackToLaunch: () => void
  onReplay: () => void
  getAudio: () => WebAudioAdapter
  kickSamples: () => void
  audioControls: ReactNode
  toggleAudio: (channel: 'sfx' | 'music') => void
}) {
  const { touch, blocked, portrait } = useDevice()
  const {
    serverState,
    prevState,
    getRenderState,
    playerId,
    connected,
    reconnecting,
    error,
    lastEvent,
    send,
    updateInput,
    shoot,
  } = useGameConnection(serverUrl, playerName)

  // ── Test hook: expose the live server state to Playwright ───────────
  //
  // Dev-only. `import.meta.env.DEV` is statically replaced by Vite at
  // build time (true during `vite`, false during `vite build`), so the
  // whole block tree-shakes cleanly in production. Playwright tests can
  // read `window.__VADERS_STATE__` to verify gameplay progresses — e.g.
  // that ticks advance, bullets spawn, aliens die — without needing
  // pixel-level canvas introspection. Also includes the player's own
  // id + the latest event so tests can correlate visual state with
  // protocol traffic. Not part of any public API.
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const w = window as unknown as {
      __VADERS_STATE__?: unknown
      __VADERS_PLAYER_ID__?: string | null
      __VADERS_LAST_EVENT__?: unknown
      __VADERS_CONNECTED__?: boolean
    }
    w.__VADERS_STATE__ = serverState
    w.__VADERS_PLAYER_ID__ = playerId
    w.__VADERS_LAST_EVENT__ = lastEvent
    w.__VADERS_CONNECTED__ = connected
  }, [serverState, playerId, lastEvent, connected])

  // Joining is safe in portrait. Ready and Start Solo can both start a
  // countdown, so defer those actions until the player can see the board.
  type StartAction = 'ready' | 'start_solo'
  const [pendingStart, setPendingStart] = useState<StartAction | null>(soloMode ? 'start_solo' : null)
  const requestStart = useCallback(
    (action: StartAction) => {
      if (blocked) setPendingStart(action)
      else send({ type: action })
    },
    [blocked, send],
  )
  useEffect(() => {
    if (!pendingStart || !connected || !serverState) return
    if (
      serverState.status !== 'waiting' ||
      (pendingStart === 'start_solo' && Object.keys(serverState.players).length > 1)
    ) {
      setPendingStart(null)
    } else if (!blocked) {
      setPendingStart(null)
      send({ type: pendingStart })
    }
  }, [pendingStart, blocked, connected, serverState, send])

  // ── Input handling ──────────────────────────────────────────────────────

  const trackerRef = useRef(createHeldKeysTracker(0))
  // Honest shoot sound: predicts whether the server fires, buffers or drops
  // each press (client-core/src/input/shotGate.ts). Presentation only.
  const shotGateRef = useRef(
    createShotGate(() => shotGateTimingFromConfig(serverStateRef.current?.config ?? DEFAULT_CONFIG)),
  )
  const queuedShotSoundRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Refs to avoid stale closures in the keyboard event handler.
  // The handler is set up once (deps: stable callbacks only) but needs
  // access to the latest game state for ready/unready toggling.
  const serverStateRef = useRef(serverState)
  const playerIdRef = useRef(playerId)
  serverStateRef.current = serverState
  playerIdRef.current = playerId

  const inMatch = !!serverState && (serverState.status === 'playing' || serverState.status.startsWith('wipe_'))
  const active = connected && inMatch
  const artStyle = useArtStyle()
  const multiplayer = serverState?.mode === 'coop' || !!serverState?.teamStats
  const results = serverState?.status === 'game_over'
  const [forfeit, setForfeit] = useState<'idle' | 'confirm' | 'sent'>('idle')
  const cancelForfeit = useCallback(() => setForfeit('idle'), [])

  useLayoutEffect(() => {
    if (!active || !multiplayer) cancelForfeit()
  }, [active, multiplayer, cancelForfeit])

  const requestForfeit = useCallback(() => {
    if (!active || forfeit !== 'idle') return
    if (multiplayer) setForfeit('confirm')
    else send({ type: 'forfeit' })
  }, [active, multiplayer, forfeit, send])

  // A key held when a dialog or score screen opens must not keep steering
  // in the background or carry over to the next game.
  useLayoutEffect(() => {
    const tracker = trackerRef.current
    if ((results || forfeit !== 'idle') && (tracker.held.left || tracker.held.right)) {
      tracker.onRelease({ type: 'key', key: 'left' })
      tracker.onRelease({ type: 'key', key: 'right' })
      updateInput({ left: false, right: false })
    }
  }, [forfeit, results, updateInput])

  const fire = useCallback(() => {
    shoot()
    // Mirror the TUI's `playShootSound()` (client/src/hooks/useGameAudio.ts)
    // so the local player hears their own shots. Pan stereo from the
    // local player's x: center (x=60) = 0, left edge = -1, right edge = +1.
    // Skip pan (and the sound) if we don't yet know which player we are
    // — without a slot the pan would be ambiguous.
    //
    // The sound follows the server's shot rule: it plays now if the
    // cooldown has ended, plays when a buffered shot fires, and stays
    // silent for presses the server will drop or ignore.
    const playLocalShot = () => {
      const curState = serverStateRef.current
      const curPlayerId = playerIdRef.current
      if (!curPlayerId || !canLocalPlayerShoot(curState, curPlayerId)) return
      const player = curState?.players[curPlayerId]
      const panX = player ? Math.max(-1, Math.min(1, player.x / 60 - 1)) : 0
      getAudio().play('shoot', { panX })
    }
    if (!canLocalPlayerShoot(serverStateRef.current, playerIdRef.current)) {
      shotGateRef.current.reset()
      return
    }
    const decision = shotGateRef.current.onPress(performance.now())
    if (decision.kind === 'fire') {
      playLocalShot()
    } else if (decision.kind === 'queued') {
      if (queuedShotSoundRef.current) clearTimeout(queuedShotSoundRef.current)
      queuedShotSoundRef.current = setTimeout(() => {
        queuedShotSoundRef.current = null
        playLocalShot()
      }, decision.delayMs)
    }
  }, [shoot, getAudio])

  useEffect(() => {
    const tracker = trackerRef.current
    const adapter = new WebInputAdapter()

    const unsubscribe = adapter.onKey((key: VadersKey, type: 'down' | 'up') => {
      // Scores have their own X (share), R, Enter, Q and Escape shortcuts.
      if (serverStateRef.current?.status === 'game_over' && key !== 'mute' && key !== 'mute-music') return
      // Handle action keys on keydown only
      if (type === 'down') {
        // Any keypress is a user gesture — resume AudioContext if suspended.
        // Browsers require this before AudioContext can produce sound.
        getAudio().resume()
        kickSamples()

        if (key === 'shoot') {
          fire()
          return
        }
        if (key === 'enter' || key === 'ready') {
          const curState = serverStateRef.current
          const curPlayerId = playerIdRef.current
          // Toggle ready based on current state
          if (curState?.status === 'waiting') {
            const isReady = curPlayerId ? curState.readyPlayerIds.includes(curPlayerId) : false
            if (isReady) send({ type: 'unready' })
            else requestStart('ready')
          } else if (curState?.status === 'countdown') send({ type: 'unready' })
          return
        }
        if (key === 'solo') {
          if (serverStateRef.current?.status === 'waiting') {
            requestStart('start_solo')
          }
          return
        }
        if (key === 'forfeit') {
          requestForfeit()
          return
        }
        if (key === 'escape' || key === 'quit') {
          onBackToLaunch()
          return
        }
        if (key === 'mute' || key === 'mute-music') {
          toggleAudio(key === 'mute' ? 'sfx' : 'music')
          return
        }
      }

      // Movement keys: feed to held-keys tracker
      const heldKey = toHeldKey(key)
      if (!heldKey) return

      const changed = type === 'down' ? tracker.onPress(heldKey) : tracker.onRelease(heldKey)

      if (changed) {
        updateInput({ left: tracker.held.left, right: tracker.held.right })
      }
    })

    return () => {
      unsubscribe()
      tracker.cleanup()
      if (queuedShotSoundRef.current) clearTimeout(queuedShotSoundRef.current)
    }
  }, [send, requestStart, requestForfeit, updateInput, fire, onBackToLaunch, getAudio, kickSamples, toggleAudio])

  // ── Tab visibility: release all keys when tab hidden ──────────────────

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden) {
        const tracker = trackerRef.current
        // Release both directions
        tracker.onRelease({ type: 'key', key: 'left' })
        tracker.onRelease({ type: 'key', key: 'right' })
        updateInput({ left: false, right: false })
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange)
  }, [updateInput])

  // ── Window blur: release all keys ─────────────────────────────────────

  useEffect(() => {
    const handleBlur = () => {
      const tracker = trackerRef.current
      tracker.onRelease({ type: 'key', key: 'left' })
      tracker.onRelease({ type: 'key', key: 'right' })
      updateInput({ left: false, right: false })
    }

    window.addEventListener('blur', handleBlur)
    return () => window.removeEventListener('blur', handleBlur)
  }, [updateInput])

  // A temporary socket loss keeps the last snapshot. Keep the same score
  // and decoded buffers until the match ends or the room actually changes.
  useEffect(() => {
    if (!inMatch || artStyle !== 'cel') return
    const audio = getAudio()
    audio.setCelMode(true)
    return () => {
      audio.stopMusic()
      audio.setCelMode(false)
    }
  }, [inMatch, artStyle, getAudio])

  // ── Audio triggers: play sounds based on game state changes ─────────

  useEffect(() => {
    if (!serverState) return

    const triggers = detectAudioTriggers(prevState, serverState, playerId)
    const audio = getAudio()
    if (!document.hidden && didFormationStep(prevState, serverState)) audio.play('alien_step')

    // For alien_killed, compute a stereo pan from the x position of the
    // alien that disappeared between prev and current state. Mapping:
    // x ∈ [0, 120] → panX ∈ [-1, +1].
    let killedAlienPanX: number | null = null
    if (prevState && triggers.sounds.includes('alien_killed')) {
      const currentAlienIds = new Set(serverState.entities.filter((e) => e.kind === 'alien').map((e) => e.id))
      const killed = prevState.entities.filter((e) => e.kind === 'alien' && !currentAlienIds.has(e.id))
      if (killed.length > 0) {
        // Use the first removed alien (there is usually one per tick).
        const alienX = killed[0].x
        killedAlienPanX = Math.max(-1, Math.min(1, alienX / 60 - 1))
      }
    }

    for (const sound of triggers.sounds) {
      if (sound === 'alien_killed' && killedAlienPanX !== null) {
        audio.play(sound, { panX: killedAlienPanX })
      } else {
        audio.play(sound)
      }
    }
    if (triggers.startMusic) audio.startMusic(serverState.wave, triggers.musicTrack)
    audio.setMusicRush(fleetRush(serverState))
    if (triggers.stopMusic) audio.stopMusic()
  }, [serverState, prevState, playerId, getAudio])

  useEffect(() => () => getAudio().stopMusic(), [getAudio])

  // ── Screen routing ────────────────────────────────────────────────────

  // No state received yet (either not connected, or connected but sync not arrived)
  if (!serverState) {
    return (
      <div
        className="connection-screen"
        style={
          artStyle === 'cel'
            ? undefined
            : {
                width: 'min(960px, 100%)',
                height: 'min(576px, 100%)',
                padding: 16,
                textAlign: 'center',
                background: '#000',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                fontFamily: 'var(--font-body)',
                fontSize: 18,
                color: '#fff',
              }
        }
      >
        {artStyle === 'cel' && (
          <h1 aria-label="Vaders">
            <CelHeading />
          </h1>
        )}
        {error ? (
          <>
            <p style={{ color: '#f44' }}>{error}</p>
            <button
              type="button"
              onClick={onBackToLaunch}
              style={{ marginTop: 20, cursor: 'pointer', padding: '8px 24px' }}
            >
              Back to Menu
            </button>
          </>
        ) : (
          <>
            <LoadingSpinner label={reconnecting ? 'Reconnecting...' : 'Connecting...'} />
            <button
              type="button"
              onClick={onBackToLaunch}
              style={{ marginTop: 20, cursor: 'pointer', padding: '8px 24px' }}
            >
              Cancel
            </button>
          </>
        )}
      </div>
    )
  }

  // Have state but disconnected (brief disconnection, state still cached)
  if (!connected && serverState) {
    return (
      <div
        className="connection-screen"
        style={
          artStyle === 'cel'
            ? undefined
            : {
                width: 'min(960px, 100%)',
                height: 'min(576px, 100%)',
                padding: 16,
                textAlign: 'center',
                background: '#000',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                fontFamily: 'var(--font-body)',
                fontSize: 18,
                color: '#fff',
              }
        }
      >
        {artStyle === 'cel' && (
          <h1 aria-label="Vaders">
            <CelHeading />
          </h1>
        )}
        {reconnecting ? (
          <LoadingSpinner label="Connection lost. Reconnecting..." />
        ) : (
          <p style={{ color: '#ff0' }}>Connection lost.</p>
        )}
        {error && <p style={{ color: '#f44', marginTop: 8 }}>{error}</p>}
        <button
          type="button"
          onClick={onBackToLaunch}
          style={{ marginTop: 20, cursor: 'pointer', padding: '8px 24px' }}
        >
          Back to Menu
        </button>
      </div>
    )
  }

  // At this point serverState is non-null
  const state = serverState!

  // Shared overlays rendered above every in-game screen. The ErrorToast
  // subscribes to `useGameConnection().error`, which is the string form of
  // server `{ type: 'error' }` messages (encoded as `${code}: ${message}`).
  // The PlayerDepartureNotice watches prev/curr player maps. Both sit above
  // the screen content via `position: fixed` and high z-index.
  const overlays = (
    <>
      <ErrorToast message={error} />
      <PlayerDepartureNotice prevState={prevState} state={state} />
    </>
  )

  // Count down in the lobby: the board has nothing to show until the first wave.
  if (state.status === 'waiting' || state.status === 'countdown') {
    if (pendingStart && blocked) {
      return (
        <PlayPrompt>
          {portrait && (
            <small>
              {pendingStart === 'ready' ? 'You’ll be ready when you rotate.' : 'Solo starts when you rotate.'}
            </small>
          )}
          <button type="button" onClick={soloMode ? onBackToLaunch : () => setPendingStart(null)}>
            Cancel
          </button>
        </PlayPrompt>
      )
    }
    return (
      <ErrorBoundary name="Lobby">
        <LobbyScreen
          state={state}
          playerId={playerId}
          audioControls={audioControls}
          onLeave={onBackToLaunch}
          onReady={() => requestStart('ready')}
          onUnready={() => send({ type: 'unready' })}
          onStartSolo={() => requestStart('start_solo')}
        />
        {overlays}
      </ErrorBoundary>
    )
  }

  if (state.status === 'game_over') {
    return (
      <ErrorBoundary name="GameOver">
        <GameOverScreen
          state={state}
          playerId={playerId}
          onReplay={onReplay}
          onRematch={(want) => send({ type: 'rematch', want })}
          onQuit={onBackToLaunch}
        />
        {overlays}
      </ErrorBoundary>
    )
  }

  // wipe_exit, wipe_hold, wipe_reveal, playing
  const board = <GameScreen state={state} getRenderState={getRenderState} playerId={playerId} prevState={prevState} />
  return (
    <ErrorBoundary name="Game">
      {touch ? (
        <TouchGame
          audio={audioControls}
          multiplayer={multiplayer}
          confirming={forfeit !== 'idle'}
          playing={state.status === 'playing' && !!playerId && !!state.players[playerId]?.alive}
          onMove={updateInput}
          onShoot={fire}
          tickMs={state.config.tickIntervalMs}
          cooldownMs={shotGateTimingFromConfig(state.config).cooldownMs}
          onForfeit={requestForfeit}
          onLeave={onBackToLaunch}
        >
          {board}
        </TouchGame>
      ) : (
        board
      )}
      {forfeit === 'confirm' && active && multiplayer && (
        <ForfeitDialog
          onCancel={cancelForfeit}
          onLeave={onBackToLaunch}
          onConfirm={() => {
            setForfeit('sent')
            send({ type: 'forfeit', confirmTeam: true })
          }}
        />
      )}
      {overlays}
    </ErrorBoundary>
  )
}
