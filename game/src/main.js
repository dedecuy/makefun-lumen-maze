// Lumen Maze — a timed labyrinth of moon shards.
// You are the tide-cartographer: chart each maze (the map fills as you walk),
// gather its three moon shards to unseal the exit gate, and mind the wisps —
// their touch sends you back to your last shard and adds ten seconds.
// Move with WASD / arrow keys, or click any charted cell and walk there.

import { generateMaze, placeGoals, findPath, neighbours, mulberry32, hash2 } from './maze.js';
import { ensureAudio, sfx, startPad } from './audio.js';

const W = 1280, H = 720;
const VIEW = { x: 28, y: 86, w: 864, h: 606 };
const PANEL = { x: 916, y: 86, w: 336, h: 606 };

const LEVELS = [
  { name: 'I · The Verdant Ruins', cols: 17, rows: 13, wisps: 2, root: 130.81,
    sky: ['#0b2e24', '#071a16'], floor: ['#1d4a38', '#173d2f'], wall: '#2e7d55', wallTop: '#57b97e',
    accent: '#ffd166', glow: '#8ff0b3', decor: '#b7f0c9' },
  { name: 'II · The Ember Vault', cols: 21, rows: 15, wisps: 3, root: 110,
    sky: ['#33150d', '#170b08'], floor: ['#4a2a1c', '#3d2216'], wall: '#8a4b2a', wallTop: '#d98a4b',
    accent: '#ffe29a', glow: '#ffb36b', decor: '#ffd9a0' },
  { name: 'III · The Abyssal Observatory', cols: 25, rows: 17, wisps: 4, root: 98,
    sky: ['#141b3d', '#080b1e'], floor: ['#26305e', '#1e2750'], wall: '#46539e', wallTop: '#7d8fe0',
    accent: '#c9f2ff', glow: '#9fd8ff', decor: '#d6e4ff' },
];

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = W; canvas.height = H;
const statusEl = document.getElementById('status');

const params = new URLSearchParams(location.search);
const baseSeed = Number(params.get('seed')) || (Date.now() % 100000);

let state = null;
let particles = [];
let mouse = { x: 0, y: 0, cell: null };
let buttons = [];

function newRun(seed) {
  return {
    seed, level: 0, phase: 'title', paused: false, help: false,
    totalTime: 0, totalSteps: 0, levelTimes: [], message: '', messageT: 0,
    best: Number(localStorage.getItem('lumen-maze-best') || 0) || null,
  };
}

function loadLevel(run, levelIdx) {
  const def = LEVELS[levelIdx];
  const seed = run.seed * 31 + levelIdx * 1013 + 7;
  const maze = generateMaze(def.cols, def.rows, seed);
  const rand = mulberry32(seed ^ 0x9e3779b9);
  const { exit, shards, solutionLength } = placeGoals(maze, 3, rand);
  const wisps = [];
  for (let i = 0; i < def.wisps; i++) {
    // Spawn wisps far from the start so the opening moves are safe.
    let cell = [def.cols - 1, 0];
    for (let tries = 0; tries < 60; tries++) {
      const c = [Math.floor(rand() * def.cols), Math.floor(rand() * def.rows)];
      if (Math.abs(c[0]) + Math.abs(c[1]) > (def.cols + def.rows) / 2) { cell = c; break; }
    }
    wisps.push({ cell, px: cell[0], py: cell[1], path: [], wait: rand() * 1.5, phase: rand() * 6.28 });
  }
  run.level = levelIdx;
  run.maze = maze; run.def = def; run.exit = exit;
  run.shards = shards.map(([x, y]) => ({ x, y, taken: false }));
  run.wisps = wisps;
  run.player = { cell: [0, 0], px: 0, py: 0, dir: [1, 0], moving: null, queue: [], face: 1 };
  run.checkpoint = [0, 0];
  run.explored = new Set();
  run.time = 0; run.steps = 0; run.penalty = 0; run.invuln = 0;
  run.par = Math.round(solutionLength * 1.15 + def.cols * 2);
  run.gateOpen = false;
  reveal(run, 0, 0);
  say(run, `Chart ${def.name}. Find 3 moon shards, then reach the gate.`);
  return run;
}

function say(run, text) { run.message = text; run.messageT = 6; statusEl.textContent = text; }

function reveal(run, cx, cy) {
  for (let y = cy - 2; y <= cy + 2; y++) {
    for (let x = cx - 2; x <= cx + 2; x++) {
      if (x < 0 || y < 0 || x >= run.maze.width || y >= run.maze.height) continue;
      if (Math.hypot(x - cx, y - cy) <= 2.3) run.explored.add(y * run.maze.width + x);
    }
  }
}

function tile(run) {
  return Math.min(VIEW.w / run.maze.width, VIEW.h / run.maze.height);
}
function origin(run) {
  const t = tile(run);
  return [VIEW.x + (VIEW.w - t * run.maze.width) / 2, VIEW.y + (VIEW.h - t * run.maze.height) / 2, t];
}
const cellPx = (run, x, y) => { const [ox, oy, t] = origin(run); return [ox + (x + 0.5) * t, oy + (y + 0.5) * t, t]; };

function fmt(sec) {
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

// ---------- movement ----------
function tryStep(run, dx, dy) {
  const p = run.player;
  const [x, y] = p.cell;
  const open = neighbours(run.maze, x, y).some(([nx, ny]) => nx === x + dx && ny === y + dy);
  if (!open) { sfx.bump(); return false; }
  p.moving = { from: [x, y], to: [x + dx, y + dy], t: 0 };
  p.dir = [dx, dy];
  if (dx) p.face = dx;
  return true;
}

function arrive(run) {
  const p = run.player;
  p.cell = p.moving.to; p.moving = null;
  p.px = p.cell[0]; p.py = p.cell[1];
  run.steps++;
  reveal(run, p.cell[0], p.cell[1]);
  if (run.steps % 2 === 0) sfx.step();
  const shard = run.shards.find((s) => !s.taken && s.x === p.cell[0] && s.y === p.cell[1]);
  if (shard) {
    shard.taken = true;
    run.checkpoint = [...p.cell];
    const got = run.shards.filter((s) => s.taken).length;
    burst(run, p.cell[0], p.cell[1], run.def.accent, 26);
    sfx.shard(got);
    if (got === run.shards.length) {
      run.gateOpen = true;
      say(run, 'The gate unseals with a deep chime. Run for the light!');
      sfx.gateOpen();
      burst(run, run.exit[0], run.exit[1], run.def.glow, 40);
    } else say(run, `Moon shard ${got} of 3. The map remembers this place.`);
  }
  if (p.cell[0] === run.exit[0] && p.cell[1] === run.exit[1]) {
    if (run.gateOpen) finishLevel(run);
    else say(run, `The gate is sealed: ${run.shards.filter((s) => !s.taken).length} shard(s) still missing.`);
  }
}

function finishLevel(run) {
  run.levelTimes[run.level] = run.time + run.penalty;
  run.totalTime += run.time + run.penalty;
  run.totalSteps += run.steps;
  burst(run, run.exit[0], run.exit[1], '#ffffff', 60);
  if (run.level >= LEVELS.length - 1) {
    run.phase = 'victory';
    sfx.win();
    if (!run.best || run.totalTime < run.best) {
      run.best = run.totalTime;
      try { localStorage.setItem('lumen-maze-best', String(Math.round(run.totalTime))); } catch { /* private mode */ }
    }
    say(run, `All three mazes charted in ${fmt(run.totalTime)}.`);
  } else {
    run.phase = 'levelclear';
    sfx.win();
    say(run, `${run.def.name} charted in ${fmt(run.time + run.penalty)}.`);
  }
}

function burst(run, cx, cy, color, n) {
  const [px, py] = cellPx(run, cx, cy);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.28, v = 30 + Math.random() * 130;
    particles.push({ x: px, y: py, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, life: 0.9 + Math.random() * 0.6, color, r: 1.5 + Math.random() * 2.5 });
  }
}

function update(run, dt) {
  if (run.messageT > 0) run.messageT -= dt;
  particles = particles.filter((pt) => (pt.life -= dt) > 0);
  for (const pt of particles) { pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 160 * dt; }
  if (run.phase !== 'play' || run.paused) return;
  run.time += dt;
  if (run.invuln > 0) run.invuln -= dt;

  const p = run.player;
  if (!p.moving && p.queue.length) {
    const [nx, ny] = p.queue[0];
    if (tryStep(run, nx - p.cell[0], ny - p.cell[1])) p.queue.shift();
    else p.queue = [];
  }
  if (p.moving) {
    p.moving.t += dt * 5.2; // cells per second
    const t = Math.min(1, p.moving.t);
    p.px = p.moving.from[0] + (p.moving.to[0] - p.moving.from[0]) * t;
    p.py = p.moving.from[1] + (p.moving.to[1] - p.moving.from[1]) * t;
    if (t >= 1) arrive(run);
  }

  for (const wisp of run.wisps) {
    wisp.phase += dt * 3;
    if (wisp.wait > 0) { wisp.wait -= dt; continue; }
    if (!wisp.path.length) {
      // Drift toward a random charted-or-not cell; chase when close.
      const dist = Math.abs(wisp.cell[0] - p.cell[0]) + Math.abs(wisp.cell[1] - p.cell[1]);
      const target = dist <= 5 && Math.random() < 0.75
        ? p.cell
        : [Math.floor(Math.random() * run.maze.width), Math.floor(Math.random() * run.maze.height)];
      wisp.path = findPath(run.maze, wisp.cell[0], wisp.cell[1], target[0], target[1]) || [];
      if (!wisp.path.length) wisp.wait = 0.6;
    }
    if (wisp.path.length) {
      const [nx, ny] = wisp.path[0];
      const dx = nx - wisp.px, dy = ny - wisp.py;
      const d = Math.hypot(dx, dy);
      const step = dt * 2.1;
      if (d <= step) { wisp.px = nx; wisp.py = ny; wisp.cell = [nx, ny]; wisp.path.shift(); }
      else { wisp.px += (dx / d) * step; wisp.py += (dy / d) * step; }
    }
    if (run.invuln <= 0 && Math.hypot(wisp.px - p.px, wisp.py - p.py) < 0.45) {
      run.penalty += 10;
      run.invuln = 2.5;
      p.cell = [...run.checkpoint]; p.px = p.cell[0]; p.py = p.cell[1];
      p.moving = null; p.queue = [];
      reveal(run, p.cell[0], p.cell[1]);
      burst(run, p.cell[0], p.cell[1], '#c9a7ff', 30);
      sfx.wisp();
      say(run, 'A wisp brushes your lantern out! +10s — back to your last shard.');
    }
  }
}

// ---------- drawing ----------
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawBackground(run, now) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, run.def.sky[0]); g.addColorStop(1, run.def.sky[1]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // Drifting motes / stars, deterministic so screenshots are stable.
  for (let i = 0; i < 90; i++) {
    const x = hash2(i, 3, run.seed) * W;
    const y = (hash2(i, 7, run.seed) * H + now * (4 + hash2(i, 9) * 8)) % H;
    ctx.globalAlpha = 0.12 + 0.25 * Math.abs(Math.sin(now * 0.8 + i));
    ctx.fillStyle = run.def.decor;
    ctx.beginPath(); ctx.arc(x, y, 1 + hash2(i, 11) * 1.6, 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawMaze(run, now) {
  const [ox, oy, t] = origin(run);
  const { width: mw, height: mh, walls } = run.maze;
  // Plinth under the maze.
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 28; ctx.shadowOffsetY = 10;
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  roundRect(ox - 12, oy - 12, mw * t + 24, mh * t + 24, 18); ctx.fill();
  ctx.restore();

  for (let y = 0; y < mh; y++) {
    for (let x = 0; x < mw; x++) {
      const seen = run.explored.has(y * mw + x);
      const px = ox + x * t, py = oy + y * t;
      ctx.fillStyle = seen ? run.def.floor[(x + y) % 2] : 'rgba(6,10,14,0.88)';
      ctx.fillRect(px, py, t + 0.5, t + 0.5);
      if (!seen) continue;
      // Stone speckle + occasional carved rune / sprout.
      const h1 = hash2(x, y, run.seed);
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      ctx.beginPath(); ctx.arc(px + t * (0.25 + h1 * 0.5), py + t * (0.3 + hash2(y, x) * 0.45), t * 0.05, 0, 6.29); ctx.fill();
      if (h1 > 0.86) {
        ctx.strokeStyle = run.def.decor; ctx.globalAlpha = 0.5; ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(px + t * 0.5, py + t * 0.72);
        ctx.quadraticCurveTo(px + t * 0.42, py + t * 0.45, px + t * 0.34, py + t * 0.34);
        ctx.moveTo(px + t * 0.5, py + t * 0.72);
        ctx.quadraticCurveTo(px + t * 0.6, py + t * 0.45, px + t * 0.68, py + t * 0.32);
        ctx.stroke(); ctx.globalAlpha = 1;
      }
    }
  }

  // Click-target highlight.
  if (mouse.cell && run.phase === 'play') {
    const [cx, cy] = mouse.cell;
    if (run.explored.has(cy * mw + cx)) {
      ctx.strokeStyle = run.def.accent; ctx.lineWidth = 2;
      roundRect(ox + cx * t + 3, oy + cy * t + 3, t - 6, t - 6, 6); ctx.stroke();
    }
  }
  // Planned route dots.
  ctx.fillStyle = run.def.accent;
  for (const [x, y] of run.player.queue) {
    ctx.globalAlpha = 0.55;
    ctx.beginPath(); ctx.arc(ox + (x + 0.5) * t, oy + (y + 0.5) * t, 3, 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;

  drawGoals(run, now);
  drawWalls(run, ox, oy, t, walls);
  for (const wisp of run.wisps) drawWisp(run, wisp, now);
  drawPlayer(run, now);
}

function drawWalls(run, ox, oy, t, walls) {
  const { width: mw, height: mh } = run.maze;
  const segs = [];
  for (let y = 0; y < mh; y++) {
    for (let x = 0; x < mw; x++) {
      const w = walls[y * mw + x];
      const seen = run.explored.has(y * mw + x);
      if (w & 1) segs.push([x, y, x + 1, y, seen]);       // north
      if (w & 8) segs.push([x, y, x, y + 1, seen]);       // west
      if (y === mh - 1 && (w & 4)) segs.push([x, y + 1, x + 1, y + 1, seen]);
      if (x === mw - 1 && (w & 2)) segs.push([x + 1, y, x + 1, y + 1, seen]);
    }
  }
  ctx.lineCap = 'round';
  for (const pass of [0, 1, 2]) {
    for (const [x1, y1, x2, y2, seen] of segs) {
      if (pass === 0) { ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = t * 0.34; }
      else if (pass === 1) { ctx.strokeStyle = seen ? run.def.wall : 'rgba(90,110,120,0.20)'; ctx.lineWidth = t * 0.30; }
      else { ctx.strokeStyle = seen ? run.def.wallTop : 'rgba(140,165,175,0.16)'; ctx.lineWidth = t * 0.13; }
      const lift = pass === 2 ? -t * 0.07 : pass === 0 ? t * 0.05 : 0;
      ctx.beginPath();
      ctx.moveTo(ox + x1 * t, oy + y1 * t + lift);
      ctx.lineTo(ox + x2 * t, oy + y2 * t + lift);
      ctx.stroke();
    }
  }
  // Moss / ember flecks along seen walls.
  ctx.fillStyle = run.def.decor;
  for (const [x1, y1, x2, y2, seen] of segs) {
    if (!seen) continue;
    const h = hash2(x1 * 3 + x2, y1 * 5 + y2, run.seed);
    if (h < 0.55) continue;
    ctx.globalAlpha = 0.35 + h * 0.4;
    ctx.beginPath();
    ctx.arc(ox + (x1 + (x2 - x1) * h) * t, oy + (y1 + (y2 - y1) * h) * t - t * 0.08, 2.2, 0, 6.29);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawGoals(run, now) {
  const [ox, oy, t] = origin(run);
  // Exit gate: a ring of light, chained until the shards are gathered.
  const [ex, ey] = run.exit;
  const gx = ox + (ex + 0.5) * t, gy = oy + (ey + 0.5) * t;
  const seenGate = run.explored.has(ey * run.maze.width + ex);
  const pulse = 1 + Math.sin(now * 2.4) * 0.06;
  if (!seenGate && !run.gateOpen) { /* gate stays hidden until charted */ }
  else {
  ctx.save();
  if (seenGate || run.gateOpen) {
    const glow = ctx.createRadialGradient(gx, gy, 2, gx, gy, t * 1.5);
    glow.addColorStop(0, run.gateOpen ? 'rgba(255,240,190,0.85)' : 'rgba(160,170,255,0.4)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(gx, gy, t * 1.5, 0, 6.29); ctx.fill();
  }
  ctx.translate(gx, gy); ctx.scale(pulse, pulse);
  ctx.lineWidth = Math.max(3, t * 0.11);
  ctx.strokeStyle = run.gateOpen ? '#ffe9a8' : 'rgba(170,180,220,0.75)';
  ctx.beginPath(); ctx.arc(0, 0, t * 0.34, 0, 6.29); ctx.stroke();
  ctx.strokeStyle = run.gateOpen ? run.def.accent : 'rgba(120,130,180,0.6)';
  ctx.setLineDash([5, 6]); ctx.lineDashOffset = -now * 18;
  ctx.beginPath(); ctx.arc(0, 0, t * 0.44, 0, 6.29); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = run.gateOpen ? '#fff7dd' : 'rgba(200,210,240,0.8)';
  ctx.font = `700 ${Math.round(t * 0.42)}px Georgia, serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(run.gateOpen ? '✦' : '✧', 0, 1);
  ctx.restore();
  if (!run.gateOpen && seenGate) {
    ctx.fillStyle = 'rgba(230,235,255,0.9)';
    ctx.font = '600 11px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('SEALED GATE', gx, gy + t * 0.62);
  }
  if (run.gateOpen) {
    ctx.fillStyle = '#ffe9a8';
    ctx.font = '700 11px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('EXIT — RUN!', gx, gy + t * 0.62);
  }
  }

  // Moon shards: floating crystals with a light beam.
  for (const s of run.shards) {
    if (s.taken || !run.explored.has(s.y * run.maze.width + s.x)) continue;
    const sx = ox + (s.x + 0.5) * t;
    const sy = oy + (s.y + 0.5) * t + Math.sin(now * 2 + s.x) * 3;
    const beam = ctx.createLinearGradient(sx, sy - t, sx, sy);
    beam.addColorStop(0, 'rgba(255,225,150,0)');
    beam.addColorStop(1, 'rgba(255,225,150,0.35)');
    ctx.fillStyle = beam;
    ctx.fillRect(sx - 3, sy - t, 6, t);
    ctx.save();
    ctx.translate(sx, sy); ctx.rotate(Math.sin(now * 1.6 + s.y) * 0.25);
    ctx.shadowColor = run.def.accent; ctx.shadowBlur = 16;
    ctx.fillStyle = run.def.accent;
    ctx.beginPath();
    ctx.moveTo(0, -t * 0.30); ctx.lineTo(t * 0.18, 0); ctx.lineTo(0, t * 0.34); ctx.lineTo(-t * 0.18, 0);
    ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.beginPath();
    ctx.moveTo(0, -t * 0.30); ctx.lineTo(t * 0.09, 0); ctx.lineTo(0, t * 0.12); ctx.lineTo(-t * 0.09, 0);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}

function drawWisp(run, wisp, now) {
  const [ox, oy, t] = origin(run);
  if (!run.explored.has(Math.round(wisp.py) * run.maze.width + Math.round(wisp.px))) return;
  const x = ox + (wisp.px + 0.5) * t;
  const y = oy + (wisp.py + 0.5) * t + Math.sin(wisp.phase) * 3;
  ctx.save();
  const glow = ctx.createRadialGradient(x, y, 2, x, y, t * 0.85);
  glow.addColorStop(0, 'rgba(196,167,255,0.55)');
  glow.addColorStop(1, 'rgba(120,80,220,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(x, y, t * 0.85, 0, 6.29); ctx.fill();
  ctx.translate(x, y);
  ctx.fillStyle = '#b794ff';
  ctx.beginPath();
  ctx.moveTo(0, -t * 0.34);
  ctx.quadraticCurveTo(t * 0.30, -t * 0.05, t * 0.20, t * 0.30);
  ctx.quadraticCurveTo(t * 0.08, t * 0.16, 0, t * 0.34);
  ctx.quadraticCurveTo(-t * 0.08, t * 0.16, -t * 0.20, t * 0.30);
  ctx.quadraticCurveTo(-t * 0.30, -t * 0.05, 0, -t * 0.34);
  ctx.fill();
  ctx.fillStyle = '#241243';
  ctx.beginPath(); ctx.arc(-t * 0.09, -t * 0.06, t * 0.045, 0, 6.29); ctx.fill();
  ctx.beginPath(); ctx.arc(t * 0.09, -t * 0.06, t * 0.045, 0, 6.29); ctx.fill();
  ctx.restore();
}

function drawPlayer(run, now) {
  const [ox, oy, t] = origin(run);
  const p = run.player;
  const x = ox + (p.px + 0.5) * t;
  const bob = p.moving ? Math.abs(Math.sin(now * 14)) * 2.5 : Math.sin(now * 2.2) * 1.2;
  const y = oy + (p.py + 0.5) * t - bob;
  ctx.save();
  // Lantern light.
  const glow = ctx.createRadialGradient(x, y, 4, x, y, t * 2.6);
  glow.addColorStop(0, 'rgba(255,214,130,0.34)');
  glow.addColorStop(1, 'rgba(255,214,130,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(x, y, t * 2.6, 0, 6.29); ctx.fill();
  if (run.invuln > 0 && Math.floor(now * 8) % 2 === 0) ctx.globalAlpha = 0.45;
  ctx.translate(x, y);
  // Shadow, cloak, hood, face, scarf, lantern.
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(0, t * 0.36 + bob, t * 0.24, t * 0.09, 0, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#f2b04e';
  ctx.beginPath();
  ctx.moveTo(0, -t * 0.40);
  ctx.quadraticCurveTo(t * 0.34, -t * 0.18, t * 0.27, t * 0.36);
  ctx.quadraticCurveTo(0, t * 0.46, -t * 0.27, t * 0.36);
  ctx.quadraticCurveTo(-t * 0.34, -t * 0.18, 0, -t * 0.40);
  ctx.fill();
  ctx.fillStyle = '#d98a2b';
  ctx.beginPath(); ctx.arc(0, -t * 0.20, t * 0.21, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#ffe3c2';
  ctx.beginPath(); ctx.arc(p.face * t * 0.03, -t * 0.17, t * 0.145, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#33241a';
  ctx.beginPath(); ctx.arc(p.face * t * 0.08, -t * 0.19, t * 0.028, 0, 6.29); ctx.fill();
  ctx.fillStyle = '#2e7d8c';
  roundRect(-t * 0.17, -t * 0.045, t * 0.34, t * 0.11, t * 0.05); ctx.fill();
  const lx = p.face * t * 0.34, ly = t * 0.10 + Math.sin(now * 3) * 1.5;
  ctx.strokeStyle = '#5a3d1e'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(p.face * t * 0.16, t * 0.02); ctx.lineTo(lx, ly - t * 0.10); ctx.stroke();
  ctx.fillStyle = '#fff2c4';
  ctx.shadowColor = '#ffd166'; ctx.shadowBlur = 14;
  roundRect(lx - t * 0.07, ly - t * 0.09, t * 0.14, t * 0.18, 3); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.restore();
}

function panel(x, y, w, h, fill = 'rgba(8,14,20,0.72)') {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 16; ctx.shadowOffsetY = 5;
  ctx.fillStyle = fill;
  roundRect(x, y, w, h, 16); ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 1;
  roundRect(x, y, w, h, 16); ctx.stroke();
}

function drawHud(run, now) {
  // Top bar.
  ctx.fillStyle = '#fff6e0';
  ctx.font = '700 34px Georgia, serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillText('LUMEN MAZE', 28, 50);
  ctx.font = '600 15px system-ui, sans-serif'; ctx.fillStyle = run.def.decor;
  ctx.fillText(run.def.name, 300, 50);
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255,246,224,0.85)';
  ctx.font = '600 14px system-ui, sans-serif';
  ctx.fillText(run.best ? `Best full run ${fmt(run.best)}` : 'Three mazes · three shards each · one gate', W - 28, 50);

  panel(PANEL.x, PANEL.y, PANEL.w, PANEL.h);
  const x = PANEL.x + 22;
  let y = PANEL.y + 42;
  ctx.textAlign = 'left';
  ctx.fillStyle = run.def.decor; ctx.font = '700 13px system-ui, sans-serif';
  ctx.fillText('RUN TIMER', x, y);
  ctx.fillText('STEPS', x + 150, y);
  y += 40;
  ctx.fillStyle = '#ffffff'; ctx.font = '700 38px ui-monospace, monospace';
  ctx.fillText(fmt(run.time + run.penalty), x, y);
  ctx.fillText(String(run.steps), x + 150, y);
  y += 24;
  ctx.font = '600 13px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fillText(`Par ${fmt(run.par)}${run.penalty ? ` · wisp penalty +${run.penalty}s` : ''}`, x, y);

  // Shards.
  y += 34;
  ctx.fillStyle = run.def.decor; ctx.font = '700 13px system-ui, sans-serif';
  ctx.fillText('MOON SHARDS', x, y);
  run.shards.forEach((s, i) => {
    const sx = x + 128 + i * 34, sy = y - 6;
    ctx.save(); ctx.translate(sx, sy);
    ctx.fillStyle = s.taken ? run.def.accent : 'rgba(255,255,255,0.18)';
    if (s.taken) { ctx.shadowColor = run.def.accent; ctx.shadowBlur = 10; }
    ctx.beginPath();
    ctx.moveTo(0, -12); ctx.lineTo(8, 0); ctx.lineTo(0, 14); ctx.lineTo(-8, 0);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  });
  ctx.fillStyle = run.gateOpen ? '#ffe9a8' : 'rgba(255,255,255,0.7)';
  ctx.font = '700 12px system-ui, sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(run.gateOpen ? 'GATE OPEN ✦' : 'GATE SEALED', PANEL.x + PANEL.w - 22, y);
  ctx.textAlign = 'left';

  // Minimap: the chart that fills as you walk.
  y += 22;
  const mapW = PANEL.w - 44, mapH = 196;
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  roundRect(x, y, mapW, mapH, 10); ctx.fill();
  const cw = mapW / run.maze.width, ch = mapH / run.maze.height;
  for (let cy = 0; cy < run.maze.height; cy++) {
    for (let cx = 0; cx < run.maze.width; cx++) {
      if (!run.explored.has(cy * run.maze.width + cx)) continue;
      ctx.fillStyle = 'rgba(190,230,205,0.75)';
      ctx.fillRect(x + cx * cw + 0.5, y + cy * ch + 0.5, cw - 1, ch - 1);
    }
  }
  const dot = (cx, cy, color, r) => {
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(x + (cx + 0.5) * cw, y + (cy + 0.5) * ch, r, 0, 6.29); ctx.fill();
  };
  for (const s of run.shards) if (!s.taken && run.explored.has(s.y * run.maze.width + s.x)) dot(s.x, s.y, run.def.accent, 4);
  if (run.explored.has(run.exit[1] * run.maze.width + run.exit[0]) || run.gateOpen) dot(run.exit[0], run.exit[1], '#ffe9a8', 5);
  dot(run.player.px, run.player.py, '#ffffff', 4.5);
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  roundRect(x, y, mapW, mapH, 10); ctx.stroke();
  y += mapH + 24;
  const pct = Math.round((run.explored.size / (run.maze.width * run.maze.height)) * 100);
  ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillText(`Charted ${pct}% of the maze`, x, y);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  roundRect(x + 170, y - 10, 122, 8, 4); ctx.fill();
  ctx.fillStyle = run.def.glow;
  roundRect(x + 170, y - 10, 122 * pct / 100, 8, 4); ctx.fill();

  // Compass to the nearest unclaimed shard, else the gate.
  y += 36;
  const targets = run.shards.filter((s) => !s.taken);
  const target = targets.length
    ? targets.reduce((a, b) => (Math.hypot(a.x - run.player.px, a.y - run.player.py) < Math.hypot(b.x - run.player.px, b.y - run.player.py) ? a : b))
    : { x: run.exit[0], y: run.exit[1] };
  const ang = Math.atan2(target.y - run.player.py, target.x - run.player.px);
  ctx.save(); ctx.translate(x + 18, y - 6);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, 0, 16, 0, 6.29); ctx.stroke();
  ctx.rotate(ang);
  ctx.fillStyle = run.def.accent;
  ctx.beginPath(); ctx.moveTo(13, 0); ctx.lineTo(-6, -5); ctx.lineTo(-2, 0); ctx.lineTo(-6, 5); ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillText(targets.length ? 'Lantern leans toward a shard' : 'Lantern leans toward the gate', x + 46, y);

  // Message + controls.
  y += 30;
  ctx.fillStyle = run.messageT > 0 ? '#fff3cf' : 'rgba(255,255,255,0.55)';
  ctx.font = '600 14px system-ui, sans-serif';
  wrapText(run.message, x, y, PANEL.w - 44, 19, 3);
  ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.font = '500 12.5px system-ui, sans-serif';
  const controls = ['WASD / arrows — walk', 'Click a charted cell — pathfind there', 'P pause · R restart maze · H help'];
  controls.forEach((line, i) => ctx.fillText(line, x, PANEL.y + PANEL.h - 58 + i * 19));
}

function wrapText(text, x, y, maxW, lh, maxLines) {
  const words = text.split(' ');
  let line = '', lines = 0;
  for (const word of words) {
    if (ctx.measureText(`${line} ${word}`).width > maxW && line) {
      ctx.fillText(line, x, y + lines * lh); lines++;
      if (lines >= maxLines) return;
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line && lines < maxLines) ctx.fillText(line, x, y + lines * lh);
}

function button(x, y, w, h, label, action, primary = true) {
  buttons.push({ x, y, w, h, action });
  ctx.fillStyle = primary ? '#ffd166' : 'rgba(255,255,255,0.14)';
  roundRect(x, y, w, h, 12); ctx.fill();
  ctx.fillStyle = primary ? '#3a2703' : '#ffffff';
  ctx.font = '700 17px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(label, x + w / 2, y + h / 2 + 1);
  ctx.textBaseline = 'alphabetic';
}

function drawOverlay(run, now) {
  if (run.phase === 'play' && !run.paused && !run.help) return;
  ctx.fillStyle = 'rgba(4,8,12,0.62)';
  ctx.fillRect(0, 0, W, H);
  const bw = 620, bh = run.phase === 'title' ? 470 : 400;
  const bx = (W - bw) / 2, by = (H - bh) / 2;
  panel(bx, by, bw, bh, 'rgba(10,18,24,0.94)');
  ctx.textAlign = 'center';
  if (run.phase === 'title') {
    ctx.fillStyle = run.def.accent; ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillText('✦  A TIMED LABYRINTH OF MOON SHARDS  ✦', W / 2, by + 52);
    ctx.fillStyle = '#fff6e0'; ctx.font = '700 64px Georgia, serif';
    ctx.fillText('LUMEN MAZE', W / 2, by + 122);
    ctx.fillStyle = 'rgba(255,255,255,0.88)'; ctx.font = '500 17px system-ui, sans-serif';
    const lines = [
      'Chart three living mazes. Your map fills as you walk —',
      'unexplored halls stay dark, so trust the chart you draw.',
      'Gather 3 moon shards in each maze to unseal its gate,',
      'then run for the light. Wisps send you back to your',
      'last shard and add 10 seconds. Beat par, if you can.',
    ];
    lines.forEach((l, i) => ctx.fillText(l, W / 2, by + 168 + i * 26));
    ctx.fillStyle = run.def.decor; ctx.font = '600 14px system-ui, sans-serif';
    ctx.fillText('WASD / arrows to walk · click a charted cell to pathfind · P pause', W / 2, by + 322);
    button(W / 2 - 130, by + 348, 260, 54, '▶  Begin charting', () => startPlay(run));
    ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = '500 13px system-ui, sans-serif';
    ctx.fillText(run.best ? `Best full run ${fmt(run.best)} · press Enter` : 'Press Enter to begin', W / 2, by + 438);
  } else if (run.phase === 'levelclear') {
    ctx.fillStyle = '#fff6e0'; ctx.font = '700 42px Georgia, serif';
    ctx.fillText('Maze charted ✦', W / 2, by + 78);
    ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.font = '500 18px system-ui, sans-serif';
    ctx.fillText(`${run.def.name}`, W / 2, by + 122);
    ctx.fillText(`Time ${fmt(run.time + run.penalty)} · par ${fmt(run.par)} · ${run.steps} steps`, W / 2, by + 156);
    ctx.fillText(stars(run.time + run.penalty, run.par), W / 2, by + 196);
    ctx.fillText(`Next: ${LEVELS[run.level + 1].name} — larger, darker, more wisps.`, W / 2, by + 238);
    button(W / 2 - 130, by + 272, 260, 54, 'Enter the next maze →', () => {
      loadLevel(run, run.level + 1); run.phase = 'play'; startPad(run.def.root);
    });
  } else if (run.phase === 'victory') {
    ctx.fillStyle = '#ffe9a8'; ctx.font = '700 46px Georgia, serif';
    ctx.fillText('✦ The Observatory Opens ✦', W / 2, by + 80);
    ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.font = '500 18px system-ui, sans-serif';
    run.levelTimes.forEach((t, i) => ctx.fillText(`${LEVELS[i].name} — ${fmt(t)}`, W / 2, by + 132 + i * 30));
    ctx.font = '700 24px system-ui, sans-serif'; ctx.fillStyle = '#ffffff';
    ctx.fillText(`Full run ${fmt(run.totalTime)} · ${run.totalSteps} steps`, W / 2, by + 244);
    ctx.font = '500 15px system-ui, sans-serif'; ctx.fillStyle = run.def.decor;
    ctx.fillText(run.best && Math.round(run.totalTime) <= Math.round(run.best) ? 'A new best run for the chart-room wall.' : `Best ${fmt(run.best || run.totalTime)}`, W / 2, by + 276);
    button(W / 2 - 150, by + 304, 300, 54, '↻  Chart new mazes', () => {
      const fresh = newRun((Date.now() % 100000) + 1);
      Object.assign(run, fresh); loadLevel(run, 0); run.phase = 'play'; startPad(run.def.root);
    });
  } else if (run.paused || run.help) {
    ctx.fillStyle = '#fff6e0'; ctx.font = '700 38px Georgia, serif';
    ctx.fillText(run.help ? 'How to chart' : 'Paused', W / 2, by + 72);
    ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.font = '500 16.5px system-ui, sans-serif';
    const lines = [
      'Walk with WASD or the arrow keys. Click any charted',
      'cell and the cartographer pathfinds there; a new click',
      'or key press takes over instantly.',
      '',
      'Dark cells are uncharted. Walking reveals the halls',
      'around you on the map (right). Moon shards ◆ unseal',
      'the gate ✦. A wisp touch costs +10s and returns you',
      'to your last shard. Finish all three mazes fast.',
    ];
    lines.forEach((l, i) => ctx.fillText(l, W / 2, by + 122 + i * 25));
    button(W / 2 - 110, by + 322, 220, 50, 'Resume', () => { run.paused = false; run.help = false; });
  }
}

function stars(time, par) {
  if (time <= par) return '★★★  Under par — master cartographer';
  if (time <= par * 1.5) return '★★☆  A fine chart';
  return '★☆☆  Charted, wisps and all';
}

function startPlay(run) {
  ensureAudio();
  run.phase = 'play';
  startPad(run.def.root);
  sfx.click();
}

function draw(run, now) {
  buttons = [];
  drawBackground(run, now);
  drawMaze(run, now);
  drawHud(run, now);
  // Particles above everything in the maze.
  for (const pt of particles) {
    ctx.globalAlpha = Math.max(0, Math.min(1, pt.life));
    ctx.fillStyle = pt.color;
    ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, 6.29); ctx.fill();
  }
  ctx.globalAlpha = 1;
  drawOverlay(run, now);
}

// ---------- input ----------
const KEY_DIRS = {
  ArrowUp: [0, -1], KeyW: [0, -1], ArrowDown: [0, 1], KeyS: [0, 1],
  ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0],
};
let heldDir = null;

window.addEventListener('keydown', (e) => {
  const run = state;
  if (KEY_DIRS[e.code]) {
    e.preventDefault();
    heldDir = KEY_DIRS[e.code];
    if (run.phase === 'play' && !run.paused) {
      run.player.queue = [];
      if (!run.player.moving) tryStep(run, heldDir[0], heldDir[1]);
    }
    return;
  }
  if (e.code === 'Enter' || e.code === 'Space') {
    e.preventDefault();
    if (run.phase === 'title') startPlay(run);
    else if (run.phase === 'levelclear') { loadLevel(run, run.level + 1); run.phase = 'play'; startPad(run.def.root); }
    else if (run.phase === 'victory') {
      const fresh = newRun((Date.now() % 100000) + 1);
      Object.assign(run, fresh); loadLevel(run, 0); run.phase = 'play'; startPad(run.def.root);
    }
  } else if (e.code === 'KeyP' || e.code === 'Escape') {
    if (run.phase === 'play') { run.paused = !run.paused; run.help = false; }
  } else if (e.code === 'KeyH') {
    if (run.phase === 'play') { run.help = !run.help; run.paused = run.help; }
  } else if (e.code === 'KeyR') {
    if (run.phase === 'play') { const lvl = run.level; loadLevel(run, lvl); say(run, 'Maze redrawn. The wisps pretend not to notice.'); }
  }
});
window.addEventListener('keyup', (e) => {
  if (KEY_DIRS[e.code] && heldDir === KEY_DIRS[e.code]) heldDir = null;
});

function canvasPos(e) {
  const r = canvas.getBoundingClientRect();
  return [(e.clientX - r.left) * (W / r.width), (e.clientY - r.top) * (H / r.height)];
}
canvas.addEventListener('mousemove', (e) => {
  const [mx, my] = canvasPos(e);
  mouse.x = mx; mouse.y = my;
  const [ox, oy, t] = origin(state);
  const cx = Math.floor((mx - ox) / t), cy = Math.floor((my - oy) / t);
  mouse.cell = cx >= 0 && cy >= 0 && cx < state.maze.width && cy < state.maze.height ? [cx, cy] : null;
});
canvas.addEventListener('click', (e) => {
  const [mx, my] = canvasPos(e);
  ensureAudio();
  for (const b of buttons) {
    if (mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h) { b.action(); return; }
  }
  const run = state;
  if (run.phase !== 'play' || run.paused || !mouse.cell) return;
  const [cx, cy] = mouse.cell;
  if (!run.explored.has(cy * run.maze.width + cx)) {
    say(run, 'That hall is uncharted — walk closer to reveal it first.');
    return;
  }
  const from = run.player.moving ? run.player.moving.to : run.player.cell;
  const path = findPath(run.maze, from[0], from[1], cx, cy);
  if (path) { run.player.queue = path; sfx.click(); }
});

// Hold-to-walk: keep stepping while a direction key is held.
setInterval(() => {
  const run = state;
  if (!run || run.phase !== 'play' || run.paused || !heldDir) return;
  if (!run.player.moving && !run.player.queue.length) tryStep(run, heldDir[0], heldDir[1]);
}, 60);

// ---------- staged screenshot scenes (real state, arranged) ----------
function stageShot(name, seed) {
  const run = newRun(seed);
  if (name === 'ember') {
    loadLevel(run, 1);
    run.phase = 'play';
    exploreAlong(run, 0.55);
    run.shards[0].taken = true; run.shards[1].taken = true;
    run.time = 74; run.steps = 96;
    say(run, 'Two shards gathered. The vault breathes heat.');
  } else if (name === 'victory') {
    loadLevel(run, 2);
    exploreAlong(run, 0.8);
    run.shards.forEach((s) => { s.taken = true; });
    run.gateOpen = true;
    run.levelTimes = [96, 141, 188];
    run.totalTime = 425; run.totalSteps = 512; run.best = 425;
    run.phase = 'victory';
  } else if (name === 'map') {
    loadLevel(run, 0);
    run.phase = 'play';
    exploreAlong(run, 0.92);
    run.shards[0].taken = true;
    run.time = 83; run.steps = 121;
    say(run, 'The chart fills in — one shard left, gate still sealed.');
  } else { // cover
    loadLevel(run, 0);
    run.phase = 'play';
    exploreAlong(run, 0.62);
    run.shards[0].taken = true;
    run.time = 47; run.steps = 68;
    say(run, 'Moon shard 1 of 3. The map remembers this place.');
  }
  return run;
}

// Walk the solution-ish route revealing cells, park the player mid-maze.
function exploreAlong(run, fraction) {
  const route = findPath(run.maze, 0, 0, run.exit[0], run.exit[1]) || [];
  const upto = Math.max(4, Math.floor(route.length * fraction));
  for (let i = 0; i < upto; i++) reveal(run, route[i][0], route[i][1]);
  // Side branches too, so the chart looks honestly explored.
  for (let i = 0; i < upto; i += 3) {
    for (const [nx, ny] of neighbours(run.maze, route[i][0], route[i][1])) reveal(run, nx, ny);
  }
  const park = route[Math.min(upto - 1, route.length - 1)] || [2, 2];
  run.player.cell = [...park]; run.player.px = park[0]; run.player.py = park[1];
  run.checkpoint = [...park];
  reveal(run, park[0], park[1]);
  // Bring one wisp into view of the player for the frame.
  if (run.wisps[0]) {
    const near = route[Math.min(upto + 3, route.length - 1)] || park;
    run.wisps[0].cell = [...near]; run.wisps[0].px = near[0]; run.wisps[0].py = near[1];
    reveal(run, near[0], near[1]);
  }
}

// ---------- boot ----------
const shot = params.get('shot');
state = shot ? stageShot(shot, baseSeed) : loadLevel(newRun(baseSeed), 0);
if (!shot) {
  // Title backdrop: show a partly-charted maze behind the panel.
  exploreAlong(state, 0.5);
  state.player.cell = [0, 0]; state.player.px = 0; state.player.py = 0;
}
let last = performance.now();
function frame(nowMs) {
  const dt = Math.min(0.05, (nowMs - last) / 1000);
  last = nowMs;
  update(state, dt);
  draw(state, nowMs / 1000);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
