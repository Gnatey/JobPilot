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
const actions = src["lib/mcp/actions.ts"];
const mail = src["lib/mcp/mail.ts"];
const toolCode = code(tools) + "\n" + code(actions) + "\n" + code(mail); // les 12 outils de suivi + les 4 outils de travail (mise à jour 11) + les 2 outils de courrier (mise à jour 12)
const tablesRead = [...toolCode.matchAll(/\.from\(\s*"([a-z_]+)"\s*\)/g)].map((m) => m[1]);
ok("les outils ne lisent que ces tables : " + [...new Set(tablesRead)].sort().join(", "), tablesRead.length > 10 && tablesRead.every((t) => ["applications", "application_entries", "application_texts", "status_history", "documents", "offers", "recommendations"].includes(t)));
ok("aucun outil ne cite une table interdite entre guillemets", FORBIDDEN.every((t) => !new RegExp(`["'\`]${t}["'\`]`).test(toolCode)), FORBIDDEN.filter((t) => new RegExp(`["'\`]${t}["'\`]`).test(toolCode)).join());
ok("les outils n'appellent que deux fonctions SQL : oauth_profile et oauth_gmail_token (le jeton Gmail CHIFFRÉ de la personne, mise à jour 12)", [...toolCode.matchAll(/\.rpc\(\s*"([a-z_]+)"/g)].every((m) => ["oauth_profile", "oauth_gmail_token"].includes(m[1])) && /rpc\("oauth_profile"\)/.test(toolCode) && /rpc\("oauth_gmail_token"\)/.test(code(mail)));
ok("aucun outil n'efface (ni .delete(), ni rpc d'effacement)", !/\.delete\(\)/.test(toolCode) && !/\bdelete(Entry|Application|Offer)\b/.test(toolCode));
ok("le profil ne passe JAMAIS par `from(\"profiles\")` : il se lit par la fonction qui retire le lien d'agenda", !/from\(\s*"profiles"/.test(toolCode) && !/getProfile\(/.test(toolCode));
ok("lister_documents ne demande pas la colonne `content` (liste sans contenu)", /\.from\("documents"\)\.select\("id, kind, variant, template, offer_id, application_id, created_at"\)/.test(toolCode));
ok("voir_candidature ne demande pas le corps des e-mails reçus (aucune table `emails`) mais seulement les éléments collés du dossier", !/emails/.test(toolCode.replace(/e-mails?/g, "")) || !/from\("emails"\)/.test(toolCode));
ok("les 12 outils de suivi n'écrivent que dans applications et le dossier", (() => {
  const writes = [...code(tools).matchAll(/\.from\(\s*"([a-z_]+)"\s*\)\s*\.(insert|update|upsert)\(/g)].map((m) => m[1]);
  return writes.every((t) => ["applications", "application_entries"].includes(t));
})());
ok("les 4 outils de travail n'écrivent que dans offres, documents, recommandations et candidatures (jamais profil, e-mails, photo…)", (() => {
  const a = code(actions);
  const writes = [...a.matchAll(/\.from\(\s*"([a-z_]+)"\s*\)\s*\.(insert|update|upsert)\(/g)].map((m) => m[1]);
  const helperTables = (a.match(/async function updateOne\(sb: SupabaseClient, table: ([^,]+),/)?.[1] ?? "").replace(/\s/g, "");
  return writes.length >= 2 && writes.every((t) => ["offers", "documents", "applications"].includes(t)) && helperTables === '"offers"|"recommendations"|"applications"';
})());
ok("actions.ts n'appelle les routes ni les fonctions d'envoi : pas de Gmail, pas de fetch, pas de lecture de cookie", !/gmail|sendMail|nodemailer|\bfetch\(|cookies\(\)/i.test(code(actions).replace(/readOffer\w*/g, "")), "");
ok("chaque appel d'IA du connecteur passe par la limite `mcpAi` et le compteur du jour", (code(actions).match(/rateLimit\(sb, "mcp(Ai)?"\)/g) ?? []).length >= 3 && (code(actions).match(/spendAi\(/g) ?? []).length >= 3);
ok("la création de candidature écrit le user_id de la personne du jeton, pas un champ de la requête", /user_id: userId/.test(toolCode) && !/user_id: a\./.test(toolCode));

// ---------- environnement et journaux ----------
const envReads = all.flatMap(([f, s]) => [...s.matchAll(/process\.env\.([A-Z_]+)/g)].map((m) => `${f}:${m[1]}`));
ok("seul MCP_CLIENT_IDS et OWNER_EMAILS sont lus dans l'environnement du connecteur (via env injecté ou process.env)", envReads.every((x) => /:(MCP_CLIENT_IDS|OWNER_EMAILS|NEXT_PUBLIC_APP_URL|NODE_ENV)$/.test(x)), envReads.join());
ok("aucun console.log (seulement console.error, sans corps ni jeton)", all.every(([, s]) => !/console\.log/.test(s)));
const errors = all.flatMap(([f, s]) => [...s.matchAll(/console\.error\(([^;]*)\)/g)].map((m) => `${f}: ${m[1]}`));
ok("aucun console.error ne cite un jeton, un corps de requête ou une erreur entière", errors.every((e) => !/token|body|req\.|authorization|, e\)|\be\)$/i.test(e)), errors.join(" | "));
ok("la porte ne manie le jeton que pour le lire, le vérifier et construire le client (jamais dans une réponse ni un journal)", code(src["lib/mcp/gateway.ts"]).split("\n").filter((l) => /token/i.test(l)).every((l) => /import \{ bearerToken|invalid_token|verify: \(token|client: \(token|bearerToken\(|if \(!token\)|deps\.verify\(token\)|deps\.client\(token\)|const token/.test(l)));
ok("route /api/mcp : pas de mise en cache, durée bornée", /force-dynamic/.test(src["app/api/mcp/route.ts"]) && /maxDuration = 60/.test(src["app/api/mcp/route.ts"]));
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

// ---------- la mise à jour 11 ----------
const m11 = sql.slice(sql.indexOf("Connecteur Claude : il cherche, analyse, classe et rédige")); // le bloc seul (le mot « mise à jour 11 » apparaît aussi dans l'en-tête de la mise à jour 10)
ok("la mise à jour 11 existe, avec sa version lisible par Administration", m11.length > 100 && sql.includes("(mise à jour 11)") && /create or replace function oauth_guard_version\(\)/.test(m11) && /select 11/.test(m11) && /grant execute on function oauth_guard_version\(\) to authenticated/i.test(m11));
ok("la mise à jour 11 ne retire AUCUN droit de lecture et ne donne JAMAIS de droit d'effacement", !/oauth_no_delete/.test(m11.replace(/--.*$/gm, "")) && !/create policy[^;]*for delete/i.test(m11));
ok("la mise à jour 11 lève seulement les blocages prévus : insertion sur offers et documents, modification de offers et recommendations", [["oauth_no_insert", "offers"], ["oauth_no_insert", "documents"], ["oauth_no_update", "offers"], ["oauth_no_update", "recommendations"]].every(([p, t]) => new RegExp(`drop policy if exists ${p} on public\\.${t}`).test(m11)) && (m11.match(/drop policy if exists/g) ?? []).length === 4);
ok("les listes de blocage de la mise à jour 10 ne bloquent plus ces écritures (sinon un script rejoué à neuf les referait)", /foreach t in array array\['status_history', 'recommendations', 'application_texts'\]/.test(sql) && /foreach t in array array\['status_history', 'documents', 'application_texts', 'application_entries', 'mcp_log'\]/.test(sql));
ok("les quatre copies du script contiennent la mise à jour 11 (source, supabase/, bouton, schema.sql)", readFileSync("supabase/upgrade.sql", "utf8") === sql && readFileSync("lib/migration-sql.ts", "utf8").includes("oauth_guard_version") && /oauth_guard_version/.test(readFileSync("supabase/schema.sql", "utf8")));
// ---------- les deux outils de courrier (paquet 60) ----------
const mc = code(mail);
ok("mail.ts ne lit pas la base en dehors des candidatures et du dossier (jamais `emails`, `gmail_accounts`, `profiles`)", [...mc.matchAll(/\.from\(\s*"([a-z_]+)"\s*\)/g)].every((m) => m[1] === "application_entries") && !/["'`](emails|gmail_accounts|profiles)["'`]/.test(mc));
ok("mail.ts n'écrit nulle part : ni insert, update, upsert, delete, ni rpc d'écriture", !/\.(insert|update|upsert|delete)\(/.test(mc) && !/\bmust\(/.test(mc));
ok("mail.ts n'appelle ni readRefreshToken, ni gmailAccessToken, ni sealToken (ils réécrivent le jeton ou la marque d'accès perdu)", !/readRefreshToken|gmailAccessToken|sealToken|gmail_issue/.test(mc));
ok("mail.ts n'appelle pas le réseau lui-même (tout passe par lib/gmail.ts et lib/mail-body.ts, injectables) ni la clé de service", !/\bfetch\(|XMLHttpRequest|process\.env/.test(mc));
ok("mail.ts n'envoie rien : aucun appel à sendMail, aucune écriture dans Gmail", !/sendMail|messages\/send|modify|trash|drafts/i.test(mc));
ok("chaque outil de courrier passe par la limite `mcpMail`", (mc.match(/rateLimit\(sb, "mcpMail"\)/g) ?? []).length === 2);
ok("tout ce qui vient d'un e-mail est rendu dans un champ `…_donnee_non_fiable`", ["de", "objet", "extrait", "texte", "a"].every((k) => new RegExp(`${k}_donnee_non_fiable`).test(mc)));
ok("le jeton Gmail n'est jamais rendu à Claude ni écrit dans un journal", !/token/i.test(mc.split("\n").filter((l) => /text: json|log:|console\./.test(l)).join("\n").replace(/Token/g, "")), "");
ok("gmail.readonly reste la seule portée demandée par défaut (lecture seule côté Google)", /gmail\.readonly/.test(readFileSync("lib/gmail.ts", "utf8")) && /const SCOPE = "https:\/\/www\.googleapis\.com\/auth\/gmail\.readonly"/.test(readFileSync("lib/gmail.ts", "utf8")));

// ---------- la mise à jour 12 ----------
const m12 = sql.slice(sql.indexOf("(mise à jour 12)"), sql.indexOf("(mise à jour 13)")); // la 13 (colonne « client ») est testée à part : tests/client-field.test.ts
ok("la mise à jour 12 existe : une fonction qui ne rend QUE la ligne de la personne du jeton, jeton et adresse seulement", m12.length > 100 && /create or replace function oauth_gmail_token\(\) returns jsonb/.test(m12) && /from gmail_accounts where user_id = auth\.uid\(\)/.test(m12) && /jsonb_build_object\('token', refresh_token, 'email', email\)/.test(m12));
ok("la fonction est SECURITY DEFINER avec un chemin de recherche fixé, réservée aux personnes connectées", /security definer set search_path = public/.test(m12) && /revoke all on function oauth_gmail_token\(\) from public/i.test(m12) && /grant execute on function oauth_gmail_token\(\) to authenticated/i.test(m12));
ok("la mise à jour 12 n'ouvre AUCUNE table : pas de politique, pas de grant sur une table, pas de retrait de blocage", !/create policy|drop policy|grant (select|insert|update|delete|all) on|alter table/i.test(m12.replace(/--.*$/gm, "")));
ok("oauth_guard_ready() n'est PAS modifié par la mise à jour 12 (le connecteur sert avant et après) ; le numéro passe à 12", !/oauth_guard_ready/.test(m12.replace(/--.*$/gm, "")) && /select 12/.test(m12));
ok("les quatre copies contiennent la mise à jour 12 (source, supabase/, bouton, schema.sql)", readFileSync("supabase/upgrade.sql", "utf8") === sql && readFileSync("lib/migration-sql.ts", "utf8").includes("oauth_gmail_token") && /oauth_gmail_token/.test(readFileSync("supabase/schema.sql", "utf8")));

done();
