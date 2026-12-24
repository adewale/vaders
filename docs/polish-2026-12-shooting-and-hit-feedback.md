# Shots don't get eaten, the "pew" tells the truth, and hits land on both frontends

A polish pass made with the `game-polish` skill (Polish mode), aimed at the core verb (shoot) and at getting hit. Design intent was respected throughout: damage feedback was deliberately toned down earlier after co-op players found it jarring, so the new terminal effect is short and border-only, and every shake has a reduce-motion path.

## Changes

- **Input buffering (shots)**: a press during the last 4 ticks (about 133 ms) of the 200 ms cooldown is queued and fires on the tick the cooldown ends. Before, it was silently dropped, which reads as "I pressed it and nothing happened". At most one press is queued. A queued shot is discarded on death or if it goes stale. The maximum fire rate is unchanged. `FEEL.shotBufferTicks = 4` (`shared/feel.ts`), with the queue step in `worker/src/game/reducer.ts:275` (`shootReducer`) and `:787` (tick step 6b). `Player.shotQueuedTick` is a new optional field.
- **Honest shoot sound (client-side prediction, presentation only)**: both clients used to play "pew" on every press, including the presses the server dropped. A shared shot gate now mirrors the server rule in wall-clock time. The sound plays now, plays when a buffered shot actually fires, or doesn't play. It is also silent during countdown and while dead, when the server ignores shots. Every press is still sent to the server. Code: `decideShot` and `canLocalPlayerShoot` (`client-core/src/input/shotGate.ts:50`, `:101`), wired in `web/src/App.tsx:389` and `client/src/App.tsx:311`.
- **Terminal damage feedback (screen shake and impact flash)**: the TUI had no local hit feedback (the web had a shake and a red flash). When *your* ship loses a life, the playfield now nudges one column for 4 ticks and its border turns red for 6 ticks. A teammate's hit doesn't trigger it in co-op. `TUI_DAMAGE_SHAKE_PATTERN = [1, -1, 1, -1]` and `TUI_DAMAGE_FLASH_TICKS = 6` (`client/src/hooks/useDamageFeedback.ts:23`). The web and the TUI now share one detector, `detectLocalDamage` (`client-core/src/effects/damageFeedback.ts:16`).
- **Reduce motion**:
  - The web follows `prefers-reduced-motion` live (`web/src/components/GameScreen.tsx:53`, `setReduceMotion` at `web/src/renderer/canvasRenderer.ts:210`).
  - The terminal takes `--reduce-motion` or `VADERS_REDUCE_MOTION=1`.
  - Shake is switched off. The flash stays, because it is the damage signal and is short and low-contrast.
  - Code: `motionScale` (`client-core/src/effects/damageFeedback.ts:35`).
- **Randomized variation (audio)**: `shoot` and `alien_killed` get ±4% pitch per play (about ±0.7 semitones), applied to both the sample (`playbackRate`) and the synth layer, so rapid fire stops sounding like one clip on loop. Infrequent cues (countdown, menu, game over) stay fixed. The random source is injectable and separate from the game's seeded PRNG. `PITCH_VARIATION` (`web/src/adapters/WebAudioAdapter.ts:63`).
- **Attack ramp (audio)**: synthesized beeps used to start at full gain, which clicks. They now ramp up over 4 ms. `BEEP_ATTACK_S = 0.004` (`web/src/adapters/WebAudioAdapter.ts:73`).

## Tuning

| Constant | Value | Raise it if | Lower it if |
|---|---|---|---|
| `FEEL.shotBufferTicks` | 4 (≈133 ms) | Players still report eaten shots | Mashing feels too strong. `0` turns buffering off entirely |
| `TUI_DAMAGE_SHAKE_PATTERN` | `[1,-1,1,-1]` | Hits are missed in the terminal | It feels jarring in co-op. `[1,-1]` is the minimum |
| `TUI_DAMAGE_FLASH_TICKS` | 6 (≈200 ms) | The red border isn't noticed | It lingers. Keep it ≥ 3, or terminals may never draw it |
| `PITCH_VARIATION.shoot` / `.alien_killed` | 0.04 | It still sounds machine-gunned | Pitch wobble is noticeable as "out of tune" |
| `BEEP_ATTACK_S` | 0.004 | Clicks are still audible | Shots lose their snap (unlikely below 10 ms) |

## Checked

- **Measured** with a headless run of the real reducer: 50 seeded 10-second runs per rhythm, comparing the share of presses that become shots before and after buffering.

  | Pressing rhythm | Before | After |
  |---|---|---|
  | Steady 6–7 Hz (just faster than the cooldown) | 50.6% | 78.4% |
  | Fast mash 7–11 Hz | 49.9% | 58.5% |
  | Relaxed 4–5 Hz | 100% | 100% |

  A property test checks that the maximum fire rate is unchanged: shots stay at least one cooldown apart.
- **Measured** with a real OpenTUI headless render of `GameScreen`: on a hit the playfield border moves from column 0 to column 1, and with `VADERS_REDUCE_MOTION=1` it stays at column 0.
- **Tests**:
  - New: worker buffering tests, including a property test; shot-gate unit and property tests; damage-detector and reduce-motion tests; TUI frame tests; web wiring tests for dropped, queued and not-playing shots; a renderer reduce-motion test; and audio variation and attack tests.
  - Suite totals: client 764, worker 569, shared 259, client-core 372 and web 658, all passing.
  - The repo typecheck passes. Lint passes with 0 errors, and the warning count did not rise (600 now, 606 on a clean checkout).
- **Not verified**:
  - Feel, which needs hands on keys.
  - Whether the shot-gate prediction is off at the edges on a laggy connection. The worst case is one mistimed or missing "pew"; gameplay is unaffected.
  - The real-browser `prefers-reduced-motion` toggle, which was tested only through the renderer API.
  - Whether the terminal shake overflows by one column when the terminal is exactly 120 wide. It looked clean in the headless render.

## Playtest

- [ ] Mash SPACE at your natural speed against a full wave. Every press that should land fires, and no "pew" plays without a bullet.
- [ ] Tap SPACE twice quickly (under 70 ms apart). One shot and one sound, not two sounds.
- [ ] In the TUI, take a hit. The playfield twitches once and the border flashes red. In 2P co-op, your teammate's hit does nothing on your screen.
- [ ] Run `bun run vaders -- --reduce-motion`, or turn on "Reduce motion" in your OS for the web, and take a hit. You see a flash with no shake.
- [ ] Clear a wave with rapid fire on the web. Kills sound alive rather than identical, and nothing sounds out of tune.

## Design recommendations (not implemented)

- **Buffering makes mashing a little stronger.** At a 6–7 Hz rhythm, about 55% more presses become shots, although the cap is the same. That is the point of the fix (those presses were being eaten), but if waves now feel easier, lower `FEEL.shotBufferTicks` to 2 rather than reverting.
- **Teammate shots are silent on the web.** `detectAudioTriggers` derives no `shoot` trigger from new bullets. Adding a quiet, panned teammate "pew" would make co-op feel more populated. This is a sound-design call: four players at full volume would be noisy, so use voice limiting.
- **Other motion has no reduce-motion path yet.** Whether the starfield parallax, confetti, wave-border animation and entrance swoop should calm down under reduce-motion is the designer's call. They aren't harmful the way shake is.
