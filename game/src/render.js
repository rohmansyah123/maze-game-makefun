// Canvas 2D renderer: procedural stone, animated tide water, lantern fog, HUD and minimap.
// Everything is drawn in a fixed 1280x720 design space; main.js letterboxes it to the window.
import { cellHash } from './rng.js';

export const DESIGN_W = 1280;
export const DESIGN_H = 720;
const PANEL_W = 302;

export function mazeLayout(level) {
  const areaW = DESIGN_W - PANEL_W - 28;
  const areaH = DESIGN_H - 28;
  const cell = Math.floor(Math.min(areaW / level.w, areaH / level.h));
  return {
    cell,
    ox: Math.round(14 + (areaW - cell * level.w) / 2),
    oy: Math.round(14 + (areaH - cell * level.h) / 2),
    panelX: DESIGN_W - PANEL_W,
  };
}

const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const LOW_FLOOR = [48, 96, 100];
const HIGH_FLOOR = [126, 112, 80];
const WALL_TOP = [82, 100, 116];
const WALL_FACE = [40, 52, 66];

export function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function draw(ctx, g, now) {
  const level = g.level;
  const L = mazeLayout(level);
  g.layout = L;
  // Backdrop: deep water-dark gradient with a faint vignette.
  const bg = ctx.createLinearGradient(0, 0, 0, DESIGN_H);
  bg.addColorStop(0, '#0d1d28');
  bg.addColorStop(1, '#07121a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);

  drawMaze(ctx, g, L, now);
  drawPathHint(ctx, g, L);
  drawEntities(ctx, g, L, now);
  drawFogAndLight(ctx, g, L, now);
  drawParticles(ctx, g, L);
  drawPanel(ctx, g, L, now);
  if (g.message && now < g.message.until) drawToast(ctx, g, L);
  if (g.mode === 'title') drawTitle(ctx, g, now);
  else if (g.mode === 'pause') drawOverlay(ctx, 'Paused', ['The tide waits for no one — except now.', '', 'Press P or click to keep walking.']);
  else if (g.mode === 'levelwin') drawLevelWin(ctx, g);
  else if (g.mode === 'win') drawWin(ctx, g);
  if (g.flash > 0) {
    ctx.fillStyle = `rgba(150,90,255,${Math.min(0.35, g.flash * 0.5)})`;
    ctx.fillRect(0, 0, DESIGN_W, DESIGN_H);
  }
}

function drawMaze(ctx, g, L, now) {
  const { level } = g;
  const c = L.cell;
  // Plinth under the maze.
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  roundRect(ctx, L.ox - 8, L.oy - 4, level.w * c + 16, level.h * c + 16, 10);
  ctx.fill();
  for (let y = 0; y < level.h; y++) {
    for (let x = 0; x < level.w; x++) {
      const i = y * level.w + x;
      const px = L.ox + x * c;
      const py = L.oy + y * c;
      const hsh = cellHash(x, y, level.index);
      if (level.wall[i]) {
        drawWall(ctx, g, L, x, y, px, py, hsh);
        continue;
      }
      const elev = level.elev[i];
      const base = mix(LOW_FLOOR, HIGH_FLOOR, elev);
      const shade = 0.92 + hsh * 0.16;
      ctx.fillStyle = rgb(base.map((v) => Math.min(255, v * shade)));
      ctx.fillRect(px, py, c, c);
      // Flagstone seams and speckles.
      ctx.strokeStyle = 'rgba(0,0,0,0.18)';
      ctx.lineWidth = 1;
      ctx.strokeRect(px + 0.5, py + 0.5, c - 1, c - 1);
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      for (let s = 0; s < 3; s++) {
        const sx = px + cellHash(x, y, s + 3) * c;
        const sy = py + cellHash(x, y, s + 9) * c;
        ctx.fillRect(sx, sy, 2, 2);
      }
      // Low ground reads damp and dark even before the water arrives.
      if (elev < 0.42) {
        ctx.fillStyle = `rgba(16,52,66,${(0.42 - elev) * 0.55})`;
        ctx.fillRect(px, py, c, c);
      }
      if (elev < g.tide.level) drawWater(ctx, g, x, y, px, py, c, now);
    }
  }
}

function drawWall(ctx, g, L, x, y, px, py, hsh) {
  const c = L.cell;
  const { level } = g;
  const belowOpen = y + 1 < level.h && !level.wall[(y + 1) * level.w + x];
  const lift = Math.max(3, c * 0.16);
  ctx.fillStyle = rgb(WALL_FACE);
  ctx.fillRect(px, py, c, c);
  const top = mix(WALL_TOP, [86, 104, 118], hsh);
  ctx.fillStyle = rgb(top);
  ctx.fillRect(px, py - (belowOpen ? lift : 0), c, c - (belowOpen ? 0 : 0));
  if (belowOpen) {
    ctx.fillStyle = rgb(mix(WALL_FACE, [16, 24, 34], 0.5));
    ctx.fillRect(px, py + c - lift, c, lift);
    ctx.fillStyle = 'rgba(255,214,150,0.10)';
    ctx.fillRect(px, py + c - lift, c, 1.5);
  }
  // Brick courses, offset per row, plus a crack or moss patch on some stones.
  ctx.strokeStyle = 'rgba(0,0,0,0.28)';
  ctx.lineWidth = 1;
  const ty = py - (belowOpen ? lift : 0);
  ctx.beginPath();
  ctx.moveTo(px, ty + c * 0.5);
  ctx.lineTo(px + c, ty + c * 0.5);
  const seam = px + c * (y % 2 ? 0.3 : 0.65);
  ctx.moveTo(seam, ty);
  ctx.lineTo(seam, ty + c * 0.5);
  ctx.moveTo(px + c - (seam - px), ty + c * 0.5);
  ctx.lineTo(px + c - (seam - px), ty + c);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.07)';
  ctx.strokeRect(px + 0.5, ty + 0.5, c - 1, c - 1);
  if (hsh > 0.72) {
    ctx.fillStyle = 'rgba(84,140,92,0.35)';
    ctx.beginPath();
    ctx.ellipse(px + c * (0.25 + hsh * 0.4), ty + c * 0.78, c * 0.22, c * 0.1, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawWater(ctx, g, x, y, px, py, c, now) {
  const depth = Math.min(1, (g.tide.level - g.level.elev[y * g.level.w + x]) * 2.4 + 0.25);
  ctx.fillStyle = `rgba(24,110,140,${0.38 + depth * 0.4})`;
  ctx.fillRect(px, py, c, c);
  ctx.strokeStyle = `rgba(170,230,245,${0.25 + depth * 0.3})`;
  ctx.lineWidth = 1.4;
  for (let k = 0; k < 2; k++) {
    const wy = py + c * (0.3 + k * 0.4) + Math.sin(now * 2.2 + x * 1.3 + y + k * 2) * c * 0.05;
    ctx.beginPath();
    for (let s = 0; s <= 4; s++) {
      const wx = px + (s / 4) * c;
      const yy = wy + Math.sin(now * 3 + s * 1.7 + x) * 1.6;
      if (s === 0) ctx.moveTo(wx, yy); else ctx.lineTo(wx, yy);
    }
    ctx.stroke();
  }
  // Foam where water meets a dry neighbour above.
  const above = y > 0 ? g.level.elev[(y - 1) * g.level.w + x] : 1;
  if (above >= g.tide.level) {
    ctx.fillStyle = 'rgba(220,245,250,0.5)';
    ctx.fillRect(px, py, c, 2);
  }
}

function drawPathHint(ctx, g, L) {
  if (!g.path || !g.path.length || g.mode !== 'play') return;
  ctx.fillStyle = 'rgba(255,205,110,0.55)';
  for (const p of g.path) {
    ctx.beginPath();
    ctx.arc(L.ox + (p.x + 0.5) * L.cell, L.oy + (p.y + 0.5) * L.cell, Math.max(2, L.cell * 0.09), 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawEntities(ctx, g, L, now) {
  const c = L.cell;
  const { level } = g;
  // Crystals: small teal diamonds that catch the lantern light.
  level.crystals.forEach((p, i) => {
    if (g.crystalsTaken.has(i)) return;
    const cx = L.ox + (p.x + 0.5) * c;
    const cy = L.oy + (p.y + 0.5) * c + Math.sin(now * 2.4 + i) * 2;
    const r = c * 0.2;
    ctx.fillStyle = 'rgba(90,230,220,0.22)';
    ctx.beginPath(); ctx.arc(cx, cy, r * 1.9, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#7fe8dc';
    ctx.beginPath();
    ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r * 0.62, cy); ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r * 0.62, cy);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r * 0.3, cy - r * 0.1); ctx.lineTo(cx, cy + r * 0.25); ctx.lineTo(cx - r * 0.3, cy - r * 0.1);
    ctx.closePath(); ctx.fill();
  });
  // Brass keys.
  level.keys.forEach((p, i) => {
    if (g.keysTaken.has(i)) return;
    drawKey(ctx, L.ox + (p.x + 0.5) * c, L.oy + (p.y + 0.5) * c + Math.sin(now * 2 + i * 2) * 2, c * 0.34, now);
  });
  drawGate(ctx, g, L, now);
  for (const wisp of g.wisps) drawWisp(ctx, g, L, wisp, now);
  drawPlayer(ctx, g, L, now);
}

export function drawKey(ctx, cx, cy, r, now = 0) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(Math.sin(now * 1.6) * 0.18 - 0.5);
  ctx.strokeStyle = '#e8b64c';
  ctx.lineWidth = Math.max(2, r * 0.22);
  ctx.beginPath(); ctx.arc(-r * 0.45, 0, r * 0.42, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-r * 0.05, 0); ctx.lineTo(r * 0.95, 0);
  ctx.moveTo(r * 0.55, 0); ctx.lineTo(r * 0.55, r * 0.42);
  ctx.moveTo(r * 0.92, 0); ctx.lineTo(r * 0.92, r * 0.55);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,220,140,0.9)';
  ctx.beginPath(); ctx.arc(-r * 0.6, -r * 0.18, r * 0.1, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawGate(ctx, g, L, now) {
  const c = L.cell;
  const { gate } = g.level;
  const px = L.ox + gate.x * c;
  const py = L.oy + gate.y * c;
  const open = g.keysTaken.size >= 3;
  const pulse = 0.5 + Math.sin(now * 2.6) * 0.5;
  // Beacon glow so the way out is always worth finding.
  const glow = ctx.createRadialGradient(px + c / 2, py + c / 2, 2, px + c / 2, py + c / 2, c * 1.5);
  glow.addColorStop(0, open ? `rgba(140,255,190,${0.35 + pulse * 0.2})` : `rgba(255,190,90,${0.22 + pulse * 0.12})`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(px - c, py - c, c * 3, c * 3);
  // Stone arch with brass bars, or open light.
  ctx.fillStyle = '#24313e';
  ctx.fillRect(px + c * 0.06, py - c * 0.12, c * 0.88, c * 1.12);
  ctx.fillStyle = open ? '#b8ffd2' : '#101c26';
  ctx.beginPath();
  ctx.moveTo(px + c * 0.2, py + c);
  ctx.lineTo(px + c * 0.2, py + c * 0.34);
  ctx.quadraticCurveTo(px + c * 0.5, py - c * 0.02, px + c * 0.8, py + c * 0.34);
  ctx.lineTo(px + c * 0.8, py + c);
  ctx.closePath(); ctx.fill();
  if (!open) {
    ctx.strokeStyle = '#c9973f';
    ctx.lineWidth = Math.max(2, c * 0.07);
    for (let i = 0; i < 3; i++) {
      const bx = px + c * (0.32 + i * 0.18);
      ctx.beginPath(); ctx.moveTo(bx, py + c * 0.22); ctx.lineTo(bx, py + c); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(px + c * 0.2, py + c * 0.55); ctx.lineTo(px + c * 0.8, py + c * 0.55); ctx.stroke();
    // Three keyholes showing what is still missing.
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = g.keysTaken.has(i) ? '#ffd873' : 'rgba(255,255,255,0.25)';
      ctx.beginPath();
      ctx.arc(px + c * (0.35 + i * 0.15), py + c * 0.42, Math.max(2, c * 0.055), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.strokeStyle = open ? '#8dffbe' : '#e8b64c';
  ctx.lineWidth = 2;
  ctx.strokeRect(px + c * 0.06, py - c * 0.12, c * 0.88, c * 1.12);
}

function drawWisp(ctx, g, L, wisp, now) {
  const c = L.cell;
  const cx = L.ox + (wisp.px + 0.5) * c;
  const cy = L.oy + (wisp.py + 0.5) * c + Math.sin(now * 3 + wisp.seed) * c * 0.07;
  const r = c * 0.3;
  const glow = ctx.createRadialGradient(cx, cy, 1, cx, cy, r * 2.6);
  glow.addColorStop(0, 'rgba(190,140,255,0.55)');
  glow.addColorStop(1, 'rgba(120,60,255,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(cx, cy, r * 2.6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#d9b8ff';
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.quadraticCurveTo(cx + r, cy - r * 0.2, cx + r * 0.55, cy + r * 0.75);
  ctx.quadraticCurveTo(cx + r * 0.2, cy + r * 0.4, cx, cy + r);
  ctx.quadraticCurveTo(cx - r * 0.2, cy + r * 0.4, cx - r * 0.55, cy + r * 0.75);
  ctx.quadraticCurveTo(cx - r, cy - r * 0.2, cx, cy - r);
  ctx.fill();
  ctx.fillStyle = '#2a1450';
  ctx.beginPath(); ctx.arc(cx - r * 0.3, cy - r * 0.15, r * 0.13, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(cx + r * 0.3, cy - r * 0.15, r * 0.13, 0, Math.PI * 2); ctx.fill();
}

function drawPlayer(ctx, g, L, now) {
  const c = L.cell;
  const p = g.player;
  const cx = L.ox + (p.px + 0.5) * c;
  const bob = p.moving ? Math.abs(Math.sin(now * 14)) * c * 0.05 : Math.sin(now * 2) * c * 0.015;
  const cy = L.oy + (p.py + 0.5) * c - bob;
  const r = c * 0.34;
  const blink = g.invuln > 0 && Math.floor(now * 10) % 2 === 0;
  ctx.save();
  if (blink) ctx.globalAlpha = 0.45;
  // Shadow, cloak, hood, face.
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.beginPath(); ctx.ellipse(cx, L.oy + (p.py + 0.88) * c, r * 0.95, r * 0.32, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#cf6446';
  ctx.beginPath();
  ctx.moveTo(cx, cy - r * 1.15);
  ctx.quadraticCurveTo(cx + r * 1.05, cy - r * 0.2, cx + r * 0.8, cy + r * 1.05);
  ctx.quadraticCurveTo(cx, cy + r * 0.78, cx - r * 0.8, cy + r * 1.05);
  ctx.quadraticCurveTo(cx - r * 1.05, cy - r * 0.2, cx, cy - r * 1.15);
  ctx.fill();
  ctx.fillStyle = '#8f3f2d';
  ctx.beginPath(); ctx.arc(cx, cy - r * 0.55, r * 0.62, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#f2c9a0';
  ctx.beginPath(); ctx.arc(cx + p.dir.x * r * 0.14, cy - r * 0.48 + p.dir.y * r * 0.1, r * 0.42, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#33241c';
  ctx.beginPath(); ctx.arc(cx + p.dir.x * r * 0.3 - r * 0.15, cy - r * 0.52, r * 0.07, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(cx + p.dir.x * r * 0.3 + r * 0.15, cy - r * 0.52, r * 0.07, 0, Math.PI * 2); ctx.fill();
  // Lantern held out toward the facing direction.
  const lx = cx + (p.dir.x || 0.8) * r * 1.05;
  const ly = cy + r * 0.25 + p.dir.y * r * 0.5;
  ctx.strokeStyle = '#5a3d22';
  ctx.lineWidth = Math.max(2, r * 0.14);
  ctx.beginPath(); ctx.moveTo(cx + r * 0.4, cy + r * 0.1); ctx.lineTo(lx, ly - r * 0.3); ctx.stroke();
  ctx.fillStyle = '#3a2c1c';
  ctx.fillRect(lx - r * 0.24, ly - r * 0.34, r * 0.48, r * 0.68);
  ctx.fillStyle = '#ffd873';
  ctx.fillRect(lx - r * 0.15, ly - r * 0.22, r * 0.3, r * 0.44);
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath(); ctx.arc(lx, ly, r * 0.11, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawFogAndLight(ctx, g, L, now) {
  const { level } = g;
  const c = L.cell;
  for (let y = 0; y < level.h; y++) {
    for (let x = 0; x < level.w; x++) {
      const i = y * level.w + x;
      if (g.visible[i]) continue;
      ctx.fillStyle = g.explored[i] ? 'rgba(6,14,22,0.38)' : 'rgba(4,10,17,0.80)';
      ctx.fillRect(L.ox + x * c, L.oy + y * c, c, c);
    }
  }
  // Lantern warmth over the visible circle.
  const cx = L.ox + (g.player.px + 0.5) * c;
  const cy = L.oy + (g.player.py + 0.5) * c;
  const flicker = 1 + Math.sin(now * 9) * 0.02 + Math.sin(now * 23) * 0.015;
  const glow = ctx.createRadialGradient(cx, cy, c * 0.4, cx, cy, c * 4.6 * flicker);
  glow.addColorStop(0, 'rgba(255,190,90,0.26)');
  glow.addColorStop(0.55, 'rgba(255,160,70,0.10)');
  glow.addColorStop(1, 'rgba(255,150,60,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(cx - c * 5, cy - c * 5, c * 10, c * 10);
  // The gate beacon pierces the fog, faintly, so the goal is always marked.
  const gx = L.ox + (level.gate.x + 0.5) * c;
  const gy = L.oy + (level.gate.y + 0.5) * c;
  if (!g.visible[level.gate.y * level.w + level.gate.x]) {
    const beacon = ctx.createRadialGradient(gx, gy, 1, gx, gy, c * 1.3);
    beacon.addColorStop(0, 'rgba(255,205,110,0.5)');
    beacon.addColorStop(1, 'rgba(255,205,110,0)');
    ctx.fillStyle = beacon;
    ctx.beginPath(); ctx.arc(gx, gy, c * 1.3, 0, Math.PI * 2); ctx.fill();
  }
}

function drawParticles(ctx, g, L) {
  for (const p of g.particles) {
    const a = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = p.color.replace('A', String(a.toFixed(3)));
    ctx.beginPath();
    ctx.arc(L.ox + p.x * L.cell, L.oy + p.y * L.cell, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawPanel(ctx, g, L, now) {
  const x = L.panelX;
  ctx.fillStyle = 'rgba(10,24,34,0.92)';
  ctx.fillRect(x, 0, PANEL_W, DESIGN_H);
  ctx.strokeStyle = 'rgba(232,182,76,0.35)';
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, DESIGN_H); ctx.stroke();
  const px = x + 22;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffd873';
  ctx.font = '700 30px Georgia, "Times New Roman", serif';
  ctx.fillText('Lantern Tide', px, 44);
  ctx.fillStyle = '#9fc4cf';
  ctx.font = '15px system-ui, sans-serif';
  ctx.fillText(`Level ${g.level.index + 1} of 3 — ${g.level.spec.name}`, px, 68);

  // Run stats: the timed, counted run.
  const stats = [
    ['Time', formatTime(g.time)],
    ['Steps', String(g.steps)],
    ['Crystals', `${g.crystalTotal}  (+250 each)`],
    ['Score', String(Math.max(0, Math.round(g.score)))],
  ];
  let y = 104;
  for (const [label, value] of stats) {
    ctx.fillStyle = '#7fa3b0';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText(label.toUpperCase(), px, y);
    ctx.fillStyle = '#eef6f4';
    ctx.font = '700 21px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(value, x + PANEL_W - 22, y + 2);
    ctx.textAlign = 'left';
    y += 34;
  }

  // Keys row.
  y += 4;
  ctx.fillStyle = '#7fa3b0';
  ctx.font = '13px system-ui, sans-serif';
  ctx.fillText('BRASS KEYS', px, y);
  for (let i = 0; i < 3; i++) {
    ctx.save();
    if (!g.keysTaken.has(i)) ctx.globalAlpha = 0.22;
    drawKey(ctx, px + 118 + i * 52, y - 6, 17, now + i);
    ctx.restore();
  }
  y += 26;

  // Tide gauge.
  ctx.fillStyle = '#7fa3b0';
  ctx.fillText(g.tide.rising ? 'TIDE RISING ▲' : 'TIDE FALLING ▼', px, y);
  y += 10;
  const gaugeW = PANEL_W - 44;
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  roundRect(ctx, px, y, gaugeW, 14, 7); ctx.fill();
  const frac = Math.max(0, Math.min(1, g.tide.level / 0.58));
  const grad = ctx.createLinearGradient(px, 0, px + gaugeW, 0);
  grad.addColorStop(0, '#2b8fb0');
  grad.addColorStop(1, '#57d2e8');
  ctx.fillStyle = grad;
  if (frac > 0.02) { roundRect(ctx, px, y, gaugeW * frac, 14, 7); ctx.fill(); }
  y += 34;
  ctx.fillStyle = '#9fc4cf';
  ctx.font = '13px system-ui, sans-serif';
  ctx.fillText('Blue low ground floods at high tide.', px, y);
  y += 34;

  drawMinimap(ctx, g, px, y, gaugeW);
  y += Math.round(gaugeW * g.level.h / g.level.w) + 30;

  ctx.fillStyle = '#7fa3b0';
  ctx.font = '13px system-ui, sans-serif';
  const help = [
    'WASD / arrows — walk',
    'Click a tile — lantern path',
    'R restart · P pause · M mute',
    'Gather 3 keys, reach the gate.',
    'Avoid the violet wisps!',
  ];
  for (const line of help) { ctx.fillText(line, px, y); y += 20; }
  if (g.muted) {
    ctx.fillStyle = '#e8b64c';
    ctx.fillText('Sound off (M)', px, y + 4);
  }
}

function drawMinimap(ctx, g, px, py, width) {
  const { level } = g;
  const cell = width / level.w;
  const height = cell * level.h;
  ctx.fillStyle = '#7fa3b0';
  ctx.font = '13px system-ui, sans-serif';
  ctx.fillText('MAP — FILLS AS YOU EXPLORE', px, py - 8);
  ctx.fillStyle = '#08141d';
  roundRect(ctx, px - 4, py - 4, width + 8, height + 8, 8); ctx.fill();
  ctx.strokeStyle = 'rgba(159,196,207,0.35)';
  ctx.stroke();
  for (let y = 0; y < level.h; y++) {
    for (let x = 0; x < level.w; x++) {
      const i = y * level.w + x;
      if (!g.explored[i]) continue;
      if (level.wall[i]) ctx.fillStyle = '#33505f';
      else if (level.elev[i] < g.tide.level) ctx.fillStyle = '#1f7ea6';
      else ctx.fillStyle = level.elev[i] < 0.42 ? '#3d6b6b' : '#8a7f5c';
      ctx.fillRect(px + x * cell, py + y * cell, Math.ceil(cell), Math.ceil(cell));
    }
  }
  // Gate marker is always on the map; keys and wisps appear once explored.
  ctx.fillStyle = g.keysTaken.size >= 3 ? '#8dffbe' : '#ffd873';
  ctx.fillRect(px + level.gate.x * cell - 2, py + level.gate.y * cell - 2, cell + 4, cell + 4);
  level.keys.forEach((p, i) => {
    if (g.keysTaken.has(i) || !g.explored[p.y * level.w + p.x]) return;
    ctx.fillStyle = '#e8b64c';
    ctx.beginPath();
    ctx.arc(px + (p.x + 0.5) * cell, py + (p.y + 0.5) * cell, Math.max(2.5, cell * 0.42), 0, Math.PI * 2);
    ctx.fill();
  });
  for (const wisp of g.wisps) {
    if (!g.explored[wisp.y * level.w + wisp.x]) continue;
    ctx.fillStyle = '#c79bff';
    ctx.beginPath();
    ctx.arc(px + (wisp.px + 0.5) * cell, py + (wisp.py + 0.5) * cell, Math.max(2.5, cell * 0.4), 0, Math.PI * 2);
    ctx.fill();
  }
  const pulse = 3 + Math.sin(performance.now() / 220) * 1.2;
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath();
  ctx.arc(px + (g.player.px + 0.5) * cell, py + (g.player.py + 0.5) * cell, Math.max(3, cell * 0.45) + pulse * 0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#e8b64c';
  ctx.lineWidth = 2;
  ctx.stroke();
}

function drawToast(ctx, g, L) {
  const text = g.message.text;
  ctx.font = '600 19px system-ui, sans-serif';
  const w = ctx.measureText(text).width + 44;
  const x = (L.panelX - w) / 2;
  ctx.fillStyle = 'rgba(8,20,28,0.88)';
  roundRect(ctx, x, 22, w, 42, 21); ctx.fill();
  ctx.strokeStyle = 'rgba(255,216,115,0.6)';
  ctx.stroke();
  ctx.fillStyle = '#ffe9b0';
  ctx.textAlign = 'center';
  ctx.fillText(text, x + w / 2, 50);
  ctx.textAlign = 'left';
}

function drawOverlay(ctx, title, lines) {
  ctx.fillStyle = 'rgba(4,12,18,0.72)';
  ctx.fillRect(0, 0, DESIGN_W - PANEL_W, DESIGN_H);
  const cx = (DESIGN_W - PANEL_W) / 2;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffd873';
  ctx.font = '700 54px Georgia, "Times New Roman", serif';
  ctx.fillText(title, cx, 250);
  ctx.fillStyle = '#d7e8ea';
  ctx.font = '20px system-ui, sans-serif';
  lines.forEach((line, i) => ctx.fillText(line, cx, 310 + i * 32));
  ctx.textAlign = 'left';
}

function drawTitle(ctx, g, now) {
  ctx.fillStyle = 'rgba(4,12,18,0.55)';
  ctx.fillRect(0, 0, DESIGN_W - PANEL_W, DESIGN_H);
  const cx = (DESIGN_W - PANEL_W) / 2;
  ctx.textAlign = 'center';
  // Little lantern emblem.
  const ly = 150 + Math.sin(now * 2) * 4;
  const glow = ctx.createRadialGradient(cx, ly, 2, cx, ly, 90);
  glow.addColorStop(0, 'rgba(255,205,110,0.55)');
  glow.addColorStop(1, 'rgba(255,205,110,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(cx, ly, 90, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#3a2c1c';
  ctx.fillRect(cx - 17, ly - 26, 34, 52);
  ctx.fillStyle = '#ffd873';
  ctx.fillRect(cx - 10, ly - 16, 20, 32);
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath(); ctx.arc(cx, ly, 6, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#e8b64c';
  ctx.lineWidth = 3;
  ctx.strokeRect(cx - 17, ly - 26, 34, 52);
  ctx.beginPath(); ctx.arc(cx, ly - 34, 10, Math.PI, 0); ctx.stroke();

  ctx.fillStyle = '#ffd873';
  ctx.font = '700 72px Georgia, "Times New Roman", serif';
  ctx.fillText('Lantern Tide', cx, 292);
  ctx.fillStyle = '#cfe4e8';
  ctx.font = '21px system-ui, sans-serif';
  const lines = [
    'A flooded stone maze, one lantern, three brass keys.',
    'The tide floods the low ground — time your crossings,',
    'fill in the map as you explore, and dodge the wisps.',
    '',
    'WASD / arrows to walk · click a tile to pathfind',
    'R restart · P pause · M mute',
  ];
  lines.forEach((line, i) => ctx.fillText(line, cx, 344 + i * 32));
  const pulse = 0.65 + Math.sin(now * 3.2) * 0.35;
  ctx.fillStyle = `rgba(255,216,115,${pulse})`;
  ctx.font = '700 26px system-ui, sans-serif';
  ctx.fillText('Press Enter or click to begin', cx, 580);
  ctx.textAlign = 'left';
}

function drawLevelWin(ctx, g) {
  const r = g.lastLevel;
  drawOverlay(ctx, `Level ${r.level} clear!`, [
    `Time ${formatTime(r.time)} · Steps ${r.steps} · Crystals ${r.crystals}`,
    `Level score ${r.score}`,
    '',
    r.level < 3 ? 'Press Enter or click for the next maze.' : '',
  ]);
}

function drawWin(ctx, g) {
  drawOverlay(ctx, 'The gate opens!', [
    'You carried the lantern through all three mazes.',
    '',
    `Total time ${formatTime(g.time)} · Total steps ${g.steps}`,
    `Crystals ${g.crystalTotal} · Final score ${Math.max(0, Math.round(g.score))}`,
    '',
    'Press Enter or click to play again.',
  ]);
}
