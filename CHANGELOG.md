# Changelog

All notable changes to Vaders are documented in this file.

## [Unreleased]

### Controls and hits (both frontends)

- Hold Space to keep firing. Before, every shot took its own press.
- When you press both arrows, the newest one wins. Before, the ship stopped.
- Fixed: a key you held was ignored after your ship returned, and at the start of every wave.
- Fixed: on a busy machine a hit could pass without its shake and red flash, and an alien could vanish without its explosion.
- Only the hull can be hit: five of the drawing's seven columns, in the two rows it is drawn in. The wing tips and the empty row above the nose are safe.
- A diving alien touches you only where the drawings meet: up to three columns off centre. Before, it was six.
- A new ship is protected for one second instead of half a second.
- Your shot and its flash appear as you press, without waiting for the server.
- Quick kills ring one note higher each time.
- The numbers behind these are in `shared/feel.ts`.

### Pause, messages and scores (both frontends)

- Solo games really pause: with P, when you leave the window, and when the connection drops. Team games play on.
- The results screen says why the game ended and what cost you your ships.
- Your best solo and team scores are kept on your own device.
- Refusals read as sentences. A full room no longer says `room_full: Room is full`.
- "Teammate left" and server warnings no longer cover the wave title or the top aliens.
- The terminal has a controls screen (press ?) and says when a teammate leaves.
- Terminal effects are as loud as its music. They were 8 to 30 dB quieter.

### Workshop

- New page at `/workshop` for reviewing one part of the game at a time. Its rooms are Play, Feel, Screens, Graphics, Sounds, Words, Difficulty, Rules and Colours.
- Play runs any wave of the real game in the page, with an autopilot, slow motion, lag, hit boxes and single attacks on demand. Screens opens 34 menus, moments, notices, results and errors, 31 of them in the terminal too.
- Feel plays two games side by side, with and without one of nine tricks. A timeline under each shows your keys and what came of them. You can fly both ships, slow them down and change the numbers.
- The whole page can be viewed as a colour-blind player would see it.
- Fixed: Cel drew faint hairlines beside the flagship's wing tips and the mystery saucer.

### Game speed (both frontends)

- The live game ran at about 12.5 ticks a second instead of 30, so everything moved at under half speed and in visible jerks, worst in the terminal. A timer now paces each match, and storage writes no longer slow it.
- The `game_over` log line records the tick rate the match really had.

### Difficulty (both frontends)

- New default difficulty, `ship-v7`. Later chapters grow more slowly. In `ship-v6`, skilled bots lost more ships than they owned at some chapter ends. Bigger crews face more fire from wave 4, so they no longer coast.
- The new chapter shape came with `ship-v6`. Waves 1 to 3 are calm at every crew size. Tension starts at wave 4, rests in the wave 6 bonus round and peaks at the flagship. Each later set of eight waves is harder, up to the fourth. Before, every set was the same.
- From wave 4 a fleet marches and fires faster as it thins. The browser's music speeds up with it, and the terminal has a new marching beat that does the same.
- The flagship takes more hits, and bigger crews and later chapters face tougher ones. Raids and flagship volleys come more often for bigger crews.
- Later flagships bring more escorts.
- Solo games have much lighter enemy fire. Two-player games start with 4 lives each instead of 5.
- Shelters are rebuilt after each flagship.
- The `game_over` log line now records lives lost and time taken for each wave. `tools/difficulty-report.html` opens a log export and charts real matches beside simulated ones.
- Matches saved before this change keep their original rules. See [the tuning spec](specs/difficulty-tuning-spec.md) for the measurements.

### Cel animation in the browser

- The Cel skies move. Planets turn under fixed light, rocks float, cables sway, and near things shift as you steer. Reduced motion, or a browser without a GPU, keeps them still.
- Cel has its own lettering, one slim score line on desktop, redrawn explosions, barrier damage, tractor beams, warnings and wave-clear fireworks, and matching phone controls.
- Every Cel enemy has its own face, and none wears a player's colour. Shelters are steel. When ships overlap, each one behind shows a ring of its own colour, and ships parked in one spot split the hull between their colours.
- The Cel launch screen shows all four ships facing the fleet on wide windows.
- The Cel lobby gives every seat a launch bay with its ship, and the results screen gives every pilot a card beside the fleet that won. Smaller windows and phones keep the rows.
- Fixed: team games spent the countdown on an empty board with the wrong lives. The lobby now stays up until launch and still lets anyone call it off (both styles).
- Fixed: Cel titles, the countdown and call-outs could stay invisible on a busy machine, because they faded in from nothing. They now arrive solid.
- Fixed: when the browser reset its graphics, menu titles and parked ships vanished and the Cel sky stayed black for the rest of the game. Everything is painted again.
- Cel call-outs such as COMMANDER DOWN and PERFECT WAVE have their own plates and lettering, and FIGHT! stays near the middle.
- Cel draws divers, saucers and enemy fire smoothly between grid cells, within half a cell of the hull or shot that counts. The rules, the Classic style and the terminal are unchanged.
- Launch, room, help and results screens now share the Cel artwork and lettering. The results screen keeps the sky from the last wave.
- Held steering moves between server updates. Cel lowers resolution under load. Both styles fall back to 30 FPS if rendering stays slow. See [browser frame pacing](docs/browser-frame-pacing.md) for measurements and the replay benchmark.
- Cel is the new browser default. The **Art** button on the launch screen switches between Cel and Classic, including the soundtrack. The choice stays on this device.
- Three painted skies, an animated fleet, destructible shelters and chapter-specific music follow the existing eight-wave encounters. Both styles can play in the same room as the terminal client.

### Changed (game feel — see `docs/polish-2026-12-shooting-and-hit-feedback.md`)

- **Shot input buffering** (`worker`, `shared`): a shot pressed in the last 4 ticks of the cooldown is queued and fires when the cooldown ends, instead of being dropped. Max fire rate unchanged. `SHOT_BUFFER_TICKS` in `shared/types.ts`; set to `0` to disable.
- **Honest shoot sound** (`client-core`, both frontends): the local "pew" now follows the server's shot rule via a shared shot gate, so dropped presses are silent and buffered shots sound when they fire.
- **Terminal damage feedback** (`client`): one-column playfield nudge + red border when the local player is hit, using a damage detector now shared with the web renderer.
- **Reduce motion**: web follows `prefers-reduced-motion`; terminal accepts `--reduce-motion` / `VADERS_REDUCE_MOTION=1`. Shake off, flash kept.
- **Audio** (`web`): ±4% pitch variation on `shoot` and `alien_killed`; 4 ms attack ramp on synthesized beeps to remove clicks.

### Changed (verification)

- **Client-core can be typechecked locally** — its missing `@types/bun` declaration dependency is now explicit, and two interpolation-property Set declarations accept the renderer's string-valued output. Additional CI typecheck/runtime lanes and larger test timeouts are deferred to avoid increasing recurring cost.
- **Web E2E uses only the browser installed by CI** — the existing post-merge job explicitly selects Chromium rather than also attempting Firefox and WebKit.
- **Assertion counts are descriptive, not a quality requirement** — the existing informational inventory no longer claims "3+ assertions" proves test quality or gives property assertions an arbitrary weight. The proposed regex blocker/baseline was dropped after adversarial review found false positives for precise assertions.

## [1.2.0] — 2026-06-10

A deep-audit hardening pass. Every fix below shipped test-first (red → green) with
a regression guard; see `Lessons_learned.md` §21 for the full postmortem.

### Fixed

- **Reconnection watchdog killed every recovery** (`client-core`, both frontends) — the heartbeat watchdog measured liveness from the last `pong` only, and the `onopen` handler never refreshed it, so a freshly reconnected socket inherited the dead socket's stale timestamp and was force-closed ~30 s later, every time. Liveness is now an explicit mark set on **both** socket-open and pong (`client-core/src/connection/liveness.ts`), so the reset cannot be forgotten. Regression: `web/src/connection-reconnect.test.tsx` drives the real hook through a reconnect.
- **Single-alarm clobber froze live rooms for 5 s** (`worker`) — a Durable Object has one alarm and `setAlarm` overwrites; `ensureUnauthenticatedSocketAlarm` fired on every WS upgrade and set `now + 5 s` unconditionally, so a mid-match reconnect pushed the pending 33 ms game-tick alarm out by 5 s. Now min-merges via `getAlarm()` (Cloudflare's documented "Multiple Events / Single Alarm" pattern).
- **`game_over` leaked rooms forever** (`worker`) — `PLAYER_LEAVE` was blocked in `game_over`, so a disconnect at the game-over screen never removed the player; `playerCount` never reached 0, `cleanup()` never ran, and the room + its matchmaker registry entry persisted indefinitely. `PLAYER_LEAVE` is now permitted out of `game_over`.
- **`ready` bypassed the state machine** (`worker`) — the `ready` handler had no status guard, so a scripted client could send `ready` mid-match and, once every live player's id was collected, force a countdown whose completion wiped the live match (tick/score/wave reset). `ready`/`unready`/`checkStartConditions` are now status-guarded to the lobby.
- **Matchmaker registry grew without bound** (`worker`) — `/find` only swept rooms in `openRooms`, so created-but-never-joined rooms (and other non-open entries) lived in the single-value `rooms` blob forever, heading for the **128 KiB KV-value ceiling** (this DO is KV-backed) that would break matchmaking for everyone. `/find` now sweeps **all** rooms by staleness, `game_over` registrations are dropped, and a `MAX_TRACKED_ROOMS` cap (sized to fit 128 KiB) refuses new rooms past the limit (the Worker surfaces 503).
- **Room creation ignored downstream failures** (`worker`) — `createRoom` ignored the `/init` and `/register` responses, so `POST /room` could hand a client a roomCode for a room the registry had rejected. It now checks both and propagates the failure.
- **Rejoin-token table leaked per room** (`worker`) — `cleanup()` dropped `game_state` but left `rejoin_sessions` behind, so each dead room's tokens persisted in SQLite. Cleanup now clears them too.
- **Asymmetric player bounds** (`shared`) — `PLAYER_MAX_X` was computed with the left-edge formula (`120 − 7 − 1 = 112`) on a center-based coordinate, leaving the rightmost 4 columns unreachable while the ship could touch the left wall. Corrected to `116` so the reachable margins mirror.
- **Malformed / unknown server messages were swallowed silently** (`client-core`) — the WebSocket hook now emits a dev-visible `console.warn` instead of dropping unparseable frames and unknown message types with no signal.
- **`buildWsUrl` used substring surgery** (`web`) — scheme derivation now uses the URL parser (`deriveWsUrl`), which handles ports, path prefixes, and scheme-case correctly.
- **TUI audio backend mismatch** (`client`) — the startup probe and `MusicManager` disagreed on the Linux audio binary (probe accepted `aplay`; music hardcoded `mpv`), so music silently failed on `aplay`-only hosts. Both now resolve through one source of truth (`client/src/audio/audioPlayers.ts`) with graceful fallback.
- **TUI default server URL** (`client`) — running the client directly defaulted to `localhost:8787` while the launcher defaulted to production, silently targeting a dead server. Both now agree on the production default.

### Changed

Platform-idiom hardening pass against Cloudflare's published Durable Object best practices (see `Lessons_learned.md` §22). Deferred scaling items (sharding the global-singleton Matchmaker; per-room SQLite registry rows) are captured in `docs/TODO.md`.

- **Matchmaker exposes typed RPC** (`register` / `unregister` / `find` / `getRoomInfo`) — Worker and GameRoom call methods on the stub instead of hand-rolled `fetch(new Request('https://internal/…'))` routing and JSON parsing. A thin `fetch` adapter remains for tests. The WebSocket upgrade stays a fetch (RPC cannot return a 101).
- **`alarm()` error boundary** — a throwing tick no longer triggers Cloudflare's blind alarm retry (a 30 Hz retry storm against poisoned state). Failures are caught, logged as `alarm_error` wide events, re-armed with a 1 s backoff, and after 10 consecutive failures the room ends the game (`alarm_error_giving_up`) instead of spinning forever.
- **Heartbeat pings answered by the runtime** — `setWebSocketAutoResponse` now answers the client's `{type:'ping'}` without waking the DO, so idle lobbies hibernate through keepalives (Cloudflare: ping/pong does not interrupt hibernation). The phantom-reap reconciles per-socket liveness from `getWebSocketAutoResponseTimestamp` since auto-responded pings bypass `webSocketMessage`; `pong.serverTime` is now optional (no client read it).
- **Background tasks protected by `ctx.waitUntil`** — `fireAndForget` registry updates and cleanup-alarm scheduling now extend the DO's lifetime until they settle, so an eviction can't silently drop a registry update.
- **Region threaded explicitly into logs** — the edge colo travels as an RPC log-context argument and a `x-vaders-region` header on the WS upgrade, replacing the `globalThis.CF_REGION` global that was invisible inside DO isolates (DO logs had no region) and clobbered across concurrent requests. DO wide events now carry `region`.

## [1.1.1] — 2026-04-13

### Fixed

- **Phantom players in matchmaking** (reproduced in production as room `XPJZ7K`) — a `GameRoom` rehydrated from SQL after eviction kept `state.players` entries whose WebSockets had died, trapping every subsequent matchmaker in "0/N ready" forever. Shipped three orthogonal mitigations as defence-in-depth; see `Lessons_learned.md` §20 and `docs/TODO.md` for the full postmortem:
  - **A. Reconcile on wake** — `GameRoom` constructor now prunes `state.players` against `ctx.getWebSockets()` on every rehydrate. Emits `reconcile_prune_phantoms` wide event.
  - **B. Heartbeat timeout** — new `Player.lastActiveTick` refreshed on every inbound message; the game tick reaps any player idle > 2400 ticks (~80 s at 30 Hz) during `playing` / `wipe_*` statuses. Emits `reap_idle_player` / `reap_emptied_room` wide events.
  - **C. Progress-stale matchmaker prune** — `Matchmaker` tracks `lastStatusChangeAt` separately from `updatedAt`. `/find` prunes any `waiting` room whose `lastStatusChangeAt` is > 10 min old even when `updatedAt` is fresh (the signature of a phantom-trapped room cycling through victims). Emits `mm_prune_stale_by_progress` wide event.

### Changed

- `shared/types.ts` — added optional `lastActiveTick: number | null` to `Player`. Backward-compatible: `migrateGameState` lazy-initialises legacy records.
- `worker/src/Matchmaker.ts` — `RoomInfo` gains `lastStatusChangeAt: number`. Legacy persisted records backfill on rehydrate using `updatedAt` as a conservative proxy.
- **Launch screen footer** — replaced the abbreviated "GitHub" link with the explicit URL `github.com/adewale/vaders`, and moved "Built on the Cloudflare Developer Platform" onto its own line underneath.

## [1.1.0] — 2026-04-12

### Added

- **Web frontend** at <https://vaders.adewale-883.workers.dev> — React + HTML5 Canvas, Vite build, deployed via a single Cloudflare Worker serving both the API and static assets (same-origin)
- **`client-core/` platform-agnostic library** — animation, connection hook, input types, audio triggers, sprite data, and adapter interfaces shared between TUI and web; CI blocks `@opentui/*`, `bun:*`, and `node:*` imports
- **URL-based room joining** — `/room/:code` joins directly, `/solo` starts solo, `/?matchmake=true` auto-matchmakes
- **Split audio controls** — **M** toggles sound effects, **N** toggles music (both frontends); Web Audio API with stereo pan, countdown ticks, and menu navigation beeps on the web
- **`?` controls cheatsheet** on the web launch screen
- **Match scoreboard** on game over — ranks all players by kills with MVP trophy, dense ranking (1,2,2,4), slot-coloured badges, and share-score button
- **Slot-coloured multiplayer lobby** — ship icons, empty-seat placeholders, ready ticker
- **Full-screen wave announcements** with pulsing border and alien slide-in entrance during `wipe_reveal`; HUD player legend in multiplayer; FIGHT! / WAVE CLEARED! transition flashes
- **`/health` endpoint** and structured `worker_boot` log exposing version, commit hash, and build timestamp; launch-screen footer shows `v1.1.0 · <commit>`
- **Responsive web rendering** with 5:3 aspect-ratio scaling and a mobile gate for viewports under 600px

### Changed

- **Workspace restructured to five packages** — `shared/`, `client-core/` (new), `client/` (thinned to TUI-only), `web/` (new), `worker/` (unchanged)
- **Worker per-request `console.log` breadcrumbs** gated behind a `DEBUG_TRACE` flag (off in production)

### Fixed

- **Lives-heart misalignment** in the web HUD — mixed-font segments now laid out with `ctx.measureText` instead of hand-rolled `fontSize * 0.6` approximations
- **Flickering screen-shake** — replaced `Math.random()` jitter with deterministic sine decay keyed on tick
- **Full-screen white flash on every alien kill** removed (strobed in busy waves)
- **UFO warp-ghost, rainbow trail, motion-blur streaks, energy glow halo, and trail particles** removed per user feedback
- **Replay state leak** — accumulators between matches now reset on tick rewind inside `buildDrawCommands`
- **Red-damage flash and shake intensity** softened; score-bump retriggers debounced

## [1.0.0] - 2026-02-22

### Added

- **Core game** — 1-4 player Space Invaders clone in the terminal (120x36 grid)
- **Multiplayer** — Real-time co-op via Cloudflare Durable Objects and WebSocket
- **Game modes** — Solo (3 lives), Co-op 2-4 players (5 shared lives, scaled grids)
- **Launch menu** — Solo game, Create Room, Join Room, Matchmaking
- **Audio** — Sound effects (shoot, explosion, UFO) and looping background music via system player (afplay/mpv)
- **Braille pixel art sprites** — 7-wide animated sprites for players, aliens, UFO, barriers, and bullets with gradient coloring
- **Alien grid** — Squids, crabs, and octopuses with two animation frames, classic march pattern
- **UFO** — Bonus target with color-cycling rainbow effect
- **Barriers** — 4 destructible barriers with braille segments and per-health color
- **Wave progression** — Escalating difficulty across waves with faster aliens and tighter grids
- **Wave transitions** — Animated border with wave announce, wipe-exit/hold/reveal phases
- **Dissolve effects** — Braille particle system for entity deaths and barrier damage
- **Explosion effects** — Directional shrapnel + gravity debris for player ships, multi-phase flash/ring/sparks/fragments for UFOs
- **Confetti system** — Victory celebration particle effect
- **Entrance animations** — Rain, wave, scatter, and slide patterns for alien grid entry
- **Smooth movement** — Entity interpolation between server ticks
- **Terminal compatibility** — Cross-terminal support with ASCII fallbacks for non-braille terminals
- **Player colors** — Cyan (P1), orange (P2), magenta (P3), lime (P4)
- **Lobby** — Player list with colored ship sprites, ready-up system
- **Scoring** — Per-alien-type scores, UFO bonus, high score display
- **Respawn** — Players respawn at death position after brief invulnerability
- **Per-wave border colors** — Rainbow gradient border colors cycle through waves
- **Spritesheet tool** — Visual catalog of all game graphics with animation frames and explosion strips
- **CI** — GitHub Actions workflow for type-checking and tests
- **620+ tests** — Comprehensive test suite across all workspaces including property-based collision tests
- **Documentation** — README with screenshots, server architecture docs, architecture diagrams
