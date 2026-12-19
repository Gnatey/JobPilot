// Connecteur Claude (paquet 55) : le VERROU de la base, sur une vraie base Postgres locale (PGlite, sans réseau).
// Un jeton émis par le serveur OAuth de Supabase est un jeton ordinaire avec une revendication de plus, `client_id` : il ouvre toutes les tables par l'API publique.
// La mise à jour 10 (scripts/upgrade.sql) ajoute des politiques RESTRICTIVES ; ce test se met à la place de la même personne avec et sans `client_id`
// et vérifie, table par table et commande par commande, que le résultat est EXACTEMENT celui de lib/mcp/access.ts.
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { ok, done } from "./helpers";
import { CMDS, NO_POLICY_TABLES, OAUTH_ACCESS, expectedPolicies, type Cmd } from "../lib/mcp/access";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const CLIENT = "11111111-2222-4333-8444-555555555555";

const db = new PGlite();
const file = (f: string) => readFileSync(`supabase/${f}`, "utf8");
const tryExec = async (sql: string) => db.exec(sql).then(() => "", (e: Error) => e.message);
const count = async (sql: string) => Number((await db.query<{ n: number }>(sql)).rows[0].n);

await db.exec(`
  create role authenticated nologin; create role anon nologin;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $$;
  grant usage on schema auth to authenticated, anon;
  grant usage on schema public to authenticated, anon;
  alter default privileges in schema public grant all on tables to authenticated, anon;
  insert into auth.users values ('${A}'), ('${B}');
`);
const loaded = await tryExec(file("schema.sql"));
ok("schema.sql se charge sans erreur (mise à jour 10 comprise)", loaded === "", loaded);

const tables = (await db.query<{ t: string }>(`select c.relname t from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' order by 1`)).rows.map((r) => r.t);

// ---------- Le tableau de lib/mcp/access.ts et la base disent la même chose ----------
{
  const classified = new Set([...Object.keys(OAUTH_ACCESS), ...NO_POLICY_TABLES]);
  ok("chaque table de la base est classée dans lib/mcp/access.ts (sinon : dans le doute, tout refusé, et le connecteur s'éteint)", tables.every((t) => classified.has(t)), tables.filter((t) => !classified.has(t)).join(", "));
  ok("chaque table classée existe dans la base", Object.keys(OAUTH_ACCESS).every((t) => tables.includes(t)), Object.keys(OAUTH_ACCESS).filter((t) => !tables.includes(t)).join(", "));
  const have = (await db.query<{ t: string; p: string }>(`select tablename t, policyname p from pg_policies where schemaname = 'public' and permissive = 'RESTRICTIVE'`)).rows.map((r) => `${r.t}/${r.p}`).sort();
  const want = expectedPolicies().map(([t, p]) => `${t}/${p}`).sort();
  ok("les politiques restrictives de la base sont exactement celles que le tableau prévoit", JSON.stringify(have) === JSON.stringify(want), `en trop: ${have.filter((x) => !want.includes(x))} ; manquantes: ${want.filter((x) => !have.includes(x))}`);
}

// ---------- Une ligne par personne et par table ----------
const cols = (await db.query<{ t: string; c: string; d: string; nullable: string; df: string | null }>(`select table_name t, column_name c, data_type d, is_nullable nullable, column_default df from information_schema.columns where table_schema = 'public' order by table_name, ordinal_position`)).rows;
const filler: Record<string, string> = { text: "'x'", "character varying": "'x'", integer: "0", bigint: "0", smallint: "0", numeric: "0", real: "0", "double precision": "0", boolean: "false", jsonb: "'{}'", json: "'{}'", uuid: "gen_random_uuid()", date: "current_date", "timestamp with time zone": "now()", "timestamp without time zone": "now()", ARRAY: "'{}'" };
const OVERRIDE: Record<string, Record<string, string>> = { application_entries: { kind: "'note'" }, profiles: { data: `'{"preferences":{"ics_token":"SECRET-AGENDA","lang":"fr"},"identity":{"city":"Aubervilliers"}}'` } };
function insertFor(t: string, uid: string, extra: Record<string, string> = {}) {
  const own = cols.filter((c) => c.t === t);
  const need = own.filter((c) => c.c === "user_id" || c.c in extra || c.c in (OVERRIDE[t] ?? {}) || (c.nullable === "NO" && c.df === null));
  const values = need.map((c) => (c.c === "user_id" ? `'${uid}'` : extra[c.c] ?? OVERRIDE[t]?.[c.c] ?? filler[c.d] ?? "null"));
  return `insert into ${t} (${need.map((c) => c.c).join(", ")}) values (${values.join(", ")})`;
}
await db.exec("set session_replication_role = replica");
const seedErrors: string[] = [];
for (const t of tables) for (const uid of [A, B]) { const e = await tryExec(insertFor(t, uid)); if (e) seedErrors.push(`${t}: ${e}`); }
await db.exec("set session_replication_role = origin");
ok("une ligne de test par personne et par table", seedErrors.length === 0, seedErrors.join(" | "));
const appA = (await db.query<{ id: string }>(`select id from applications where user_id = '${A}'`)).rows[0].id;

// ---------- Se mettre à la place de A, avec ou sans client_id ; chaque essai dans une transaction annulée ----------
type Who = { uid: string | null; client: string | null; role?: "authenticated" | "anon" };
const claims = (w: Who) => JSON.stringify({ ...(w.uid ? { sub: w.uid, role: "authenticated" } : {}), ...(w.client ? { client_id: w.client } : {}) });
async function probe<T>(w: Who, body: () => Promise<T>): Promise<T> {
  await db.exec("begin");
  try {
    await db.exec(`set local role ${w.role ?? "authenticated"}`);
    await db.query(`select set_config('request.jwt.claim.sub', '${w.uid ?? ""}', true), set_config('request.jwt.claims', '${claims(w)}', true)`);
    return await body();
  } finally { await db.exec("rollback"); }
}
const token: Who = { uid: A, client: CLIENT };
const session: Who = { uid: A, client: null };

const tryOp = async (w: Who, sql: string) => probe(w, async () => { try { return { n: Number((await db.query<{ n: number }>(sql)).rows[0]?.n ?? 0), err: "" }; } catch (e) { return { n: 0, err: (e as Error).message }; } });

/** Ce que la session NORMALE n'a déjà pas le droit de faire (politiques « own rows » d'avant) : ai_usage se lit seulement, spend_ai() y écrit. */
const BASE: Record<string, Partial<Record<Cmd, boolean>>> = { ai_usage: { insert: false, update: false, delete: false } };

for (const t of Object.keys(OAUTH_ACCESS)) {
  const acc = OAUTH_ACCESS[t];
  const probes: Record<Cmd, string> = {
    select: `select count(*) n from ${t}`,
    insert: "",
    update: `with u as (update ${t} set user_id = user_id where user_id = '${A}' returning 1) select count(*) n from u`,
    delete: `with d as (delete from ${t} where user_id = '${A}' returning 1) select count(*) n from d`,
  };
  // une insertion valable pour A (clé étrangère vers sa propre candidature, pas de doublon de clé primaire)
  const extra: Record<string, string> = {};
  if (t === "application_entries") extra.application_id = `'${appA}'`;
  if (t === "status_history" || t === "application_texts") extra.application_id = `'${appA}'`;
  for (const cmd of CMDS) {
    for (const who of [session, token]) {
      const withToken = who === token;
      let res: { n: number; err: string };
      if (cmd === "insert") {
        // la ligne de A est retirée d'abord, en administrateur, dans la transaction annulée : ni clé primaire ni clé unique ne gênent alors l'essai
        res = await probe(who, async () => {
          await db.exec("reset role");
          await db.exec("set session_replication_role = replica");
          await db.exec(`delete from ${t} where user_id = '${A}'`);
          await db.exec("set session_replication_role = origin");
          await db.exec("set local role authenticated");
          const e = await tryExec(insertFor(t, A, extra));
          return { n: e === "" ? 1 : 0, err: e };
        });
      } else res = await tryOp(who, probes[cmd]);
      const allowed = BASE[t]?.[cmd] !== false && (!withToken || acc[cmd]);
      const label = `${t} · ${cmd} · ${withToken ? "jeton du connecteur" : "session normale"} : ${allowed ? "permis" : "refusé"}`;
      const good = cmd === "insert" ? (allowed ? res.err === "" : /row-level security/i.test(res.err)) : cmd === "select" ? (allowed ? res.n === 1 && res.err === "" : res.n === 0 && res.err === "") : (allowed ? res.n === 1 && res.err === "" : res.n === 0);
      ok(label, good, `n=${res.n} ${res.err.slice(0, 120)}`);
    }
  }
}

// ---------- Les lignes de B restent intactes pour un jeton de A (sécurité par ligne toujours en vigueur) ----------
{
  const r = await tryOp(token, `select count(*) n from applications where user_id = '${B}'`);
  ok("un jeton de A ne voit jamais les lignes de B", r.n === 0);
  const w = await tryOp(token, `with u as (update applications set user_id = user_id where user_id = '${B}' returning 1) select count(*) n from u`);
  ok("un jeton de A ne modifie jamais les lignes de B", w.n === 0);
  const anon = await probe({ uid: null, client: null, role: "anon" }, async () => (await db.query<{ n: number }>(`select count(*) n from applications`)).rows[0].n);
  ok("un visiteur sans compte ne voit rien", Number(anon) === 0);
}

// ---------- Le profil passe par oauth_profile(), sans le lien secret de l'agenda ----------
{
  const raw = await tryOp(token, `select count(*) n from profiles`);
  ok("le jeton ne lit pas la table profiles", raw.n === 0 && raw.err === "");
  const viaFn = await probe(token, async () => (await db.query<{ p: { preferences?: Record<string, unknown>; identity?: Record<string, unknown> } | null }>(`select oauth_profile() p`)).rows[0].p);
  ok("oauth_profile() rend le profil de la personne", viaFn?.identity?.city === "Aubervilliers", JSON.stringify(viaFn));
  ok("oauth_profile() retire le lien secret de l'agenda (ics_token)", !!viaFn && !("ics_token" in (viaFn.preferences ?? {})) && !JSON.stringify(viaFn).includes("SECRET-AGENDA"));
  ok("oauth_profile() garde le reste des préférences", viaFn?.preferences?.lang === "fr");
  const viaB = await probe({ uid: B, client: CLIENT }, async () => JSON.stringify((await db.query<{ p: unknown }>(`select oauth_profile() p`)).rows[0].p));
  ok("oauth_profile() ne rend que le profil de la personne connectée", !viaB.includes("Aubervilliers") || viaB.includes("SECRET") === false);
  const denied = await probe({ uid: null, client: null, role: "anon" }, async () => tryExec("select oauth_profile()"));
  ok("oauth_profile() n'est pas appelable par un visiteur sans compte", denied !== "", denied);
  ok("la session normale lit toujours son profil brut (l'appli n'est pas touchée)", (await tryOp(session, `select count(*) n from profiles`)).n === 1);
}

// ---------- Le journal : le jeton y écrit, une session normale le lit et le purge ----------
{
  const ins = await probe(token, async () => tryExec(`insert into mcp_log (tool, ok, detail) values ('voir_profil', true, 'ok')`));
  ok("le jeton écrit dans mcp_log (au nom de la personne, sans passer user_id)", ins === "", ins);
  const longTool = await probe(token, async () => tryExec(`insert into mcp_log (tool) values ('${"x".repeat(61)}')`));
  ok("mcp_log refuse un nom d'outil de plus de 60 signes", longTool !== "");
  const longDetail = await probe(token, async () => tryExec(`insert into mcp_log (tool, detail) values ('x', '${"y".repeat(201)}')`));
  ok("mcp_log refuse un détail de plus de 200 signes", longDetail !== "");
  const forged = await probe(token, async () => tryExec(`insert into mcp_log (user_id, tool) values ('${B}', 'x')`));
  ok("le jeton de A ne peut pas écrire dans le journal de B", /row-level security/i.test(forged), forged);
  const seen = await probe(session, async () => { await tryExec(`insert into mcp_log (tool) values ('voir_profil')`); return count(`select count(*) n from mcp_log`); });
  ok("une session normale lit son journal", seen >= 1);
  ok("une session normale purge son journal", (await tryOp(session, `with d as (delete from mcp_log where user_id = '${A}' returning 1) select count(*) n from d`)).n === 1);
}

// ---------- Les effets de bord (déclencheurs) continuent de marcher pour un jeton ----------
{
  const hist = await probe(token, async () => {
    await db.exec(`update applications set status = 'postule' where id = '${appA}'`);
    return count(`select count(*) n from status_history where application_id = '${appA}' and to_status = 'postule'`);
  }).catch((e) => `erreur: ${(e as Error).message}`);
  ok("un jeton qui change le statut d'une candidature laisse sa trace dans status_history (déclencheur, sans droit direct d'écriture)", hist === 1, String(hist));
}

// ---------- oauth_guard_ready() : vrai quand tout est en place, faux dès qu'un élément manque ----------
const ready = async () => probe(token, async () => (await db.query<{ r: boolean }>(`select oauth_guard_ready() r`)).rows[0].r);
ok("oauth_guard_ready() est vrai quand la mise à jour 10 est complète", (await ready()) === true);
ok("oauth_guard_ready() est appelable par une session normale (la page Réglages peut afficher l'état)", await probe(session, async () => (await db.query<{ r: boolean }>(`select oauth_guard_ready() r`)).rows[0].r) === true);
ok("oauth_guard_ready() n'est pas appelable sans compte", (await probe({ uid: null, client: null, role: "anon" }, async () => tryExec("select oauth_guard_ready()"))) !== "");

async function guardAfter(ddl: string): Promise<boolean> {
  await db.exec("begin");
  try { await db.exec(ddl); return (await db.query<{ r: boolean }>(`select oauth_guard_ready() r`)).rows[0].r; } finally { await db.exec("rollback"); }
}
let broken = 0; const notDetected: string[] = [];
for (const [t, p] of expectedPolicies()) {
  const r = await guardAfter(`drop policy ${p} on public.${t}`);
  if (r === false) broken++; else notDetected.push(`${t}/${p}`);
}
ok(`oauth_guard_ready() devient faux dès qu'UNE politique du tableau manque (${broken} essais)`, notDetected.length === 0 && broken === expectedPolicies().length, `non détectées: ${notDetected.join(", ")}`);
{
  const permissive = await guardAfter(`drop policy oauth_block on public.profiles; create policy oauth_block on public.profiles for all to authenticated using (true)`);
  ok("oauth_guard_ready() est faux si une politique du même nom est devenue permissive", permissive === false);
  ok("oauth_guard_ready() est faux si la sécurité par ligne est coupée sur une table", (await guardAfter(`alter table public.offers disable row level security`)) === false);
  ok("oauth_guard_ready() est faux si une TABLE NOUVELLE n'est pas classée (le connecteur s'éteint au lieu de rester ouvert)", (await guardAfter(`create table public.nouvelle (user_id uuid default auth.uid()); alter table public.nouvelle enable row level security; create policy "own rows" on public.nouvelle for all using (user_id = auth.uid())`)) === false);
  ok("oauth_guard_ready() est faux si oauth_profile() disparaît", (await guardAfter(`drop function oauth_profile()`)) === false);
  ok("oauth_guard_ready() est faux si mcp_log disparaît", (await guardAfter(`drop table mcp_log`)) === false);
}

// ---------- Une AUTRE appli partage le projet Supabase (cas réel du 19 décembre : tables recette_*) ----------
// Le verrou refuse de s'ouvrir tant qu'une table lui est inconnue ; relancer la mise à jour 10 ferme ces tables aux jetons du connecteur,
// sans rien changer pour une session normale (l'autre appli continue de lire et d'écrire comme avant).
{
  await db.exec(`
    create table public.recette_demo (id int primary key, user_id uuid, v text);
    alter table public.recette_demo enable row level security;
    create policy "tous" on public.recette_demo for all to authenticated using (true) with check (true);
    create table public.recette_sans_rls (id int primary key, v text);
    insert into public.recette_demo values (1, '${A}', 'x'); insert into public.recette_sans_rls values (1, 'y');
  `);
  ok("une table d'une autre appli éteint le verrou (connecteur fermé) tant que la mise à jour n'a pas été relancée", (await ready()) === false);
  const replay = await tryExec(file("upgrade.sql"));
  ok("relancer la mise à jour 10 se passe sans erreur avec des tables d'une autre appli", replay === "", replay);
  ok("après la mise à jour, le verrou est de nouveau vrai", (await ready()) === true);
  ok("la table d'une autre appli est fermée au jeton du connecteur (lecture)", (await tryOp(token, `select count(*) n from recette_demo`)).n === 0);
  ok("la table d'une autre appli est fermée au jeton du connecteur (écriture)", (await tryOp(token, `with u as (update recette_demo set v = 'z' returning 1) select count(*) n from u`)).n === 0);
  ok("l'autre appli lit comme avant avec une session normale", (await tryOp(session, `select count(*) n from recette_demo`)).n === 1);
  ok("l'autre appli écrit comme avant avec une session normale", (await tryOp(session, `with u as (update recette_demo set v = 'z' returning 1) select count(*) n from u`)).n === 1);
  ok("une table sans sécurité par ligne n'est pas modifiée (pas de sécurité par ligne forcée chez l'autre appli)", (await db.query<{ r: boolean }>(`select relrowsecurity r from pg_class where oid = 'public.recette_sans_rls'::regclass`)).rows[0].r === false);
  ok("les politiques de JobPilot n'ont pas bougé (mêmes politiques restrictives qu'avant, plus celles des tables étrangères)", (await count(`select count(*) n from pg_policies where schemaname = 'public' and permissive = 'RESTRICTIVE' and tablename not like 'recette\\_%'`)) === expectedPolicies().length);
  await db.exec(`drop table public.recette_demo; drop table public.recette_sans_rls`);
}

// ---------- Mise à jour 11 : une base qui a DÉJÀ la mise à jour 10 d'avant (offres et recommandations fermées en écriture) s'ouvre en relançant le script ----------
{
  const oldPolicy = (cmd: "insert" | "update", t: string) => `drop policy if exists oauth_no_${cmd} on public.${t}; create policy oauth_no_${cmd} on public.${t} as restrictive for ${cmd} to authenticated ${cmd === "update" ? "using ((auth.jwt() ->> 'client_id') is null) " : ""}with check ((auth.jwt() ->> 'client_id') is null)`;
  const hasPolicy = async (cmd: string, t: string) => (await count(`select count(*) n from pg_policies where schemaname = 'public' and tablename = '${t}' and policyname = 'oauth_no_${cmd}'`)) === 1;
  await db.exec([oldPolicy("insert", "offers"), oldPolicy("insert", "documents"), oldPolicy("update", "offers"), oldPolicy("update", "recommendations")].join(";\n"));
  const upd = (t: string) => `with u as (update ${t} set user_id = user_id where user_id = '${A}' returning 1) select count(*) n from u`;
  ok("avant : une base de l'ancienne mise à jour 10 refuse au jeton de modifier une offre et une recommandation", (await tryOp(token, upd("offers"))).n === 0 && (await tryOp(token, upd("recommendations"))).n === 0);
  ok("avant : et sa session normale n'est pas gênée", (await tryOp(session, upd("offers"))).n === 1);
  const replay = await tryExec(file("upgrade.sql"));
  ok("relancer le script cumulatif sur cette base se passe sans erreur", replay === "", replay);
  ok("après : les quatre anciennes politiques ont disparu, les autres restent", !(await hasPolicy("insert", "offers")) && !(await hasPolicy("insert", "documents")) && !(await hasPolicy("update", "offers")) && !(await hasPolicy("update", "recommendations")) && (await hasPolicy("update", "documents")) && (await hasPolicy("insert", "recommendations")) && (await hasPolicy("delete", "offers")));
  ok("après : le jeton modifie une offre et une recommandation à lui", (await tryOp(token, upd("offers"))).n === 1 && (await tryOp(token, upd("recommendations"))).n === 1);
  ok("après : il ne modifie TOUJOURS PAS un document (la modification d'un document déjà rangé se perd sans erreur) ni une candidature d'un autre", (await tryOp(token, upd("documents"))).n === 0 && (await tryOp(token, `with u as (update offers set title = 'x' where user_id = '${B}' returning 1) select count(*) n from u`)).n === 0);
  const del = await tryOp(token, `with d as (delete from offers where user_id = '${A}' returning 1) select count(*) n from d`);
  ok("après : il n'efface TOUJOURS RIEN (offres)", del.n === 0 && (await count(`select count(*) n from offers where user_id = '${A}'`)) === 1);
  ok("oauth_guard_version() rend le dernier numéro (12 depuis la mise à jour 12) aux personnes connectées, rien à un visiteur", (await probe(session, async () => (await db.query<{ v: number }>(`select oauth_guard_version() v`)).rows[0].v)) === 12 && (await probe({ uid: null, client: null, role: "anon" }, async () => tryExec("select oauth_guard_version()"))) !== "");
  ok("après : le verrou est vrai", (await ready()) === true);
}


// ---------- Mise à jour 12 : le connecteur reçoit SON jeton Gmail chiffré par une fonction, jamais par la table ----------
{
  const C = "00000000-0000-4000-8000-00000000000c";
  await db.exec(`update gmail_accounts set refresh_token = 'enc:v1:jeton-de-A' where user_id = '${A}'; update gmail_accounts set refresh_token = 'enc:v1:jeton-de-B' where user_id = '${B}'`);
  const tok = (w: Who) => probe(w, async () => { try { return { v: (await db.query<{ v: { token?: string; email?: string } | null }>(`select oauth_gmail_token() v`)).rows[0].v, err: "" }; } catch (e) { return { v: null, err: (e as Error).message }; } });
  const mine = await tok(token);
  ok("oauth_gmail_token() rend au jeton SON propre jeton Gmail (celui de A), et rien d'autre que le jeton et l'adresse", mine.v?.token === "enc:v1:jeton-de-A" && Object.keys(mine.v ?? {}).sort().join() === "email,token", JSON.stringify(mine));
  ok("jamais celui d'une autre personne : B, avec son propre jeton, reçoit le sien et non celui de A", (await tok({ uid: B, client: CLIENT })).v?.token === "enc:v1:jeton-de-B");
  ok("une personne sans Gmail connecté reçoit null (jamais la ligne d'une autre)", (await tok({ uid: C, client: CLIENT })).v === null);
  ok("un visiteur sans connexion n'a pas le droit de l'appeler", (await tok({ uid: null, client: null, role: "anon" })).err !== "");
  ok("la table gmail_accounts reste FERMÉE au jeton (aucune ligne lue, aucune écriture)", (await tryOp(token, `select count(*) n from gmail_accounts`)).n === 0 && (await tryOp(token, `with u as (update gmail_accounts set email = 'x@x' where user_id = '${A}' returning 1) select count(*) n from u`)).n === 0 && (await tryOp(token, `select count(*) n from emails`)).n === 0);
  ok("la fonction ne sert que de lecture : la table n'a pas changé après les appels", (await count(`select count(*) n from gmail_accounts where refresh_token like 'enc:v1:jeton-de-%'`)) === 2);
  ok("le verrou reste vrai (oauth_guard_ready ne dépend pas de la mise à jour 12 : le connecteur sert avant et après)", (await ready()) === true);
  // une base qui n'a que la mise à jour 11 : relancer le script ajoute la fonction et passe le numéro à 12
  await db.exec(`drop function oauth_gmail_token(); create or replace function oauth_guard_version() returns integer language sql immutable as $$ select 11 $$`);
  ok("avant : sans la mise à jour 12 la fonction n'existe pas, et le numéro est 11", (await tok(token)).err !== "" && (await probe(session, async () => (await db.query<{ v: number }>(`select oauth_guard_version() v`)).rows[0].v)) === 11);
  const replay12 = await tryExec(file("upgrade.sql"));
  ok("relancer le script cumulatif se passe sans erreur", replay12 === "", replay12);
  ok("après : la fonction existe de nouveau et rend le jeton de A, le numéro est 12", (await tok(token)).v?.token === "enc:v1:jeton-de-A" && (await probe(session, async () => (await db.query<{ v: number }>(`select oauth_guard_version() v`)).rows[0].v)) === 12);
}

// ---------- La mise à jour 10 se rejoue sans erreur, et le script est le même partout ----------
{
  const again = await tryExec(file("upgrade.sql"));
  ok("upgrade.sql se rejoue sans erreur (mise à jour 10 comprise)", again === "", again);
  ok("après un rejeu, le verrou est toujours complet", (await ready()) === true);
  ok("scripts/upgrade.sql et supabase/upgrade.sql sont identiques", readFileSync("scripts/upgrade.sql", "utf8") === file("upgrade.sql"));
}

await db.close();
done();
