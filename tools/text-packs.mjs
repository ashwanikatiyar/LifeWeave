// Writes the packs as text files, for hosts that only serve those: node tools/text-packs.mjs <dist>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const from = join(import.meta.dirname, "../data/packs/v1");
const to = join(process.argv[2], "packs/v1");
mkdirSync(to, { recursive: true });
const man = JSON.parse(readFileSync(join(from, "manifest.json"), "utf8"));
const bundles = {};
const put = (file, bundle, key) => {
  (bundles[bundle] ??= {})[key] = readFileSync(join(from, file)).toString("base64");
  return `${bundle}#${key}`;
};
man.overview = put(man.overview, "overview.json", "all");
for (const t of man.tiles) t.f = put(t.f, `${t.l}-${t.i >> 2}.json`, `${t.l}-${t.i}`); // four neighbours a file
for (const [name, tiles] of Object.entries(bundles)) writeFileSync(join(to, name), JSON.stringify(tiles));
writeFileSync(join(to, "manifest.json"), JSON.stringify(man));
