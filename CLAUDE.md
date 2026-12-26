# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Multiplayer TUI Space Invaders clone (1-4 players) using OpenTUI for terminal rendering and Cloudflare Durable Objects for real-time multiplayer synchronization.

## Architecture

The project has five packages in a Bun workspace:

1. **Shared** (`shared/`) - TypeScript types (`GameState`, `Player`, `Alien`, etc.) and WebSocket protocol definitions
2. **Client Core** (`client-core/`) - Platform-agnostic client library shared between TUI and web frontends. Contains animation math, connection hooks, input types, audio triggers, sprite data, and adapter interfaces
3. **Client** (`client/`) - Bun + OpenTUI React app that renders the TUI, handles keyboard input, and maintains WebSocket connection
4. **Web** (`web/`) - Browser-based React DOM + Canvas frontend. Uses Vite, vitest, and Playwright
5. **Worker** (`worker/`) - Cloudflare Worker with Durable Object (`GameRoom`) that manages game state, runs the 30Hz game loop, and broadcasts full state via WebSocket

### Multi-Frontend Architecture

Both frontends share `client-core/` for platform-agnostic logic. Each frontend implements platform adapters (`InputAdapter`, `AudioAdapter`, `FrameScheduler`, `VisualConfig`) defined in `client-core/src/adapters.ts`.

Key constraint: `client-core/` must NOT import from `@opentui/*`, `bun:*`, or `node:*`. CI enforces this.

## Quick Start

```bash
# From project root - connects to remote server, shows launch menu
bun run vaders
```

The launch screen provides all options:
- **Solo Game** - Start immediately with 3 lives
- **Create Room** - Get a room code to share with friends
- **Join Room** - Enter a friend's room code
- **Matchmaking** - Auto-join an open game

## Command-Line Options

```bash
bun run vaders                     # Show launch menu (connects to remote server)
bun run vaders -- --room ABC123    # Join room directly
bun run vaders -- --matchmake      # Auto-matchmake directly
bun run vaders -- --name "Alice"   # Set player name
bun run vaders -- --local          # Run local server for development
bun run vaders -- --solo           # Start solo game directly
bun run vaders -- --check          # Run system diagnostics
bun run vaders -- --no-audio-check # Skip audio verification
bun run vaders -- --reduce-motion  # Turn off screen shake (or VADERS_REDUCE_MOTION=1)
```

## Development Commands

```bash
# Run TUI game (connects to deployed remote server by default)
bun run vaders

# Run with local server for development
bun run vaders -- --local

# Run components separately
bun run dev:client             # TUI client only (needs worker running)
bun run dev:worker             # Worker only

# Web frontend development
cd web && npx vite             # Start Vite dev server at localhost:5173

# Deploy (single Worker serves both API and static assets)
cd web && npx vite build               # Build web frontend → web/dist
cd worker && npx wrangler deploy       # Deploy unified Worker (API + static assets)
```

## Cross-frontend multiplayer test (manual)

Verify TUI and web players can play together in the same room:

1. **Start the local worker** (one terminal):
   ```bash
   cd worker && npx wrangler dev --port 8787
   ```
2. **Start the web dev server** (second terminal):
   ```bash
   cd web && VITE_SERVER_URL=http://localhost:8787 npx vite --port 5173
   ```
3. **Create a room in the web client**: open `http://localhost:5173`, press `2` (CREATE ROOM). Note the 6-char room code from the URL (`/room/ABC123`).
4. **Join from the TUI** (third terminal):
   ```bash
   VADERS_SERVER=http://localhost:8787 bun run vaders -- --room ABC123 --name "TUI"
   ```
5. **Verify both see 2 players in the lobby** — web shows "Players (2/4)", TUI shows both names.
6. **Both players press ENTER to ready up** — game starts after countdown.
7. **Verify gameplay**:
   - Same aliens, same positions, same HP on both clients (server is authoritative).
   - Shooting an alien on one client makes it disappear on the other.
   - Player colors are distinct: cyan (slot 1), orange (slot 2).

This is the acceptance test for the "one game, two frontends" design goal.

## Testing Commands

```bash
# Run all tests
bun run test                   # shared + client-core + client + worker

# Per-package
bun test shared/               # Shared types, protocol, collision
bun test client-core/          # Animation, connection, input, sprites
bun test client/               # TUI components, hooks, terminal
bun test ./client/src/App.render-check.tsx # Manual real-render check, not part of default suite
cd web && npx vitest run       # Web adapters, renderer, contracts, routing
cd worker && bun run test      # Worker, GameRoom, reducer, matchmaker

# Web E2E (requires local servers running)
cd web && npx playwright test

# CI checks
grep -r 'opentui' client-core/src/   # Should find nothing
grep -r 'opentui' web/src/           # Should find nothing
```

## Key Technical Details

- **Game tick rate**: 33ms intervals (~30Hz) in Durable Object
- **State sync**: Full state sync on every tick (30Hz)
- **Screen size**: Fixed 120×36 terminal grid
- **Sprites**: 2-line tall, 5-char wide for players/aliens/UFO; bullets 1×1; barrier segments 3×2
- **Player colors**: cyan (P1), orange (P2), magenta (P3), lime (P4)
- **Movement**: Space Invaders-style (1 cell/tick, no inertia)
- **Game statuses**: `waiting` → `countdown` → `wipe_hold` → `wipe_reveal` → `playing` → `game_over` (wave transitions add `wipe_exit` → `wipe_hold` → `wipe_reveal` loop)

### Scaling by Player Count

| Players | Lives | Alien Speed | Grid |
|---------|-------|-------------|------|
| 1 (solo) | 3 | 1.0× | 7×5 → 9×5 → 11×5 |
| 2 | 4 each | 1.25× | 11×5 |
| 3 | 5 each | 1.5× | 11×5 |
| 4 | 5 each | 1.75× | 11×6 |

### Difficulty by wave

Waves 1–3 stay calm. From wave 4 a fleet quickens as it thins (`fleetRush` in `shared/chapter.ts`), wave 6 is a rest and wave 8 is the peak. Each later chapter of eight waves is harder, up to the fourth. Tension must not start before wave 4. At every flagship a skilled bot must lose fewer ships than it owns. Tune the `arc` of `DEFAULT_DIFFICULTY` with the simulator, not by feel: see `specs/difficulty-tuning-spec.md` §8.

### WebSocket Protocol

- Client sends: `join`, `ready`, `unready`, `start_solo`, `forfeit`, `pause` (solo only), `input` (held keys), `move` (discrete), `shoot`, `ping`
- Server sends: `sync` (full state), `event` (game events), `error`, `pong`

### OpenTUI Patterns

- `useKeyboard` for input handling
- `<box>` with flexbox layout (Yoga)
- `position="absolute"` for game entity positioning
- `<text color="...">` for styled output

### Web Frontend

- **Rendering**: HTML Canvas (120×36 grid → 960×576px at 8×16px per cell)
- **Responsive scaling**: Canvas scales to viewport preserving 5:3 aspect ratio
- **Sharpness**: Classic is painted on its 960×576 grid, then `renderer/classicScreen.ts` shows it at the window's exact size with scan lines in screen pixels, so its pixels stay even. Cel is painted at up to three times the grid (`GameScreen.tsx`)
- **Mobile**: Viewports <600px show "Play on desktop" message (touch controls Phase 3)
- **Game feel**: `shared/feel.ts` holds the numbers (shot buffer, instant shot, kill streak, shake). The hit area is `HITBOX`. A new trick needs an entry in `web/src/workshop/game/tricks.ts`, so the workshop's Feel room can show it with and without. Quick kills play a quiet line that follows the music (`web/src/adapters/killLine.ts`). It holds the chords and tune of `art/cel/music.py`, so change both together. `STREAK_LEVEL` keeps it only just noticeable. `workshop/game/bells.ts` plays it louder, in the workshop only
- **Workshop page**: `web/workshop.html` + `web/src/workshop/`, served at `/workshop`. Add new sounds to `sounds.ts`, art to `graphics.ts`, screens to `game/screens.ts` and wording to `words.ts`. Everything on it needs a name that links to it: use `<Name id>` in a room, and `game/parts.ts` for things inside a match or a screen. A link is to an element of the game, never to a moment of a match: give a part the `of` id and the exact name of its entry in `graphics.ts`, and it opens in the Sprites room (`aside` puts the name in the margin, joined by a line from `leaders.ts`). `game/terminalParts.ts` finds the same names in the text of the terminal's pictures. An effect needs a `pose`, the frame it waits on in the sheet until someone points at it. An id is part of a link someone may have kept, so don't change one lightly. The large Cel drawings on the sheet are `art/cel/actors-large.webp`: write them, and the game's own `actors-double.webp`, again with `node art/cel/actors.cjs --large` and `--double` after changing the art. After changing `DEFAULT_DIFFICULTY`, run `cd web && bun run measure:waves`. After changing a terminal screen, run `bun run capture:terminal` there
- **URL routing**: `/` (launch), `/room/:code` (join), `/solo` (solo), `/?matchmake=true`
- **Input**: Browser KeyboardEvent → WebInputAdapter → heldKeys tracker → server
- **Audio**: Web Audio API (user-gesture-gated AudioContext). Classic's recording keeps 140 beats a minute, and `musicPlayhead` is the clock that its synth bass, drums and arpeggio follow
- **Canvas renderer**: Pure `buildDrawCommands()` function → `executeDrawCommands()` side effect
- **Tab handling**: `visibilitychange` and `blur` release all held keys
- **Canvases**: do not reuse one scratch canvas for several tiles in the same pass. WebKit (Safari) reads it late, and paints the last tile for all of them
- **Testing**: vitest (unit/property/contract), Playwright (E2E)
- **Deploy**: Single Cloudflare Worker with Static Assets binding (same-origin API + frontend)

### Observability

Use **wide events** pattern: emit one context-rich JSON log per request, not scattered console.logs. Every log must include `roomId`, `requestId`, and deployment metadata (`version`, `commitHash`, `region`). See spec for full logging schema.
