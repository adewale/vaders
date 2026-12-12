# Vaders Mobile Support Spec

Status: implemented in the web client with the adjustments below. The original proposal follows for context.

## Implementation notes

- Touch-first browsers use a landscape layout from 600 × 260 CSS pixels. The proposed 720 × 432 minimum would exclude common phones. Controls sit beside the 5:3 board, with both directions on the left and Fire on the right.
- Touch menus, room links, code entry, matchmaking, the lobby and results work in either orientation. Solo launches (including `/solo`), replays and Ready wait for a playable window. A pending lobby action can be cancelled without leaving the room. If another player joins before a pending Start Solo, the client drops that request.
- The arrows form one steering surface. Press either half to move. Cross the centre by more than 3 CSS pixels to reverse with the same finger. A short tap holds its input for a minimum of one configured tick so the server can sample it. Leaving the surface, cancellation, menu, loss of focus or rotation to portrait clears movement immediately. Fire remains independent.
- While a live match is hidden, the player can still use Menu. The connection stays open and the game clock continues. Orientation follows the browser dimensions, so a phone locked in portrait can stay on the prompt.
- The existing room protocol, session token and 80-second active-seat reservation handle reconnects. The same server cooldown sets the repeat interval for held Fire.
- Playwright covers touch flows and reconnection in `web/e2e/mobile.spec.ts` and `web/e2e/reconnection.spec.ts`. Multi-touch injection uses Chromium. Physical phone testing remains outstanding.

## Portrait gameplay investigation

Landscape remains the gameplay default. A local Chromium experiment put the same 5:3 canvas above the controls and used 8 CSS pixels of padding on each side. The table shows rounded CSS pixels from the rendered page. A standard shot occupies 8 of the canvas's 960 source pixels across.

| Window | Board | Each arrow | Fire diameter | Shot width |
| --- | --- | --- | --- | --- |
| 844 × 390 landscape | 563 × 338 | 63 × 86 | 94 | 4.7 |
| 320 × 568 | 304 × 182 | 72 × 74 | 84 | 2.5 |
| 360 × 640 | 344 × 206 | 82 × 76 | 94 | 2.9 |
| 375 × 667 | 359 × 215 | 85 × 79 | 98 | 3.0 |
| 390 × 844 | 374 × 224 | 89 × 82 | 101 | 3.1 |
| 390 × 664 | 374 × 224 | 89 × 82 | 101 | 3.1 |
| 430 × 932 | 414 × 248 | 99 × 90 | 112 | 3.5 |
| 768 × 1024 | 752 × 451 | 105 × 100 | 115 | 6.3 |

The prototype supported a two-thumb reversal while firing and a four-player match. On the 390-pixel phone the board lost about a third of its width compared with landscape. The smallest supported landscape layout (600 × 260 without extra insets) shows a 364 × 218 board. With the same 8-pixel margins, a portrait screen needs 380 pixels of usable width to match it. This is a comparison point, not a proven usability threshold.

For a phone trial, keep the field and server rules intact. Use the extra height for score, wave and lives above the board, with a separate row for player colours and a local player marker below. The prototype used 22 px text for scores and 21 px for player markers. In the scaled canvas at 390 px wide, the corresponding font sizes are only about 14 and 10 px. Keep landscape available on all phones. On smaller screens compare narrower margins against the cost of smaller shots and ships.

On physical phones, compare matched waves in both orientations with the same players. Check how often players lose track of incoming shots or their own ship in four-player play, how often they miss a reversal, and whether they can steer and fire comfortably for several minutes. Check real browser bars and safe areas. Only the menus and landscape controls are enabled in the product.

## Original proposal

Scope: web frontend + shared client-core input/audio + protocol-compatible mobile controls  
Non-goal: a separate simplified mobile game

Quality issues and Cloudflare-platform findings are tracked separately in `specs/cloudflare-platform-audit.md`.

## 1. Current state

- The web app explicitly blocks phones/tablets through `web/src/components/MobileGate.tsx`.
- The renderer already scales the fixed 120×36 logical game board into a 960×576 canvas and preserves the 5:3 aspect ratio.
- Input is keyboard-only in `web/src/App.tsx` via `WebInputAdapter` and the shared held-key tracker.
- The server protocol already has the core actions mobile needs: held movement (`input`), `shoot`, `ready`/`unready`, `start_solo`, `forfeit`, and `ping`.
- `client-core/` is the right place for touch-input semantics as long as it stays platform-agnostic.

## 2. Compatibility requirement

Mobile is a third frontend for the same game, not a fork. TUI, desktop web, and mobile players must be able to join the same room and play together against one authoritative `GameRoom` state.

Rules:

- No mobile-only room type.
- No mobile-only game speed, hitboxes, alien formation, score rules, lives, barriers, or weapon behavior.
- No forked WebSocket protocol. Mobile emits the same shared `ClientMessage` types and consumes the same `ServerMessage` sync/events as TUI and desktop web.
- Any protocol addition required for reliability, such as `rejoin`, must be frontend-agnostic and usable by TUI, desktop web, and mobile.
- Mobile rendering may have different chrome/controls, but the logical battlefield remains the same 120×36 coordinate system.

## 3. Design principle: keep the arcade cabinet feel

Mobile Vaders should feel like the same game running on a tiny handheld cabinet:

- Same 120×36 game field.
- Same server-authoritative movement speed, shooting cooldown, wave pacing, sprites, colors, and multiplayer balance.
- Same one-screen intensity: no scrolling, no zoomed-in camera, no auto-aim, no simplified alien grid.
- Touch controls should emulate a 3-button arcade panel, not redesign the mechanics.

If a phone cannot show the battlefield and controls at a playable size, the app should say so rather than compromise the game.

## 4. Supported devices

### Required

- Modern iOS Safari and Chrome/Firefox on Android.
- Landscape orientation only for gameplay.
- Minimum effective viewport after browser chrome: **720×432 CSS px** for gameplay.
- Touch primary input (`pointer: coarse`, `hover: none`).

### Unsupported

- Portrait gameplay.
- Viewports too small to display the board plus controls.
- Split-screen/multitasking layouts that reduce the viewport below the minimum.
- Old browsers without WebSocket, Canvas, Pointer Events or Touch Events, and Web Audio.

Portrait launch/menu may be allowed, but entering gameplay shows a rotate-to-landscape interstitial.

## 5. UX flows

### Launch

Replace the hard block in `MobileGate` with `DeviceGate` states:

- Desktop/keyboard: current behavior.
- Mobile portrait: show launch menu but warn that gameplay requires landscape; or show rotate prompt before joining.
- Mobile landscape and large enough: allow Solo, Create Room, Join Room, and Matchmaking.
- Mobile too small: show a clear unsupported-device screen.

### Lobby

Use large touch targets:

- Ready / Unready button.
- Start Solo button when alone.
- Copy room link / share room link.
- Mute SFX / Mute Music.
- Quit.

Keyboard hints remain visible on desktop only; mobile gets touch labels.

### Gameplay

Layout in landscape:

```text
┌──────────────────────────────────────────┐
│              5:3 game canvas              │
│                                          │
├───────────────┬──────────────┬───────────┤
│ ◀ hold        │  FIRE        │ hold ▶    │
└───────────────┴──────────────┴───────────┘
```

Rules:

- Canvas stays centered and aspect-correct.
- Controls live outside the logical 120×36 battlefield; they never cover aliens, barriers, players, score, or lives.
- Fire is reachable by either thumb. If space permits, duplicate fire buttons near both left and right controls.
- Forfeit/Quit is hidden behind a pause/menu button to avoid accidental taps.

### Game over

Large buttons:

- Play Again
- Back to Menu
- Share Room / Copy Result optional

## 6. Touch input model

Implement `WebTouchInputAdapter` in `web/src/adapters/` and keep gesture interpretation testable in `client-core/`.

### Movement

- Left button `pointerdown` => `updateInput({ left: true, right: false })`.
- Right button `pointerdown` => `updateInput({ left: false, right: true })`.
- Releasing/canceling/leaving a button releases that direction.
- If both directions become active, latest pointer wins; never send `{ left: true, right: true }` from touch controls.
- `visibilitychange`, `blur`, `pagehide`, and lost pointer capture must release both directions.

### Shooting

- Fire button `pointerdown` sends one `shoot` message immediately.
- Holding fire may auto-repeat at the existing server cooldown cadence, but never faster than the server can accept.
- Use client-side throttling to avoid flooding the socket. Suggested: 1 send every 120ms while held; the server remains authoritative.

### Readiness/actions

- Ready, Solo, Mute, Pause, Forfeit, Quit are normal buttons, not hidden gestures.
- No swipe gestures for gameplay-critical actions.

### Browser behavior

Touch surfaces must set:

- `touch-action: none`
- `user-select: none`
- pointer capture on `pointerdown`

This prevents page scrolling, selection, double-tap zoom, and lost drags during play.

## 7. Reconnection requirement

Mobile support must include real rejoin.

### Server

Add a rejoin token issued on initial `join`:

- Server sends `playerId` and `rejoinToken` in the first `sync` or a dedicated `joined` message.
- DO persists a hash or opaque token mapping to `playerId` and room code.
- WebSocket attachment stores `{ playerId, rejoinTokenId }`.
- A new `rejoin` client message binds a new socket to an existing alive player if token is valid.
- During a grace window, disconnected players remain in the game and keep their slot.

Suggested grace windows:

- Lobby/countdown: 30s.
- Active game: 90s.
- Game over: no rejoin needed.

### Client

- All frontends implement the same rejoin semantics.
- Web/mobile store the rejoin token in `sessionStorage`, scoped to room code.
- TUI stores the token in process memory for the current run; optional local persistence may be added later.
- On reconnect, connect to the same room and send `rejoin` before `join`.
- If rejoin fails, show a clear error and return to menu.
- Release all held inputs before reconnecting.

## 8. Rendering and performance

- Keep Canvas rendering; do not introduce DOM entities for gameplay.
- Cap visual rendering at `requestAnimationFrame`; server sync remains 30Hz.
- Pause local animation work while hidden, but keep the connection heartbeat/reconnect logic alive as browser policy allows.
- Respect reduced motion for CRT/shake effects if it materially improves readability.
- Preload audio after the first user gesture; mobile audio must tolerate silent failure.

## 9. Implementation plan

1. Fix Worker hibernation/rejoin prerequisites.
2. Add `DeviceGate` to replace `MobileGate` without enabling gameplay yet.
3. Add mobile layout primitives and orientation/size detection.
4. Add `WebTouchInputAdapter` and tests for pointer down/up/cancel/blur/pagehide.
5. Add mobile lobby/game/game-over controls.
6. Add Playwright mobile tests for launch, solo start, movement, shooting, ready-up, reconnect, rotate prompt, too-small gate, and mixed TUI/desktop-web/mobile room compatibility.
7. Remove the README claim that mobile is not on the roadmap and document the supported-device matrix.

## 10. Acceptance criteria

- A phone in landscape can start a solo game, move both directions, shoot, die, and replay.
- Two mobile players can ready up and play in the same room.
- TUI, desktop web, and mobile players can all join the same room and play together with identical server state.
- Backgrounding a mobile browser and returning within the grace window rejoins the same player slot.
- Rotating to portrait releases inputs and shows a rotate prompt; rotating back resumes without stuck movement.
- Touch controls never obscure gameplay-critical canvas content.
- All existing TUI, web, shared, client-core, and worker tests pass.
