// Lumen Maze — procedural maze generation and pathfinding (pure, testable).
// A maze is a grid of cells; each cell carries a wall bitmask (N=1,E=2,S=4,W=8).

export const DIRS = [
  { dx: 0, dy: -1, bit: 1, opp: 4, name: 'north' },
  { dx: 1, dy: 0, bit: 2, opp: 8, name: 'east' },
  { dx: 0, dy: 1, bit: 4, opp: 1, name: 'south' },
  { dx: -1, dy: 0, bit: 8, opp: 2, name: 'west' },
];

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash2(x, y, seed = 0) {
  let h = (x * 374761393 + y * 668265263 + seed * 974634211) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Recursive-backtracker maze, then "braided": a share of dead-end walls are
// knocked through so the labyrinth has loops worth choosing between.
export function generateMaze(width, height, seed, braid = 0.22) {
  const rand = mulberry32(seed);
  const walls = new Uint8Array(width * height).fill(15);
  const seen = new Uint8Array(width * height);
  const idx = (x, y) => y * width + x;
  const stack = [[0, 0]];
  seen[0] = 1;
  while (stack.length) {
    const [x, y] = stack[stack.length - 1];
    const options = DIRS.filter((d) => {
      const nx = x + d.dx, ny = y + d.dy;
      return nx >= 0 && ny >= 0 && nx < width && ny < height && !seen[idx(nx, ny)];
    });
    if (!options.length) { stack.pop(); continue; }
    const d = options[Math.floor(rand() * options.length)];
    const nx = x + d.dx, ny = y + d.dy;
    walls[idx(x, y)] &= ~d.bit;
    walls[idx(nx, ny)] &= ~d.opp;
    seen[idx(nx, ny)] = 1;
    stack.push([nx, ny]);
  }
  // Braid: open extra passages, favouring dead ends.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const w = walls[idx(x, y)];
      const open = DIRS.filter((d) => !(w & d.bit)).length;
      const chance = open <= 1 ? braid : braid * 0.25;
      if (rand() > chance) continue;
      const closed = DIRS.filter((d) => {
        const nx = x + d.dx, ny = y + d.dy;
        return (w & d.bit) && nx >= 0 && ny >= 0 && nx < width && ny < height;
      });
      if (!closed.length) continue;
      const d = closed[Math.floor(rand() * closed.length)];
      walls[idx(x, y)] &= ~d.bit;
      walls[idx(x + d.dx, y + d.dy)] &= ~d.opp;
    }
  }
  return { width, height, walls, seed };
}

export function neighbours(maze, x, y) {
  const w = maze.walls[y * maze.width + x];
  const out = [];
  for (const d of DIRS) {
    if (w & d.bit) continue;
    const nx = x + d.dx, ny = y + d.dy;
    if (nx >= 0 && ny >= 0 && nx < maze.width && ny < maze.height) out.push([nx, ny]);
  }
  return out;
}

// Breadth-first distances from a cell; -1 where unreachable (never, in our mazes).
export function distances(maze, sx, sy) {
  const dist = new Int32Array(maze.width * maze.height).fill(-1);
  const queue = [[sx, sy]];
  dist[sy * maze.width + sx] = 0;
  for (let head = 0; head < queue.length; head++) {
    const [x, y] = queue[head];
    for (const [nx, ny] of neighbours(maze, x, y)) {
      if (dist[ny * maze.width + nx] === -1) {
        dist[ny * maze.width + nx] = dist[y * maze.width + x] + 1;
        queue.push([nx, ny]);
      }
    }
  }
  return dist;
}

// Shortest path (list of cells, excluding the start) or null.
export function findPath(maze, sx, sy, tx, ty) {
  if (sx === tx && sy === ty) return [];
  const prev = new Int32Array(maze.width * maze.height).fill(-2);
  const queue = [[sx, sy]];
  prev[sy * maze.width + sx] = -1;
  for (let head = 0; head < queue.length; head++) {
    const [x, y] = queue[head];
    if (x === tx && y === ty) break;
    for (const [nx, ny] of neighbours(maze, x, y)) {
      if (prev[ny * maze.width + nx] === -2) {
        prev[ny * maze.width + nx] = y * maze.width + x;
        queue.push([nx, ny]);
      }
    }
  }
  if (prev[ty * maze.width + tx] === -2) return null;
  const path = [];
  let cur = ty * maze.width + tx;
  while (cur !== -1) {
    path.push([cur % maze.width, Math.floor(cur / maze.width)]);
    cur = prev[cur];
  }
  path.reverse();
  return path.slice(1);
}

// Place the exit at a far cell and `count` moon shards spread over the maze:
// each next shard maximises its distance from the start and earlier shards.
export function placeGoals(maze, count, rand) {
  const fromStart = distances(maze, 0, 0);
  let exit = [maze.width - 1, maze.height - 1], best = -1;
  for (let y = 0; y < maze.height; y++) {
    for (let x = 0; x < maze.width; x++) {
      const d = fromStart[y * maze.width + x];
      if (d > best) { best = d; exit = [x, y]; }
    }
  }
  const shards = [];
  const fields = [fromStart, distances(maze, exit[0], exit[1])];
  for (let i = 0; i < count; i++) {
    let pick = null, pickScore = -1;
    for (let y = 0; y < maze.height; y++) {
      for (let x = 0; x < maze.width; x++) {
        if ((x === 0 && y === 0) || (x === exit[0] && y === exit[1])) continue;
        if (shards.some(([sx, sy]) => sx === x && sy === y)) continue;
        const nearest = Math.min(...fields.map((f) => f[y * maze.width + x]));
        const score = nearest + rand() * 4;
        if (score > pickScore) { pickScore = score; pick = [x, y]; }
      }
    }
    shards.push(pick);
    fields.push(distances(maze, pick[0], pick[1]));
  }
  return { exit, shards, solutionLength: best };
}
