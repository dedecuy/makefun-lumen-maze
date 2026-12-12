// Lumen Maze logic tests: generation, connectivity, goals, pathfinding.
import assert from 'node:assert';
import { generateMaze, placeGoals, findPath, distances, neighbours, mulberry32 } from '../game/src/maze.js';

let checks = 0;
for (const [w, h] of [[17, 13], [21, 15], [25, 17]]) {
  for (let seed = 1; seed <= 40; seed++) {
    const maze = generateMaze(w, h, seed * 7919);
    // Every cell reachable from the start.
    const dist = distances(maze, 0, 0);
    assert.ok([...dist].every((d) => d >= 0), `unreachable cell ${w}x${h} seed ${seed}`);
    // Walls are symmetric between neighbours.
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const wall = maze.walls[y * w + x];
      if (x + 1 < w) assert.equal(Boolean(wall & 2), Boolean(maze.walls[y * w + x + 1] & 8));
      if (y + 1 < h) assert.equal(Boolean(wall & 4), Boolean(maze.walls[(y + 1) * w + x] & 1));
    }
    // Border is closed.
    for (let x = 0; x < w; x++) {
      assert.ok(maze.walls[x] & 1); assert.ok(maze.walls[(h - 1) * w + x] & 4);
    }
    const { exit, shards, solutionLength } = placeGoals(maze, 3, mulberry32(seed));
    assert.equal(shards.length, 3);
    assert.ok(solutionLength >= (w + h) / 2, 'exit should be a real trek');
    const seen = new Set(shards.map(([x, y]) => `${x},${y}`));
    assert.equal(seen.size, 3, 'shards distinct');
    assert.ok(!seen.has('0,0') && !seen.has(`${exit[0]},${exit[1]}`));
    // A route exists start -> each shard -> exit, and path steps are legal.
    let from = [0, 0];
    for (const target of [...shards, exit]) {
      const path = findPath(maze, from[0], from[1], target[0], target[1]);
      assert.ok(path && path.length > 0, 'route exists');
      let cur = from;
      for (const step of path) {
        assert.ok(neighbours(maze, cur[0], cur[1]).some(([nx, ny]) => nx === step[0] && ny === step[1]),
          'path step crosses no wall');
        cur = step;
      }
      assert.deepEqual(cur, target);
      from = target;
    }
    checks++;
  }
}
// Deterministic per seed.
assert.deepEqual(
  [...generateMaze(17, 13, 42).walls],
  [...generateMaze(17, 13, 42).walls],
);
console.log(`all maze tests passed (${checks} mazes)`);
