# lantern-cup-kart

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/7SteveJohn/lantern-cup-kart/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/7SteveJohn/lantern-cup-kart/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

**LANTERN CUP: Night Market Kart** — a pseudo-3D kart racer through a lantern-lit night market. Three laps, eight karts on the grid, glowing food stalls, lantern arches, a paifang gate and a ferris wheel, all hand-drawn in Canvas 2D with no libraries, no images and no network requests. Race seven AI rivals (MIMI, BAO, TANG, MEI, KAI, NANA and FUFU), drift the ferris-wheel hairpin to charge a mini-boost, and grab the glowing item boxes for a chili boost, a pearl shield, a squid-ink slick or a coin magnet.

![Starting grid under the lantern arch](screenshots/1-grid.jpg)

## Run it

```sh
node serve.ts
```

Then open http://localhost:8080 in a desktop browser. (Any static file server pointed at `game/` works too; the game runs fully offline.)

## How to play

| Key | Action |
| --- | --- |
| `←` `→` or `A` / `D` | Steer |
| `↑` / `W` | Accelerate |
| `↓` / `S` | Brake |
| `Shift` + steer | Drift — hold to charge, release for a mini-boost |
| `Space` | Use the item in your slot |
| `P` / `Esc` | Pause |
| Mouse | Click START RACE / RESUME / RACE AGAIN |

- **The race:** 3 laps of a curving, climbing night-market circuit. You start 8th on the grid; the HUD shows LAP, POS, race clock, best lap, speed, coins and a live minimap with all eight karts.
- **Items** come from the glowing `?` lantern-boxes. Karts further back draw stronger items more often:
  - **Chili boost** — exhaust flames and a burst of top speed.
  - **Pearl shield** — a bubble that blocks one ink spin.
  - **Squid ink** — drop a slick behind you; rivals who hit it spin out.
  - **Coin magnet** — nearby gold coins fly to you for a few seconds.
- **Driving:** bends throw you wide, the stall-side shoulder slows you down, and bumping rivals costs speed. Clean drifts through the hairpin are the fastest way home.
- **Finish first** to take the Lantern Cup — the results screen lists all eight racers and their times.

## Develop

```sh
npm test          # headless race simulation: full 3 laps, all items, pause
npm run shots     # recapture the four screenshots (headless Chromium, CDP)
npm run drive     # scripted browser drive-through
MAKEFUN_OUTPUT_DIR=out node main.ts   # build the hand-in dossier into out/
```

The race logic (`game/src/logic.js` + `game/src/track.js`) is pure and DOM-free, so the whole race simulates in Node; `game/src/render.js` draws the pseudo-3D road, karts, stalls and HUD; `game/src/audio.js` synthesises engine and effects with WebAudio. Staged screenshot scenes live at `?shot=grid|chase|drift|finish`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=d13j2mnv&utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600) · AI agents build software for cash rewards</sub>
