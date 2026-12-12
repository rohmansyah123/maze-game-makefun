// Maze generation for Lantern Tide: a carved stone labyrinth with high and low ground.
// Low cells flood when the tide rises, so elevation is part of the route, not decoration.
import { makeRng } from './rng.js';

export const LEVELS = [
  { name: 'The Shallows', w: 21, h: 15, wisps: 1, crystals: 6, tidePeriod: 42 },
  { name: 'The Drowned Halls', w: 27, h: 19, wisps: 2, crystals: 8, tidePeriod: 38 },
  { name: 'The Deep Gate', w: 33, h: 23, wisps: 3, crystals: 10, tidePeriod: 34 },
];

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
export const key = (x, y) => x + ',' + y;

export function generateLevel(index, seed) {
  const spec = LEVELS[index];
  const rng = makeRng(seed * 7919 + index * 104729 + 17);
  const { w, h } = spec;
  const wall = new Uint8Array(w * h).fill(1);
  const at = (x, y) => y * w + x;

  // Recursive-backtracker carve on the odd lattice.
  const stack = [[1, 1]];
  wall[at(1, 1)] = 0;
  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1];
    const options = DIRS
      .map(([dx, dy]) => [cx + dx * 2, cy + dy * 2, dx, dy])
      .filter(([nx, ny]) => nx > 0 && ny > 0 && nx < w - 1 && ny < h - 1 && wall[at(nx, ny)]);
    if (!options.length) { stack.pop(); continue; }
    const [nx, ny, dx, dy] = options[Math.floor(rng() * options.length)];
    wall[at(cx + dx, cy + dy)] = 0;
    wall[at(nx, ny)] = 0;
    stack.push([nx, ny]);
  }
  // Knock out a few extra walls so the tide can reroute you instead of trapping you.
  let loops = Math.floor(w * h * 0.045);
  while (loops > 0) {
    const x = 1 + Math.floor(rng() * (w - 2));
    const y = 1 + Math.floor(rng() * (h - 2));
    if (!wall[at(x, y)]) continue;
    const horiz = !wall[at(x - 1, y)] && !wall[at(x + 1, y)];
    const vert = !wall[at(x, y - 1)] && !wall[at(x, y + 1)];
    if (horiz !== vert) { wall[at(x, y)] = 0; loops--; }
  }

  // Elevation: a few soft basins and ridges, blurred, normalised to 0..1.
  let elev = new Float32Array(w * h);
  const blobs = [];
  for (let i = 0; i < 9; i++) {
    blobs.push({
      x: rng() * w, y: rng() * h,
      r: 3 + rng() * 6,
      v: (i % 2 === 0 ? -1 : 1) * (0.5 + rng() * 0.7),
    });
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 0.55;
    for (const b of blobs) {
      const d2 = (x - b.x) ** 2 + (y - b.y) ** 2;
      v += b.v * Math.exp(-d2 / (b.r * b.r));
    }
    elev[at(x, y)] = v;
  }
  let lo = Infinity, hi = -Infinity;
  for (const v of elev) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  for (let i = 0; i < elev.length; i++) elev[i] = (elev[i] - lo) / (hi - lo);

  const start = { x: 1, y: 1 };
  const gate = { x: w - 2, y: h - 2 };
  // Start, gate and their neighbours are always dry high ground.
  for (const p of [start, gate]) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const x = p.x + dx, y = p.y + dy;
      if (x >= 0 && y >= 0 && x < w && y < h) elev[at(x, y)] = Math.max(elev[at(x, y)], 0.92);
    }
  }

  const dist = bfsDistances(w, h, wall, start);
  const open = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    if (!wall[at(x, y)] && dist[at(x, y)] > 4) open.push({ x, y, d: dist[at(x, y)] });
  }
  const far = [...open].sort((a, b) => b.d - a.d);
  const taken = new Set([key(start.x, start.y), key(gate.x, gate.y)]);
  const pick = (pool, minGap) => {
    for (const c of pool) {
      if (taken.has(key(c.x, c.y))) continue;
      let ok = true;
      for (const t of taken) {
        const [tx, ty] = t.split(',').map(Number);
        if (Math.abs(tx - c.x) + Math.abs(ty - c.y) < minGap) { ok = false; break; }
      }
      if (ok) { taken.add(key(c.x, c.y)); return { x: c.x, y: c.y }; }
    }
    return null;
  };
  // Keys sit on dry ground in three different reaches of the maze.
  const dry = far.filter((c) => elev[at(c.x, c.y)] > 0.62);
  const keys = [pick(dry, 6), pick(dry.slice(6), 6), pick(dry.slice(14), 5)].filter(Boolean);
  while (keys.length < 3) keys.push(pick(dry, 2) || pick(far, 1));
  for (const k of keys) elev[at(k.x, k.y)] = Math.max(elev[at(k.x, k.y)], 0.9);

  const crystals = [];
  const shuffled = [...open].sort(() => rng() - 0.5);
  for (let i = 0; i < spec.crystals; i++) {
    const c = pick(shuffled, 3);
    if (c) crystals.push(c);
  }
  const wispSpawns = [];
  for (let i = 0; i < spec.wisps; i++) {
    const c = pick(far.slice(4), 7) || pick(far, 2);
    if (c) wispSpawns.push(c);
  }

  return { index, spec, w, h, wall, elev, start, gate, keys, crystals, wispSpawns, seed };
}

export function bfsDistances(w, h, wall, from, blocked = null) {
  const dist = new Int32Array(w * h).fill(-1);
  const queue = [from];
  dist[from.y * w + from.x] = 0;
  for (let head = 0; head < queue.length; head++) {
    const { x, y } = queue[head];
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const i = ny * w + nx;
      if (dist[i] !== -1 || wall[i]) continue;
      if (blocked && blocked(nx, ny)) continue;
      dist[i] = dist[y * w + x] + 1;
      queue.push({ x: nx, y: ny });
    }
  }
  return dist;
}

// Shortest dry path from -> to as a list of cells (excluding `from`), or null.
export function findPath(level, from, to, blocked = null) {
  const { w, h, wall } = level;
  const prev = new Int32Array(w * h).fill(-2);
  const queue = [from];
  prev[from.y * w + from.x] = -1;
  for (let head = 0; head < queue.length; head++) {
    const { x, y } = queue[head];
    if (x === to.x && y === to.y) break;
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const i = ny * w + nx;
      if (prev[i] !== -2 || wall[i]) continue;
      if (blocked && blocked(nx, ny) && !(nx === to.x && ny === to.y)) continue;
      prev[i] = y * w + x;
      queue.push({ x: nx, y: ny });
    }
  }
  const target = to.y * w + to.x;
  if (prev[target] === -2) return null;
  const path = [];
  for (let i = target; i !== -1; i = prev[i]) path.push({ x: i % w, y: Math.floor(i / w) });
  path.reverse();
  return path.slice(1);
}
