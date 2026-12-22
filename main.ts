// LANTERN CUP hand-in program (Node 22+, standard library only).
//
// The game itself lives in game/ as plain static files (Canvas 2D, no
// libraries, no network). This program copies game/ and screenshots/ into
// the output directory and writes dossier.json there with the vendored
// make.fun library, so the judges get the playable game, its screenshots
// and a readable summary in one place.
//
// Local check:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Play it:      node serve.ts   then open http://localhost:8080

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const root = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Caps mirror the scorer's gate: at most 4 screenshots of 256 KiB each,
// a bounded game/ tree, and a dossier text budget.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

mkdirSync(out, { recursive: true });
cpSync(join(root, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(root, 'screenshots'))) {
  cpSync(join(root, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

try {
  const dossier = buildDossier(out, caps);
  writeFileSync(join(out, 'dossier.json'), dossier);
  console.log(`LANTERN CUP: game/ + screenshots/ copied to ${out}, dossier.json written (${dossier.length} bytes).`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`LANTERN CUP: dossier refused — ${err.message}`);
  console.error('Fix the item above (screenshot count/size and game/ tree size are the usual caps) and re-run.');
  process.exitCode = 1;
}
