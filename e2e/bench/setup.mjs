// Prépare le BANC D'ESSAI NAVIGATEUR : une copie du dépôt (hors node_modules, liés en dur : aucun espace de plus) où la base, la connexion et la
// porte sont remplacées par des fausses, avec des données d'exemple fictives. Le dépôt lui-même n'est jamais modifié.
// Usage : node e2e/bench/setup.mjs [dossier]   (par défaut : $BENCH_DIR ou /tmp/jobpilot-bench), puis `npm run dev -- -p 3123` dans ce dossier.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const repo = resolve(import.meta.dirname, "..", "..");
const dest = resolve(process.argv[2] || process.env.BENCH_DIR || "/tmp/jobpilot-bench");
const port = process.env.BENCH_PORT || "3123";

// 1. Sources : tout sauf ce qui est lourd ou inutile à l'affichage
mkdirSync(dest, { recursive: true });
for (const d of ["app", "components", "lib", "public", "scripts", "supabase", "docs"]) {
  rmSync(join(dest, d), { recursive: true, force: true });
  cpSync(join(repo, d), join(dest, d), { recursive: true });
}
for (const f of ["next.config.ts", "package.json", "postcss.config.mjs", "tsconfig.json", "next-env.d.ts", "AGENTS.md"]) if (existsSync(join(repo, f))) cpSync(join(repo, f), join(dest, f));
// 2. node_modules : liens en dur (rapide, sans espace disque)
// (refaits à chaque fois : un paquet installé depuis la dernière préparation doit y être ; supprimer des liens ne touche pas au dépôt)
rmSync(join(dest, "node_modules"), { recursive: true, force: true });
execFileSync("cp", ["-al", join(repo, "node_modules"), join(dest, "node_modules")]);
rmSync(join(dest, ".next"), { recursive: true, force: true });
// 3. Faux fournisseurs
const bench = join(dest, "bench");
mkdirSync(bench, { recursive: true });
cpSync(join(repo, "e2e", "bench", "fake-db.ts"), join(bench, "fake-db.ts"));
cpSync(join(repo, "e2e", "bench", "seed.ts"), join(bench, "seed.ts"));
cpSync(join(repo, "e2e", "bench", "server-stub.ts"), join(dest, "lib", "supabase", "server.ts"));
cpSync(join(repo, "e2e", "bench", "client-stub.ts"), join(dest, "lib", "supabase", "client.ts"));
cpSync(join(repo, "e2e", "bench", "proxy-stub.ts"), join(dest, "proxy.ts"));
writeFileSync(join(dest, ".env.local"), [
  "NEXT_PUBLIC_SUPABASE_URL=https://bench.supabase.co",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY=bench-anon-key-bench-anon-key-bench-anon-key",
  `NEXT_PUBLIC_APP_URL=http://localhost:${port}`,
  "OWNER_EMAILS=camille.martin@exemple.fr",
  "NEXT_TELEMETRY_DISABLED=1",
  "",
].join("\n"));
console.log(`Banc prêt dans ${dest}\n  cd ${dest} && npx next dev -p ${port}`);
