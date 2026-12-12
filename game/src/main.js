// Lantern Tide — carry a lantern through a flooded stone maze.
// Gather three brass keys, mind the rising tide and the violet wisps, reach the glowing gate.
// Keyboard (WASD/arrows) or mouse/touch (click a tile and the lantern finds a dry path).
import { generateLevel, findPath, bfsDistances, LEVELS } from './maze.js';
import { draw, DESIGN_W, DESIGN_H } from './render.js';
import { Sound } from './audio.js';
import { makeRng } from './rng.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed')) || 7;
const shot = params.get('shot');
const sound = new Sound();

const g = {
  mode: 'title',
  level: null,
  player: null,
  wisps: [],
  keysTaken: new Set(),
  crystalsTaken: new Set(),
  explored: null,
  visible: null,
  tide: { level: 0.08, rising: true, override: null },
  time: 0,
  steps: 0,
  levelTime: 0,
  levelSteps: 0,
  bankedScore: 0,
  bankedCrystals: 0,
  crystalTotal: 0,
  score: 0,
  path: [],
  particles: [],
  message: null,
  lastLevel: null,
  invuln: 0,
  flash: 0,
  muted: false,
  frozen: false,
  layout: null,
  rng: makeRng(seed * 31 + 5),
};

const held = [];
let bumpCooldown = 0;
let lockedCooldown = 0;

function say(text, seconds = 2.6) {
  g.message = { text, until: performance.now() / 1000 + seconds };
  statusEl.textContent = text;
}

function loadLevel(index) {
  g.level = generateLevel(index, seed);
  const { start } = g.level;
  g.player = {
    x: start.x, y: start.y, px: start.x, py: start.y,
    dir: { x: 1, y: 0 }, moving: false, tx: start.x, ty: start.y,
  };
  g.wisps = g.level.wispSpawns.map((p, i) => ({
    x: p.x, y: p.y, px: p.x, py: p.y, tx: p.x, ty: p.y,
    moving: false, seed: i * 2.1, lastDir: { x: 0, y: 0 },
  }));
  g.keysTaken = new Set();
  g.crystalsTaken = new Set();
  g.explored = new Uint8Array(g.level.w * g.level.h);
  g.visible = new Uint8Array(g.level.w * g.level.h);
  g.levelTime = 0;
  g.levelSteps = 0;
  g.path = [];
  g.particles = [];
  g.invuln = 0;
  g.tide.override = null;
  updateFog();
  updateScore();
}

function newRun() {
  g.time = 0;
  g.steps = 0;
  g.bankedScore = 0;
  g.bankedCrystals = 0;
  g.crystalTotal = 0;
  loadLevel(0);
}

function flooded(x, y) {
  return g.level.elev[y * g.level.w + x] < g.tide.level;
}

function passable(x, y) {
  const { w, h, wall } = g.level;
  return x >= 0 && y >= 0 && x < w && y < h && !wall[y * w + x] && !flooded(x, y);
}

function updateScore() {
  g.crystalTotal = g.bankedCrystals + g.crystalsTaken.size;
  const levelBonus = Math.max(0, 2600 + g.level.index * 900 - g.levelTime * 7 - g.levelSteps * 4);
  g.score = g.bankedScore + levelBonus + g.crystalTotal * 250;
}

// Lantern light: cells within radius with a clear line of sight become visible and explored.
function updateFog() {
  const { w, h, wall } = g.level;
  g.visible.fill(0);
  const cx = g.player.x;
  const cy = g.player.y;
  const radius = 5;
  for (let y = Math.max(0, cy - radius); y <= Math.min(h - 1, cy + radius); y++) {
    for (let x = Math.max(0, cx - radius); x <= Math.min(w - 1, cx + radius); x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d > radius - 0.4) continue;
      if (lineOfSight(cx, cy, x, y, wall, w)) {
        g.visible[y * w + x] = 1;
        g.explored[y * w + x] = 1;
      }
    }
  }
}

function lineOfSight(x0, y0, x1, y1, wall, w) {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2;
  for (let s = 1; s < steps; s++) {
    const x = Math.round(x0 + ((x1 - x0) * s) / steps);
    const y = Math.round(y0 + ((y1 - y0) * s) / steps);
    if (x === x1 && y === y1) break;
    if (wall[y * w + x]) return false;
  }
  return true;
}

function burst(x, y, color, count = 14, speed = 1.6) {
  for (let i = 0; i < count; i++) {
    const a = g.rng() * Math.PI * 2;
    const v = (0.3 + g.rng() * 0.7) * speed;
    g.particles.push({
      x: x + 0.5, y: y + 0.5,
      vx: Math.cos(a) * v, vy: Math.sin(a) * v - 0.5,
      life: 0.7 + g.rng() * 0.5, maxLife: 1.1,
      r: 1.6 + g.rng() * 2.4, color,
    });
  }
}

function tryStep(dx, dy) {
  const p = g.player;
  p.dir = { x: dx, y: dy };
  const nx = p.x + dx;
  const ny = p.y + dy;
  if (!passable(nx, ny)) {
    if (bumpCooldown <= 0) {
      const { w, wall } = g.level;
      if (nx >= 0 && ny >= 0 && nx < g.level.w && ny < g.level.h && !wall[ny * w + nx] && flooded(nx, ny)) {
        say('Too deep — the tide has flooded that way.', 1.8);
        burst(nx, ny, 'rgba(140,220,245,A)', 8, 1);
      } else {
        sound.bump();
      }
      bumpCooldown = 0.35;
    }
    return false;
  }
  p.tx = nx;
  p.ty = ny;
  p.moving = true;
  return true;
}

function arrivePlayer() {
  const p = g.player;
  p.x = p.tx;
  p.y = p.ty;
  p.px = p.x;
  p.py = p.y;
  p.moving = false;
  g.steps++;
  g.levelSteps++;
  sound.step(flooded(p.x, p.y));
  if (flooded(p.x, p.y)) burst(p.x, p.y, 'rgba(140,220,245,A)', 6, 0.9);
  updateFog();
  updateScore();

  g.level.keys.forEach((k, i) => {
    if (k.x === p.x && k.y === p.y && !g.keysTaken.has(i)) {
      g.keysTaken.add(i);
      sound.key();
      burst(p.x, p.y, 'rgba(255,216,115,A)', 20, 1.8);
      say(g.keysTaken.size >= 3
        ? 'All three keys! The gate stands open — follow its glow.'
        : `Brass key ${g.keysTaken.size} of 3. ${3 - g.keysTaken.size} to go.`);
      updateScore();
    }
  });
  g.level.crystals.forEach((c, i) => {
    if (c.x === p.x && c.y === p.y && !g.crystalsTaken.has(i)) {
      g.crystalsTaken.add(i);
      sound.crystal();
      burst(p.x, p.y, 'rgba(127,232,220,A)', 14, 1.4);
      say('Tide crystal +250', 1.4);
      updateScore();
    }
  });
  const { gate } = g.level;
  if (p.x === gate.x && p.y === gate.y) {
    if (g.keysTaken.size >= 3) finishLevel();
    else if (lockedCooldown <= 0) {
      sound.locked();
      say(`The gate needs ${3 - g.keysTaken.size} more brass key${3 - g.keysTaken.size === 1 ? '' : 's'}.`);
      lockedCooldown = 2;
    }
  }
}

function finishLevel() {
  sound.gate();
  burst(g.level.gate.x, g.level.gate.y, 'rgba(140,255,190,A)', 36, 2.4);
  const levelScore = Math.max(0, Math.round(
    2600 + g.level.index * 900 - g.levelTime * 7 - g.levelSteps * 4 + g.crystalsTaken.size * 250,
  ));
  g.lastLevel = {
    level: g.level.index + 1,
    time: g.levelTime,
    steps: g.levelSteps,
    crystals: g.crystalsTaken.size,
    score: levelScore,
  };
  g.bankedScore += 2600 + g.level.index * 900 - g.levelTime * 7 - g.levelSteps * 4;
  g.bankedCrystals += g.crystalsTaken.size;
  g.path = [];
  g.mode = g.level.index >= LEVELS.length - 1 ? 'win' : 'levelwin';
  if (g.mode === 'win') sound.win();
  updateScore();
}

function advance() {
  sound.ensure();
  if (g.mode === 'title') {
    g.mode = 'play';
    say('Find three brass keys. Watch the tide gauge!', 3.2);
  } else if (g.mode === 'levelwin') {
    loadLevel(g.level.index + 1);
    g.mode = 'play';
    say(`${g.level.spec.name} — three more keys, deeper water.`, 3.2);
  } else if (g.mode === 'win') {
    newRun();
    g.mode = 'play';
    say('A new run. Beat your time!', 2.6);
  } else if (g.mode === 'pause') {
    g.mode = 'play';
  }
}

function updateWisps(dt) {
  const speed = 2.3 + g.level.index * 0.45;
  for (const wisp of g.wisps) {
    if (!wisp.moving) {
      const distToPlayer = Math.abs(wisp.x - g.player.x) + Math.abs(wisp.y - g.player.y);
      let next = null;
      if (distToPlayer <= 6 && g.invuln <= 0) {
        const path = findPath(g.level, wisp, g.player);
        if (path && path.length) next = path[0];
      }
      if (!next) {
        const options = [[1, 0], [-1, 0], [0, 1], [0, -1]]
          .map(([dx, dy]) => ({ x: wisp.x + dx, y: wisp.y + dy, dx, dy }))
          .filter((c) => {
            const { w, h, wall } = g.level;
            return c.x >= 0 && c.y >= 0 && c.x < w && c.y < h && !wall[c.y * w + c.x];
          });
        const forward = options.filter((c) => !(c.dx === -wisp.lastDir.x && c.dy === -wisp.lastDir.y));
        const pool = forward.length ? forward : options;
        if (pool.length) next = pool[Math.floor(g.rng() * pool.length)];
      }
      if (next) {
        wisp.lastDir = { x: next.x - wisp.x, y: next.y - wisp.y };
        wisp.tx = next.x;
        wisp.ty = next.y;
        wisp.moving = true;
      }
    }
    if (wisp.moving) {
      const dx = wisp.tx - wisp.px;
      const dy = wisp.ty - wisp.py;
      const d = Math.hypot(dx, dy);
      const step = speed * dt;
      if (d <= step) {
        wisp.px = wisp.tx; wisp.py = wisp.ty;
        wisp.x = wisp.tx; wisp.y = wisp.ty;
        wisp.moving = false;
      } else {
        wisp.px += (dx / d) * step;
        wisp.py += (dy / d) * step;
      }
    }
    // A wisp's touch snuffs the lantern and sends you back to the start, +10 seconds.
    if (g.mode === 'play' && g.invuln <= 0 &&
        Math.hypot(wisp.px - g.player.px, wisp.py - g.player.py) < 0.55) {
      sound.wisp();
      g.flash = 0.7;
      g.invuln = 2.5;
      g.time += 10;
      g.levelTime += 10;
      const { start } = g.level;
      g.player.x = start.x; g.player.y = start.y;
      g.player.px = start.x; g.player.py = start.y;
      g.player.moving = false;
      g.path = [];
      burst(start.x, start.y, 'rgba(199,155,255,A)', 22, 1.8);
      say('A wisp snuffed your lantern! Back to the start, +10s.', 3);
      updateFog();
      updateScore();
    }
  }
}

function update(dt) {
  bumpCooldown = Math.max(0, bumpCooldown - dt);
  lockedCooldown = Math.max(0, lockedCooldown - dt);
  g.flash = Math.max(0, g.flash - dt);
  g.invuln = Math.max(0, g.invuln - dt);
  for (const p of g.particles) {
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 1.4 * dt;
  }
  g.particles = g.particles.filter((p) => p.life > 0);
  if (g.mode !== 'play' || g.frozen) return;

  g.time += dt;
  g.levelTime += dt;
  // Tide: a smooth swell from 0.08 (low) to 0.58 (high) over the level's period.
  if (g.tide.override !== null) {
    g.tide.level = g.tide.override;
  } else {
    const phase = (g.levelTime / g.level.spec.tidePeriod) % 1;
    g.tide.level = 0.08 + 0.5 * (0.5 - 0.5 * Math.cos(phase * Math.PI * 2));
    g.tide.rising = phase < 0.5;
  }

  const p = g.player;
  if (!p.moving) {
    let moved = false;
    if (held.length) {
      const [dx, dy] = held[held.length - 1];
      g.path = [];
      moved = tryStep(dx, dy);
    }
    if (!moved && g.path.length) {
      const next = g.path[0];
      if (Math.abs(next.x - p.x) + Math.abs(next.y - p.y) === 1 && passable(next.x, next.y)) {
        if (tryStep(next.x - p.x, next.y - p.y)) g.path.shift();
      } else {
        // The tide moved: replan to the same destination, or give up gracefully.
        const dest = g.path[g.path.length - 1];
        const replanned = findPath(g.level, p, dest, (x, y) => flooded(x, y));
        if (replanned && replanned.length) g.path = replanned;
        else {
          g.path = [];
          say('The tide cut that path off. Wait, or take the high ground.', 2.4);
        }
      }
    }
  }
  if (p.moving) {
    const speed = flooded(p.x, p.y) ? 4.6 : 7.2;
    const dx = p.tx - p.px;
    const dy = p.ty - p.py;
    const d = Math.hypot(dx, dy);
    const step = speed * dt;
    if (d <= step) arrivePlayer();
    else {
      p.px += (dx / d) * step;
      p.py += (dy / d) * step;
    }
  }
  updateWisps(dt);
  // Drifting lantern motes.
  if (g.rng() < dt * 6) {
    g.particles.push({
      x: p.px + 0.5 + (g.rng() - 0.5) * 2,
      y: p.py + 0.5 + (g.rng() - 0.5) * 2,
      vx: (g.rng() - 0.5) * 0.3, vy: -0.25 - g.rng() * 0.3,
      life: 1.4, maxLife: 1.4, r: 1.3, color: 'rgba(255,205,110,A)',
    });
  }
  updateScore();
}

// ---- input -----------------------------------------------------------------
const KEY_DIRS = {
  ArrowUp: [0, -1], KeyW: [0, -1],
  ArrowDown: [0, 1], KeyS: [0, 1],
  ArrowLeft: [-1, 0], KeyA: [-1, 0],
  ArrowRight: [1, 0], KeyD: [1, 0],
};

window.addEventListener('keydown', (event) => {
  if (KEY_DIRS[event.code]) {
    event.preventDefault();
    sound.ensure();
    if (g.mode === 'title') advance();
    const dir = KEY_DIRS[event.code];
    if (!held.some(([x, y]) => x === dir[0] && y === dir[1])) held.push(dir);
    return;
  }
  if (event.code === 'Enter' || event.code === 'Space') {
    event.preventDefault();
    if (g.mode !== 'play') advance();
  } else if (event.code === 'KeyP' || event.code === 'Escape') {
    if (g.mode === 'play') g.mode = 'pause';
    else if (g.mode === 'pause') g.mode = 'play';
  } else if (event.code === 'KeyM') {
    sound.ensure();
    g.muted = sound.toggleMute();
    say(g.muted ? 'Sound off' : 'Sound on', 1.2);
  } else if (event.code === 'KeyR' && (g.mode === 'play' || g.mode === 'pause')) {
    const index = g.level.index;
    loadLevel(index);
    g.mode = 'play';
    say('Level restarted. The tide resets with you.', 2.2);
  }
});

window.addEventListener('keyup', (event) => {
  const dir = KEY_DIRS[event.code];
  if (!dir) return;
  const i = held.findIndex(([x, y]) => x === dir[0] && y === dir[1]);
  if (i >= 0) held.splice(i, 1);
});

function designPoint(event) {
  const rect = canvas.getBoundingClientRect();
  const scale = Math.min(rect.width / DESIGN_W, rect.height / DESIGN_H);
  const ox = (rect.width - DESIGN_W * scale) / 2;
  const oy = (rect.height - DESIGN_H * scale) / 2;
  return {
    x: (event.clientX - rect.left - ox) / scale,
    y: (event.clientY - rect.top - oy) / scale,
  };
}

canvas.addEventListener('pointerdown', (event) => {
  sound.ensure();
  if (g.mode !== 'play') { advance(); return; }
  const point = designPoint(event);
  const L = g.layout;
  if (!L) return;
  const cx = Math.floor((point.x - L.ox) / L.cell);
  const cy = Math.floor((point.y - L.oy) / L.cell);
  const { w, h, wall } = g.level;
  if (cx < 0 || cy < 0 || cx >= w || cy >= h || wall[cy * w + cx]) return;
  if (cx === g.player.x && cy === g.player.y) return;
  const from = g.player.moving ? { x: g.player.tx, y: g.player.ty } : g.player;
  const path = findPath(g.level, from, { x: cx, y: cy }, (x, y) => flooded(x, y));
  if (path && path.length) {
    g.path = path;
    burst(cx, cy, 'rgba(255,205,110,A)', 8, 0.8);
  } else {
    say(flooded(cx, cy) ? 'That tile is under water right now.' : 'No dry path there yet.', 2);
  }
});

// ---- canvas sizing + main loop ----------------------------------------------
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
}
window.addEventListener('resize', resize);
resize();

let last = performance.now();
function frame(nowMs) {
  const dt = Math.min(0.05, (nowMs - last) / 1000);
  last = nowMs;
  update(dt);
  const scale = Math.min(canvas.width / DESIGN_W, canvas.height / DESIGN_H);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#07121a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale, 0, 0, scale,
    (canvas.width - DESIGN_W * scale) / 2,
    (canvas.height - DESIGN_H * scale) / 2);
  draw(ctx, g, nowMs / 1000);
  requestAnimationFrame(frame);
}

// ---- screenshot staging ------------------------------------------------------
// ?shot=cover|play|tide|win stages a real mid-run state (explored map, keys, tide)
// so the cover shows the game itself, never an empty title. Frozen: only animation runs.
function revealAround(cx, cy, radius) {
  const { w, h } = g.level;
  for (let y = Math.max(0, cy - radius); y <= Math.min(h - 1, cy + radius); y++) {
    for (let x = Math.max(0, cx - radius); x <= Math.min(w - 1, cx + radius); x++) {
      if (Math.hypot(x - cx, y - cy) <= radius) g.explored[y * w + x] = 1;
    }
  }
}

function stageShot(kind) {
  const config = {
    cover: { level: 0, keys: 1, crystals: 2, tide: 0.36, rising: true, time: 84, steps: 87, toward: 1, frac: 0.4 },
    play: { level: 1, keys: 2, crystals: 4, tide: 0.5, rising: true, time: 203, steps: 214, toward: 2, frac: 0.34 },
    tide: { level: 2, keys: 3, crystals: 7, tide: 0.55, rising: false, time: 341, steps: 388, toward: 'gate', frac: 0.72 },
    win: { level: 2, keys: 3, crystals: 9, tide: 0.3, rising: false, time: 402, steps: 461, toward: 'gate', frac: 1 },
  }[kind];
  if (!config) return;
  g.bankedCrystals = 0;
  loadLevel(config.level);
  const { level } = g;
  // Walk the real route start -> keys -> gate, revealing the map along the way.
  const stops = [...level.keys.slice(0, config.keys)];
  if (config.toward === 'gate') stops.push(level.gate);
  else if (level.keys[config.toward]) stops.push(level.keys[config.toward]);
  let cursor = { ...level.start };
  let route = [];
  for (const stop of stops) {
    const leg = findPath(level, cursor, stop) || [];
    route = route.concat(leg);
    cursor = stop;
  }
  const upto = Math.max(1, Math.floor(route.length * (kind === 'win' ? 1 : config.frac)));
  for (let i = 0; i < upto; i++) revealAround(route[i].x, route[i].y, 3);
  revealAround(level.start.x, level.start.y, 4);
  revealAround(level.gate.x, level.gate.y, 2);
  const spot = route[upto - 1] || level.start;
  g.player.x = spot.x; g.player.y = spot.y;
  g.player.px = spot.x; g.player.py = spot.y;
  g.player.dir = { x: 1, y: 0 };
  for (let i = 0; i < config.keys; i++) g.keysTaken.add(i);
  for (let i = 0; i < Math.min(config.crystals, level.crystals.length); i++) g.crystalsTaken.add(i);
  g.bankedCrystals = Math.max(0, config.crystals - g.crystalsTaken.size);
  g.time = config.time;
  g.levelTime = config.time / (config.level + 1);
  g.steps = config.steps;
  g.levelSteps = Math.floor(config.steps / (config.level + 1));
  g.bankedScore = config.level * 2400;
  g.tide.override = config.tide;
  g.tide.level = config.tide;
  g.tide.rising = config.rising;
  // Park a wisp in view for the cover, a few tiles from the player.
  if (g.wisps.length) {
    const dist = bfsDistances(level.w, level.h, level.wall, spot);
    let best = null;
    for (let y = 1; y < level.h - 1; y++) for (let x = 1; x < level.w - 1; x++) {
      const d = dist[y * level.w + x];
      if (d >= 3 && d <= 4 && !best) best = { x, y };
    }
    if (best) Object.assign(g.wisps[0], { x: best.x, y: best.y, px: best.x, py: best.y, tx: best.x, ty: best.y });
  }
  g.mode = kind === 'win' ? 'win' : 'play';
  g.frozen = true;
  updateFog();
  updateScore();
  if (kind === 'cover') say('Brass key 1 of 3 — the tide is rising…', 9999);
  if (kind === 'tide') say('All three keys! Cross before the high tide.', 9999);
}

newRun();
if (shot) stageShot(shot);
requestAnimationFrame(frame);

// Test hook: lets a headless check read state and start a run. No gameplay shortcuts.
window.__game = { state: g, start: advance, newRun, loadLevel };
