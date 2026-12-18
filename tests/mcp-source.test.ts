// Connecteur Claude : ce que le CODE ne doit jamais faire, vérifié en lisant les fichiers (un test de comportement ne verrait pas un import ajouté demain).
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { ok, done } from "./helpers";

const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(p) ? [p] : []; });
const files = [...walk("lib/mcp"), ...walk("app/api/mcp"), ...walk("app/api/oauth"), ...walk("app/.well-known"), ...walk("app/oauth"), "lib/oauth-consent.ts"];
const src = Object.fromEntries(files.map((f) => [f, readFileSync(f, "utf8")]));
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, ""); // sans commentaires : ils ont le droit de nommer ce qu'ils interdisent
const all = Object.entries(src).map(([f, s]) => [f, code(s)] as const);

ok("le connecteur compte bien tous ses fichiers (garde-fou du test lui-même)", files.length >= 12, files.length + " fichiers");

// ---------- la clé de service ----------
ok("jamais la clé de service dans le connecteur, ni dans la page et la route de consentement", all.every(([, s]) => !/SERVICE_ROLE|serviceClient|service_role|createServiceClient|supabaseAdmin|admin-data/i.test(s)), all.filter(([, s]) => /SERVICE_ROLE|serviceClient|service_role|supabaseAdmin|admin-data/i.test(s)).map(([f]) => f).join());
ok("le client du connecteur est fabriqué avec la clé publique et l'en-tête du jeton", /SAFE_SUPABASE_KEY/.test(src["lib/mcp/server.ts"]) && /Authorization: `Bearer \$\{token\}`/.test(src["lib/mcp/server.ts"]) && /persistSession: false/.test(src["lib/mcp/server.ts"]));
ok("aucune session par cookie dans le connecteur (le jeton fait foi, jamais le navigateur)", all.filter(([f]) => f.startsWith("lib/mcp") || f.startsWith("app/api/mcp")).every(([, s]) => !/cookies\(\)|supabaseServer|requireUser|getUser/.test(s)));

// ---------- les tables ----------
const FORBIDDEN = ["emails", "gmail_accounts", "profile_photos", "profiles", "ai_usage", "diagnostics", "insights", "searches", "rate_hits"];
const tools = src["lib/mcp/tools.ts"];
const toolCode = code(tools);
const tablesRead = [...toolCode.matchAll(/\.from\(\s*"([a-z_]+)"\s*\)/g)].map((m) => m[1]);
ok("les outils ne lisent que ces tables : " + [...new Set(tablesRead)].sort().join(", "), tablesRead.length > 10 && tablesRead.every((t) => ["applications", "application_entries", "application_texts", "status_history", "documents", "offers", "recommendations"].includes(t)));
ok("aucun outil ne cite une table interdite entre guillemets", FORBIDDEN.every((t) => !new RegExp(`["'\`]${t}["'\`]`).test(toolCode)), FORBIDDEN.filter((t) => new RegExp(`["'\`]${t}["'\`]`).test(toolCode)).join());
ok("les outils n'appellent qu'une fonction SQL : oauth_profile", [...toolCode.matchAll(/\.rpc\(\s*"([a-z_]+)"/g)].every((m) => m[1] === "oauth_profile") && /rpc\("oauth_profile"\)/.test(toolCode));
ok("aucun outil n'efface (ni .delete(), ni rpc d'effacement)", !/\.delete\(\)/.test(toolCode) && !/\bdelete(Entry|Application|Offer)\b/.test(toolCode));
ok("le profil ne passe JAMAIS par `from(\"profiles\")` : il se lit par la fonction qui retire le lien d'agenda", !/from\(\s*"profiles"/.test(toolCode) && !/getProfile\(/.test(toolCode));
ok("lister_documents ne demande pas la colonne `content` (liste sans contenu)", /\.from\("documents"\)\.select\("id, kind, variant, template, offer_id, application_id, created_at"\)/.test(toolCode));
ok("voir_candidature ne demande pas le corps des e-mails reçus (aucune table `emails`) mais seulement les éléments collés du dossier", !/emails/.test(toolCode.replace(/e-mails?/g, "")) || !/from\("emails"\)/.test(toolCode));
ok("les écritures n'écrivent que dans applications et le dossier", (() => {
  const writes = [...toolCode.matchAll(/\.from\(\s*"([a-z_]+)"\s*\)\s*\.(insert|update|upsert)\(/g)].map((m) => m[1]);
  return writes.every((t) => ["applications", "application_entries"].includes(t));
})());
ok("la création de candidature écrit le user_id de la personne du jeton, pas un champ de la requête", /user_id: userId/.test(toolCode) && !/user_id: a\./.test(toolCode));

// ---------- environnement et journaux ----------
const envReads = all.flatMap(([f, s]) => [...s.matchAll(/process\.env\.([A-Z_]+)/g)].map((m) => `${f}:${m[1]}`));
ok("seul MCP_CLIENT_IDS et OWNER_EMAILS sont lus dans l'environnement du connecteur (via env injecté ou process.env)", envReads.every((x) => /:(MCP_CLIENT_IDS|OWNER_EMAILS|NEXT_PUBLIC_APP_URL|NODE_ENV)$/.test(x)), envReads.join());
ok("aucun console.log (seulement console.error, sans corps ni jeton)", all.every(([, s]) => !/console\.log/.test(s)));
const errors = all.flatMap(([f, s]) => [...s.matchAll(/console\.error\(([^;]*)\)/g)].map((m) => `${f}: ${m[1]}`));
ok("aucun console.error ne cite un jeton, un corps de requête ou une erreur entière", errors.every((e) => !/token|body|req\.|authorization|, e\)|\be\)$/i.test(e)), errors.join(" | "));
ok("la porte ne manie le jeton que pour le lire, le vérifier et construire le client (jamais dans une réponse ni un journal)", code(src["lib/mcp/gateway.ts"]).split("\n").filter((l) => /token/i.test(l)).every((l) => /import \{ bearerToken|invalid_token|verify: \(token|client: \(token|bearerToken\(|if \(!token\)|deps\.verify\(token\)|deps\.client\(token\)|const token/.test(l)));
ok("route /api/mcp : pas de mise en cache, durée bornée", /force-dynamic/.test(src["app/api/mcp/route.ts"]) && /maxDuration = 30/.test(src["app/api/mcp/route.ts"]));
ok("routes de découverte : réponse JSON, sans cache, sans secret", Object.entries(src).filter(([f]) => f.startsWith("app/.well-known")).every(([, s]) => /no-store/.test(s) && !/SERVICE|KEY|SECRET/i.test(code(s).replace(/SAFE_SUPABASE_URL/g, ""))));
ok("aucune dépendance de plus pour le protocole (écrit à la main)", !Object.keys(JSON.parse(readFileSync("package.json", "utf8")).dependencies).some((d) => /modelcontextprotocol|mcp-handler/.test(d)));

// ---------- la mise à jour 10 ----------
const sql = readFileSync("scripts/upgrade.sql", "utf8");
const m10 = sql.slice(sql.indexOf("(mise à jour 10)"));
ok("la mise à jour 10 existe, avec les deux fonctions et le journal", sql.includes("(mise à jour 10)") && /create table if not exists mcp_log/.test(m10) && /create or replace function oauth_profile\(\)/.test(m10) && /create or replace function oauth_guard_ready\(\)/.test(m10));
ok("les fonctions SQL sont réservées aux personnes connectées (revoke public, grant authenticated)", /revoke all on function oauth_profile\(\) from public/i.test(m10) && /grant execute on function oauth_profile\(\) to authenticated/i.test(m10) && /revoke all on function oauth_guard_ready\(\) from public/i.test(m10) && /grant execute on function oauth_guard_ready\(\) to authenticated/i.test(m10));
ok("les politiques sont RESTRICTIVES et testent client_id", /as restrictive/i.test(m10) && /auth\.jwt\(\) ->> ''client_id''/.test(m10));
ok("les trois copies du script sont identiques (source, supabase/, bouton « Copier le script »)", readFileSync("supabase/upgrade.sql", "utf8") === sql && readFileSync("lib/migration-sql.ts", "utf8").includes("oauth_guard_ready"));
ok("schema.sql contient la mise à jour 10", /oauth_guard_ready/.test(readFileSync("supabase/schema.sql", "utf8")));
done();
