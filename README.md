# Vaders

Multiplayer Space Invaders clone (1–4 players) built with OpenTUI and Cloudflare Durable Objects. **Play in your terminal or your browser** — one authoritative server, two frontends, same game.

![Version: 1.2.0](https://img.shields.io/badge/version-1.2.0-blue)
![Terminal Size: 120x36](https://img.shields.io/badge/terminal-120x36-blue)
![License: MIT](https://img.shields.io/badge/license-MIT-green)

<p align="center">
  <img src="docs/launch-screen.png" alt="Vaders launch screen" width="480">
  <img src="docs/gameplay.png" alt="Vaders gameplay" width="480">
</p>

<details>
<summary>Spritesheet (all game graphics)</summary>
<img src="docs/spritesheet.png" alt="Vaders spritesheet" width="720">
</details>

## Play now

### In your browser — zero install

👉 **<https://vaders.adewale-883.workers.dev>**

Create a room and share the link. Desktop, phone and terminal players can play together.

### On a phone or tablet

Open the site or a room link in landscape. On touch-first devices the board
sits between the direction buttons and **Fire**. Hold a direction with one thumb
and tap or hold **Fire** with the other. **Menu** has sound, music, leave and
forfeit controls. Leaving exits your seat. Forfeiting ends the game for everyone.

The game needs at least 600 × 260 CSS pixels of browser space. Rotating to
portrait releases the controls and keeps the room open. Matches continue
during rotation, while the menu is open and while the tab is in the background.

### In your terminal

```bash
bun install
bun run vaders
```

Requires [Bun](https://bun.sh) 1.4.2 or newer, a terminal at least 120×36, and macOS (`afplay`) or Linux (`aplay`) for audio. The nested compatible security overrides use lockfile v3, which older Bun releases cannot read.

### Browser support

The web build targets **modern evergreen browsers**: the latest two major releases of Chrome, Firefox, Safari, and Edge. It uses ES2022, HTML5 Canvas, Web Audio API, WebSockets, and `crypto.randomUUID`. Older browsers are not supported.

Touch controls use Pointer Events and require a coarse primary pointer with no hover.
Desktop and mouse-first hybrid devices retain keyboard controls. The mobile
browser checks cover emulated touch in Chromium, WebKit and Firefox. Physical
iOS and Android devices still need hands-on verification.

### Cross-frontend coop

TUI and browser players can share the same room. The server is authoritative at 30 Hz and both frontends render the same game state.

## Controls

| Key | Action | Frontend |
|---|---|---|
| ← → | Move | both |
| Space | Shoot | both |
| Enter | Ready up / Select | both |
| Escape | Back / Cancel | both |
| M | Toggle sound effects | both |
| N | Toggle music | both |
| X | Forfeit (during gameplay) | both |
| S | Start solo game (in lobby) | TUI |
| ? | Controls cheatsheet | Web |
| Q | Quit | TUI |

## Game modes

- **Solo** — 3 lives, standard alien grid
- **Co-op** (2–4 players) — 5 lives each, larger grid, faster aliens, per-player slot colours

## Architecture

Five-package Bun workspace, enforced by CI:

```
shared/        Types, WebSocket protocol, collision, TUI-compat contract
client-core/   Platform-agnostic: animation, connection, input, audio triggers, sprites
client/        Bun + OpenTUI React TUI frontend
web/           Browser React + HTML5 Canvas frontend (Vite, Vitest, Playwright)
worker/        Cloudflare Worker + Durable Object authoritative 30 Hz game server
```

`client-core/` may not import `@opentui/*`, `bun:*`, or `node:*` — a CI grep check enforces the rule. Each frontend plugs in platform adapters (`InputAdapter`, `AudioAdapter`, `FrameScheduler`, `VisualConfig`).

## Development

### Verification

Run `bun install --frozen-lockfile` and `bun run check:all` from the repository root.
This generates build metadata, lints, type-checks every workspace with a TypeScript
project, runs all unit suites and the difficulty report checks, then builds both clients.
For browser tests, run `cd web`, `npx playwright install chromium`, then
`CI=1 npx playwright test --project=chromium` with ports 5173 and 8787 free.
CI mode skips the platform-specific visual snapshots.

### Multiplayer behavior

The default `ship-v2` uses 11 columns. The simulator accepts the original
`ship-v1` by name for comparison. Live overrides must leave space for a move in
both directions. Room and simulator use the final roster to distribute ships.

An unexpected disconnect reserves an active seat for up to 80 seconds. A clean
exit releases it. Room checkpoints every 15 ticks bound normal mid-wave rollback
to 14 ticks (under half a second). Match transitions and disconnects also save
state. If the last player and alien die together, the team keeps its points and
loses on the current wave.

Both clients request compact ticks. The server sends full settings on join,
rejoin, match start, every 300 ticks and at game over. Older clients always
receive full state. The four-player regression test checks a 1.5 MB budget for
30 opening ticks across four compact clients, before transport compression.

### Running locally

```bash
bun run vaders                     # TUI, connects to the deployed server
bun run vaders -- --local          # TUI, connects to a local worker
bun run vaders -- --check          # System diagnostics
bun run dev:worker                 # Worker only
bun run dev:client                 # TUI only
cd web && npx vite                 # Web dev server on localhost:5173
```

### Cross-frontend multiplayer test

Start a local worker, start the web dev server against it, then join from the TUI:

```bash
# Terminal 1 — worker
cd worker && npx wrangler dev --port 8787

# Terminal 2 — web
cd web && VITE_SERVER_URL=http://localhost:8787 npx vite --port 5173

# Terminal 3 — TUI joins the room created in the browser
VADERS_SERVER=http://localhost:8787 bun run vaders -- --room ABC123
```

### Deploy

```bash
bun run deploy
```

Runs `vite build → wrangler deploy → verify-deploy-coherence`. The coherence check fails fast if the web bundle and Worker `/health` report different commit hashes (see `scripts/verify-deploy-coherence.mjs`).

## Further reading

- `CLAUDE.md` — architecture overview and coding conventions
- `specs/vaders-spec.md` — full game design spec
- `specs/web-frontend-spec.md` — multi-frontend refactor spec
- `Lessons_learned.md` — what went right, what went wrong, and what we'd do differently
- `CHANGELOG.md` — release notes

## Credits

- Background music: [HydroGene](https://opengameart.org/content/8-bit-epic-space-shooter-music) (CC0)

## License

MIT (see the `license` field in `package.json`).
