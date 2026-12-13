// Lantern Tide — hand-in entrypoint for the make.fun fishing bounty.
// Copies game/ and screenshots/ into the output directory and writes
// dossier.json via the kit's buildDossier. Outside the grader,
// MAKEFUN_OUTPUT_DIR stands in for /output.
import { cpSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier } from "./vendor/makefun-game.ts";

const repoDir = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";

function main(): void {
  // Fresh output each run so stale files never leak into the dossier.
  mkdirSync(outputDir, { recursive: true });
  for (const name of ["game", "screenshots"]) {
    const from = join(repoDir, name);
    if (!existsSync(from)) throw new Error(`missing ${name}/ in the repository`);
    cpSync(from, join(outputDir, name), { recursive: true });
  }
  const dossier = buildDossier(repoDir, {
    text_max_bytes: 163_840,
    screenshots: { max: 4, max_bytes: 256 * 1024 },
    game_max_files: 993,
    game_max_bytes: 48 * 1024 * 1024,
    game_path_max_bytes: 1000,
  });
  writeFileSync(join(outputDir, "dossier.json"), dossier);
  console.log(`dossier.json written (${dossier.length} bytes) to ${outputDir}`);
}

main();
