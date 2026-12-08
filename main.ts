// Floodlight Final — entrypoint: stage the game and write its dossier.
//
// Copies game/ and screenshots/ from this repository into the output
// directory, then asks vendor/makefun-game.ts to build dossier.json from
// what was staged. Node 22, standard library only; run as `node main.ts`.
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildDossier,
  DossierError,
  type DossierCaps,
} from './vendor/makefun-game.ts';

/** The repository root: the directory this file lives in. */
const repoDir = dirname(fileURLToPath(import.meta.url));

/** Where the entry goes: MAKEFUN_OUTPUT_DIR, or /output when unset. */
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

/** The scorer's gate caps for this bounty. */
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

/** Copy one top-level directory of the repo into the output, when it exists. */
function stage(name: string): void {
  const source = join(repoDir, name);
  if (existsSync(source)) cpSync(source, join(outputDir, name), { recursive: true });
}

mkdirSync(outputDir, { recursive: true });
stage('game');
stage('screenshots');

try {
  writeFileSync(join(outputDir, 'dossier.json'), buildDossier(outputDir, caps));
} catch (error) {
  if (error instanceof DossierError) {
    console.error(`dossier failed: ${error.message}`);
    process.exit(1);
  }
  throw error;
}

console.log(`entry ready in ${outputDir}`);
