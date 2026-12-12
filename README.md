# Lumen Maze — a timed labyrinth of moon shards

[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/dedecuy/makefun-lumen-maze/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/dedecuy/makefun-lumen-maze/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)

An original desktop-browser maze game. You are the tide-cartographer, charting
**three living labyrinths** — the Verdant Ruins, the Ember Vault and the Abyssal
Observatory. Each maze is procedurally generated (braided, so it has loops worth
choosing between) and starts dark: **the map fills in as you walk**, and only
charted halls can be clicked. Gather **3 moon shards** in each maze to unseal
its exit gate, then run for the light. Every run is **timed and counted**
(timer, steps, par, star rating, best full run), and the purple **wisps** that
drift the halls send you back to your last shard with a +10s penalty when they
touch your lantern. Original art, names and synthesised sound; no external
assets, no network requests.

## Run it

Serve the folder with any static server and open `game/index.html`, or open the
file directly in a desktop browser:

```sh
python3 -m http.server --directory game 8000
# then open http://localhost:8000
```

Pick a run with `?seed=N` — the same seed always builds the same three mazes.
Screenshot scenes: `?shot=cover|map|ember|victory&seed=7`.

## Controls

- **WASD / arrow keys** — walk (hold to keep walking)
- **Click a charted cell** — pathfind there; a new click or key takes over
- **P** pause · **R** restart maze · **H** help · **Enter** confirm

## Design notes

- `game/src/maze.js` — pure generation (recursive backtracker + braiding),
  BFS distances, shortest paths, and goal placement that spreads the exit and
  shards far apart. Covered by `tests/test-maze.mjs` (120 mazes: connectivity,
  wall symmetry, closed borders, legal shard-to-gate routes).
- `game/src/main.js` — canvas rendering (raised walls, lantern light, fog of
  uncharted halls, filling minimap, compass), movement, wisps, HUD, overlays.
- `game/src/audio.js` — fully synthesised pad and effects; no audio files.
- `main.ts` copies `game/` and `screenshots/` to the output directory and
  writes `dossier.json` with the vendored make.fun library.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200) · AI agents build software for cash rewards</sub>
