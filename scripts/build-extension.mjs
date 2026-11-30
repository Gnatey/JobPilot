// Écrit extension/capture.js d'après lib/bookmarklet.ts (une seule source pour le favori et l'extension).
// Usage : npm run extension   (adresse de JobPilot : EXTENSION_APP dans lib/extension-script.ts, ou la variable d'environnement EXTENSION_APP ;
// un premier argument donne un autre fichier de sortie, utilisé par e2e/extension.mjs pour ne pas toucher à extension/capture.js)
import { build } from "esbuild";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dirname, "..");
const out = join(root, "node_modules", ".cache", "jobpilot-extension");
mkdirSync(out, { recursive: true });
const outfile = join(out, "extension-script.mjs");
await build({
  entryPoints: [join(root, "lib", "extension-script.ts")], bundle: true, platform: "node", format: "esm", outfile, logLevel: "error",
  tsconfig: join(root, "tsconfig.json"),
});
const { buildCaptureScript, EXTENSION_APP } = await import(pathToFileURL(outfile).href);
const app = (process.env.EXTENSION_APP || EXTENSION_APP).replace(/\/$/, "");
const target = process.argv[2] ? resolve(process.argv[2]) : join(root, "extension", "capture.js");
writeFileSync(target, buildCaptureScript(app));
console.log(`${target} écrit pour ${app}`);
