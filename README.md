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

Open the site or a room link in either orientation. You can enter a name, join
by code, create a room or use matchmaking in portrait. **Ready**, **Solo Game**
and **Play Again** wait for a landscape window of at least 600 × 260 CSS pixels.

Tap or hold an arrow to move. Slide your thumb across the arrows to reverse
without lifting. Tap **Fire** for a shot or hold it to repeat while steering.
Rotating to portrait releases the controls and keeps your seat. The match keeps
running during rotation, in the menu and while the tab is in the background.
**Menu** lets you adjust sound and music, leave your seat or forfeit for everyone.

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
| Space | Shoot. Hold it to keep firing | both |
| Enter | Ready up / Select | both |
| Escape | Back / Cancel | both |
| M | Toggle sound effects | both |
| N | Toggle music | both |
| X | Forfeit in solo or open the co-op confirmation | both |
| R | Play again in solo or toggle your co-op rematch vote on results | both |
| P | Pause a solo game | both |
| S | Start solo game (in lobby) | TUI |
| ? | Controls | both |
| Q | Quit | TUI |

When you press both arrows, the newest one wins. A key you hold still works after your
ship returns and in the next wave. Some terminals report a key press but not its release.
There, firing follows the key's own repeat, and `bun run vaders -- --check` tells you which kind you have.

A solo game pauses by itself when you leave the window or lose the connection. A team
game can't pause, because the others are still playing.

Your best solo and team scores are kept on your own device. The results screen says
what cost you your ships, and how to avoid it next time.

## Game modes

- **Solo** — 3 lives, centred opening formation
- **Co-op** (2–4 players) — 5 lives each (4 with two players), larger grid, faster aliens, per-player slot colours

### Solo waves and multiplayer

Solo games start with seven centred columns of five aliens. Wave 2 adds a
column on each side for nine columns. Wave 3 introduces the full eleven.

The first three waves are calm. From wave 4 a fleet marches and fires faster as
it thins. The browser's music and the terminal's marching beat follow it. Wave 6 is a bonus round and wave 8 is
the flagship. Shelters are then rebuilt, and each later set of eight waves is
harder, up to the fourth.

Co-op games start at full width. Bigger crews face more fire, more frequent
raids and a tougher flagship. The room and simulator use the final roster to
distribute ships.

### The first chapter

| Wave | Encounter | How to play |
| --- | --- | --- |
| 1 | First Contact | Move, shoot and use cover. Your shots can damage your own barriers. |
| 2 | Reinforcements | Find gaps between volleys as the formation grows. |
| 3 | The Invasion | Clear an entire column to take one gun out of the fight. |
| 4 | The Breakaway | A warning marks the diver. Brackets above your ship show where it will land. Move your whole ship clear or shoot the diver. |
| 5 | Hunting Season | Hunters track you until the brackets appear. Slip between the hunter and its escorts. Watch for splitters that break into two attackers. Destroy the commander to interrupt the raid and silence the formation for three seconds. |
| 6 | The Gauntlet | Shoot the weaving targets for 50 points each. They never fire or escape. |
| 7 | Abduction | Before the five marks in the beam run out, steer your ship’s centre clear or shoot the captor. |
| 8 | The Flagship | Take out the escorts and all five hull sections. The marks below each section count hits left. Down arrows show which guns are about to fire. The core fires faster as the wings fall. |

Wave 9 starts the sequence again at full width. Lives, score and barrier damage
carry over. Browser and terminal players use the same controls throughout.

The browser starts with [Cel](art/cel/README.md). It pairs inked ships and
painted skies with an original score. In co-op, each pilot has a kill count
and hearts. The team shares the points. A white rim marks your HUD badge,
and a white chevron marks your ship.

Select **Art** on the launch screen to switch to **Classic**. The first three
waves then use the original pixel art. The divers in Wave 4 introduce the
[Blender models](art/fleet/README.md). More ships change each wave until
the flagship arrives in Wave 8. Classic also restores the previous music and
sound effects. Your browser remembers the choice.

Cel, Classic and terminal players can join the same room. The terminal keeps
its Braille and ASCII sprites. All three share the same hitboxes, formation
timing and attack warnings. [Browser frame pacing](docs/browser-frame-pacing.md)
explains how to compare Cel and Classic on the same device.

- **Rescue** — Shoot the alien carrying your teammate within ten seconds. The
  rescued ship descends with its lives intact and gets a brief shield on landing.
  A timeout or capture with nobody left to help costs one life, including in solo.
- **Last stand** — When your teammates are out of lives, clear the wave to
  bring each of them back with one life. You keep your remaining lives.
  Respawning and disconnected teammates do not count as eliminated.
- **Interception** — Destroy a diver on its final approach to a teammate to earn
  50 bonus points. Look for the named save during play and personal highlights
  on the results screen.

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

### Difficulty and rematches

The simulator defaults to `ship-v7`. Use `--configs ship-v6,ship-v7` to
compare the previous and current curves with the same bots. Live
overrides must leave space for a move in both directions.

Choose **Leave** to exit individually. To end a team game, press **X** and
confirm (**Y** in the terminal). The team keeps playing during the prompt.
On results, vote for a rematch or withdraw your vote. Once all remaining
players agree, the same room reopens with the same names and colours.
Ready up again when everyone is set.

A **perfect wave** costs the team no lives. A **last-player save** means the
only surviving ship landed the final alien hit. Team accuracy counts actual
shots that hit aliens or UFOs. These awards do not change your score.

An unexpected disconnect reserves a seat during play or co-op results for up
to 80 seconds. Teammates see the countdown. Leaving releases the seat.
Room checkpoints every 15 ticks bound normal mid-wave rollback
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

### Workshop: review one part at a time

Run `cd web && npx vite` and open `http://localhost:5173/workshop.html`. The deployed
game serves the same page at `/workshop`. No server is needed. It has a room for each
part of the game:

| Room | What is in it |
|---|---|
| Sprites | A sprite sheet of every ship, alien, shot, effect, title and sky, in the Cel, Classic and terminal styles. Each one opens beside the sheet with its frames, its size and its sounds, and has a link |
| Play | Any wave in the real game, with an autopilot, slow motion, lag, hit boxes, single attacks on demand, and frame and data rates |
| Feel | Nine small things that make the controls and hits feel right. Each runs in two games side by side, one with it and one without. Fly both at once, slow them down, and change the numbers |
| Screens | Every menu, lobby, notice, big moment, result and error, in all three styles, on a desktop or a phone |
| Sounds | Every effect and tune, and how loud each effect is beside the music |
| Words | Everything the game says, with the browser and terminal wording side by side |
| Difficulty | Ships lost in each wave, measured with bots, and what makes a wave hard |
| Rules | Timings, points, keys, and what changes with the number of players |
| Colours | Contrast, and which colours a colour-blind player would confuse |

The page uses the game's own code, so it can't fall behind. Tests fail when a new sound
or alien has no entry in `web/src/workshop/`, or when a listed line of text changes. After
you change `DEFAULT_DIFFICULTY`, run `cd web && bun run measure:waves` (about ten minutes)
to measure the waves again. A test reminds you. After you change a terminal screen, run
`cd web && bun run capture:terminal` to take its picture again. No test can tell that the
picture is old. The address of a room holds what you set up there, so you can share it.

### Cross-frontend multiplayer test

Run the mixed-room check with Bun and Playwright Chromium installed.
It starts a local worker, seats Cel, Classic and OpenTUI together, then checks
movement, shooting, a terminal kill, reconnection, results and a rematch vote.

```bash
cd web
npx playwright test cross-play.spec.ts --project=chromium
VADERS_ASCII=1 npx playwright test cross-play.spec.ts --project=chromium
```

To play the same setup manually, start a local worker and the web dev server,
create a room in the browser, then join from the terminal with that room code.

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

Runs `vite build → wrangler deploy → verify-deploy-coherence`. The last step waits up to 90 seconds for the new commit to go live, and fails if it never settles or if the web bundle and Worker `/health` report different commit hashes (see `scripts/verify-deploy-coherence.mjs`).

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
