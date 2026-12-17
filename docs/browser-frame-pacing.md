# Frame pacing in Vaders

The server advances the shared game on a 33 ms tick, about 30 times a second.
Movement, hit tests, cooldowns and wave timing follow that tick. Drawing a frame
doesn't advance the game or send an extra packet.

## Browser and terminal

- The browser runs one animation loop while the board is visible. At 60 Hz it
  has 16.7 ms to deliver a frame. Faster displays can show more samples.
- A press or reversal predicts one step immediately. During confirmed steady
  steering, the browser draws intermediate positions. Prediction stops at one
  step ahead of the latest server position, even if a packet is late.
- OpenTUI targets 30 FPS with up to 60 FPS for on-demand redraws. The terminal
  samples the completed step for the local ship. Its existing interpolation
  handles remote ships and shots before rounding to terminal cells. Both clients
  can play in the same room at different refresh rates.

## When rendering gets expensive

Cel starts at up to twice the logical canvas dimensions. Below 46 FPS for a
second of play, it reduces resolution by half a scale unit. Below 32 FPS it
goes straight to 960 × 576. Classic always uses 960 × 576. CSS size, touch
controls and hitboxes stay fixed.

At that base resolution, two consecutive seconds below 40 FPS switch either
style to a 30 FPS target. Each paint samples the latest state. Input, sound
and the network keep running between paints. The loop measures every display
callback, including skipped paints. Five consecutive seconds at 57 callbacks
per second or more restore full cadence. Each further five stable seconds
restores a quarter-step of resolution, up to the requested scale.
Wave transitions, long pauses and scale changes reset the cadence measurement.

## Why 30 as the fallback

On a 60 Hz display, 30 FPS gives each frame two refreshes. A 45 FPS target
mixes one and two refreshes, so motion looks uneven even when the average
is exactly 45. A permanent 30 FPS cap also doubles the normal wait between
paints, from 16.7 to 33.3 ms.

These figures came from a separate cap experiment with two players in wave 5
on headless Chromium 156 at 1440 × 900. Each target ran twice in reversed
order, with about 4.4 seconds sampled per run after warm-up. The stressed
case used 2× pixel density and 4× CPU slowdown. The test forced each target
on the same Cel build with adaptive resolution enabled. It measured draw
intervals, including the effect of lowering resolution at the lower caps.

| Target | Normal FPS | Stressed FPS | Stressed 95th percentile | Stressed intervals over 42 ms |
| --- | ---: | ---: | ---: | ---: |
| Display refresh (60 Hz) | 60.0 | 34.6 | 50.0 ms | 27 of 302 |
| 45 FPS | 44.8 | 33.9 | 50.0 ms | 30 of 297 |
| 30 FPS | 30.0 | 29.7 | 33.5 ms | 11 of 259 |

## Measure the current renderer

Build the browser from the repository root and start a local production preview.

```sh
bun run build:web
cd web
bun run preview --host 127.0.0.1 --port 4173 --strictPort
```

In another shell, run the following from the repository root with Playwright Chromium installed.

```sh
cd web
PLAYWRIGHT_BASE_URL=http://127.0.0.1:4173 VADERS_PROFILE=1 npx playwright test frame-pacing.spec.ts --project=chromium --workers=1 --reporter=list
```

The opt-in benchmark sends the same seeded server snapshots to both styles,
including packed co-op updates. It warms up for 18 ticks and times about
five seconds of game canvas paints. Intervals over 25 ms indicate a missed
refresh at 60 Hz. At 30 FPS, use the count over 42 ms instead. Compare runs
on the same device with other load held steady. These timings cannot measure
panel presentation, physical input latency or real network conditions.
