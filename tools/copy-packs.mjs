// Puts the data packs where an app serves its static files.
import { cpSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
const to = resolve(process.argv[2] ?? "public", "packs");
rmSync(to, { recursive: true, force: true });
cpSync(join(import.meta.dirname, "../data/packs"), to, { recursive: true });
