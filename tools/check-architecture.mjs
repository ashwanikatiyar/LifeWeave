// Fails when a package imports something above it, or when code hides a tunable in a literal import path.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = join(import.meta.dirname, "..");
/** What each package may import from the workspace. Dependencies point one way. */
const MAY = {
  domain: [], data: ["domain"], render: ["domain", "data"], ui: ["domain"],
  features: ["domain", "data", "render", "ui"], app: ["domain", "data", "render", "ui", "features"],
};
const files = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : /\.tsx?$/.test(f) ? [join(d, f)] : []));
const problems = [];
for (const [name, allowed] of Object.entries(MAY)) {
  for (const f of files(join(root, "packages", name, "src"))) {
    const text = readFileSync(f, "utf8");
    const where = relative(root, f);
    for (const [, dep] of text.matchAll(/from "@lifeweave\/([a-z]+)/g)) if (!allowed.includes(dep)) problems.push(`${where} imports @lifeweave/${dep}`);
    if (/from "three/.test(text) && name !== "render") problems.push(`${where} imports three; only render may`);
    if (/from "react/.test(text) && ["domain", "data", "render"].includes(name)) problems.push(`${where} imports react; ${name} must stay free of it`);
    if (name === "features" && /import \{[^}]*\} from "@lifeweave\/render"/.test(text)) problems.push(`${where} uses the renderer directly; go through CablePort`);
    if (/config\/[a-z-]+\.json"/.test(text) && !where.includes("domain/src/config")) problems.push(`${where} reads a config file directly`);
  }
}
const app = readFileSync(join(root, "packages/app/src/lifeweave.tsx"), "utf8");
for (const id of ["generation", "lifetime", "twin", "sound", "poster"]) if (app.includes(`"${id}"`)) problems.push(`The shell names the feature "${id}"`);
if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log("Architecture holds: every dependency points down.");
