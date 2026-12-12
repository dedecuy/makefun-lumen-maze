// Lumen Maze hand-in: stage the playable game and its screenshots, then
// describe them for the judge with the vendored dossier builder.
import { cp, mkdir, writeFile } from 'node:fs/promises';
import { buildDossier } from './vendor/makefun-game.ts';

const root = new URL('.', import.meta.url);
const stage = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

await mkdir(stage, { recursive: true });
for (const folder of ['game', 'screenshots']) {
  await cp(new URL(folder, root), `${stage}/${folder}`, { recursive: true });
}

const dossier = buildDossier(stage, {
  text_max_bytes: 160 * 1024,
  screenshots: { max: 4, max_bytes: 256 * 1024 },
  game_max_files: 993,
  game_max_bytes: 48 * 1024 * 1024,
  game_path_max_bytes: 1000,
});
await writeFile(`${stage}/dossier.json`, dossier);
console.log(`Lumen Maze staged at ${stage}; dossier is ${dossier.length} bytes.`);
