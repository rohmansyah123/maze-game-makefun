# Lantern Tide

[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/rohmansyah123/maze-game-makefun/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/rohmansyah123/maze-game-makefun/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)

A flooded stone maze, one lantern, three brass keys.

You carry a lantern through a drowned labyrinth. Its light pushes back the fog and fills in
the map on the right as you explore. The tide rises and falls on a cycle: blue low ground
floods at high tide and cuts routes off, so crossings have to be timed and high ground is
worth the detour. Gather the three brass keys scattered through each maze, dodge the violet
wisps that patrol the halls (their touch snuffs your lantern and sends you back to the start,
+10 seconds), grab tide crystals for bonus points, and reach the glowing gate. Three mazes —
The Shallows, The Drowned Halls, The Deep Gate — each larger, with more wisps and a faster
tide. Every run is timed and step-counted, and scored on speed, steps, and crystals.

## How to play

- **WASD / arrow keys** — walk
- **Click / tap a tile** — the lantern finds a dry path there (it replans if the tide moves)
- **R** — restart the level · **P / Esc** — pause · **M** — mute
- **Enter / click** — start, next level, play again

The gate's beacon glows through the fog and its marker is always on the minimap; keys and
wisps appear on the map once you have explored their tiles. Watch the tide gauge: when it
rises, low blue tiles go under water and cannot be entered until it falls again.

## Run it

No build step, no dependencies, no network: the game is plain static files under `game/`.

```sh
node serve.ts          # serves game/ on http://localhost:8080
```

Then open <http://localhost:8080> in desktop Chrome. Any static file server pointed at
`game/` works just as well.

To produce the make.fun hand-in bundle (copies `game/` and `screenshots/` and writes
`dossier.json`):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Screenshots are staged from real gameplay states with `?shot=cover|play|tide|win&seed=7`
(see `shots.json`); all art and sound are procedural — canvas-drawn stone, water, and
lantern light, plus a WebAudio pad, footsteps, keys, and gate. No external assets.

## License

MIT — see [LICENSE](LICENSE).
