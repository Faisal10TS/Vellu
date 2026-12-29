// Vingerafdruk van de app-bestanden. Zo weten we of precies deze inhoud getest
// is, los van commitnamen: voor én na het committen is de vingerafdruk gelijk.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PROJECT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PADEN = ["src", "public", "api", "index.html", "package.json", "package-lock.json", "vite.config.js", "middleware.js", "vercel.json", "scripts/check-bot-ua.mjs", "scripts/tax-engine-check.mjs", "tests"];
export const git = (args, env = {}) => execFileSync("git", args, { cwd: PROJECT, encoding: "utf8", env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 26 }).trim();

export const vanVersie = (versie) => createHash("sha256").update(git(["ls-tree", versie, "--", ...PADEN])).digest("hex").slice(0, 32);
// Van wat er nu in de map staat, ook als het nog niet gecommit is. Met een eigen
// index: de gewone index (gedeeld met wat er klaarstaat) blijft onaangeraakt.
export const vanMap = () => {
  const map = mkdtempSync(join(tmpdir(), "vellu-kenmerk-")), env = { GIT_INDEX_FILE: join(map, "index") };
  try {
    git(["read-tree", "HEAD"], env);
    // Per pad, en mappen met een schuine streep: "src" heet op schijf SRC, en
    // anders slaat git een NIEUW bestand daarin stil over. Dan klopte het bewijs
    // bij een versie waar dat bestand in ontbreekt.
    for (const p of PADEN.filter((p) => existsSync(join(PROJECT, p)))) git(["add", "-A", "--", statSync(join(PROJECT, p)).isDirectory() ? p + "/" : p], env);
    return vanVersie(git(["write-tree"], env));
  } finally { rmSync(map, { recursive: true, force: true }); }
};
// Geslaagde tests, gedeeld door alle werkmappen van dit project.
export const bewijsPad = (kenmerk) => join(resolve(PROJECT, git(["rev-parse", "--git-common-dir"])), "vellu-tests", kenmerk + ".json");
