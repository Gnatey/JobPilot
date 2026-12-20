// Connecteur Claude : la porte HTTP de bout en bout (lib/mcp/gateway.ts) avec de faux jetons, une fausse base et un faux verrou.
import { ok, done } from "./helpers";
import { fakeSupabase, type Row } from "./fake-supabase";
import { handleHttp, type GatewayDeps, type GatewayReq } from "../lib/mcp/gateway";
import type { SupabaseClient } from "@supabase/supabase-js";

const CLIENT = "11111111-2222-4333-8444-555555555555";
const U = "user-1";
const NOW = Math.floor(Date.parse("2026-12-18T10:00:00Z") / 1000); // = deps.now()
const OWNER = { sub: U, role: "authenticated", client_id: CLIENT, email: "juliana@example.test", exp: NOW + 3000 };
const TOKENS: Record<string, Record<string, unknown> | "down"> = {
  owner: OWNER,
  friend: { ...OWNER, sub: "u2", email: "ami@example.test" },
  browser: { ...OWNER, client_id: undefined },
  other: { ...OWNER, client_id: "autre" },
  expired: { ...OWNER, exp: NOW - 10 },
  anon: { ...OWNER, role: "anon" },
  down: "down",
};
const APPS: Row[] = [{ id: "aaaaaaaa-aaaa-4aaa-8aaa-000000000001", user_id: U, company: "Acme", title: "Data Analyst", status: "postule", applied_at: "2026-12-01", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" }];

function setup(over: Partial<GatewayDeps> = {}, env: Record<string, string> = { MCP_CLIENT_IDS: CLIENT, OWNER_EMAILS: "juliana@example.test" }) {
  const calls = { verify: 0, client: 0, guard: 0, rate: 0, log: [] as string[], clientToken: "" };
  const f = fakeSupabase({ applications: APPS, recommendations: [], mcp_log: [] });
  const deps: GatewayDeps = {
    env,
    verify: async (t) => { calls.verify++; const c = TOKENS[t]; if (c === "down") throw new Error("auth down"); return c ?? null; },
    client: (t) => { calls.client++; calls.clientToken = t; return f.sb as SupabaseClient; },
    guardReady: async () => { calls.guard++; return true; },
    rate: async () => { calls.rate++; },
    log: async (_sb, _u, c) => { calls.log.push(`${c.tool}:${c.ok}`); },
    now: () => new Date("2026-12-18T10:00:00Z"),
    today: () => "2026-12-18",
    ...over,
  };
  const req = (o: { method?: string; auth?: string | null; origin?: string; body?: string; url?: string } = {}): GatewayReq => ({
    method: o.method ?? "POST",
    url: o.url ?? "https://jobpilot-ashy.vercel.app/api/mcp",
    header: (n) => ({ authorization: o.auth === undefined ? "Bearer owner" : o.auth, origin: o.origin ?? null }[n.toLowerCase()] ?? null),
    text: async () => o.body ?? JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  return { deps, calls, f, req, run: (o?: Parameters<typeof req>[0]) => handleHttp(req(o), deps) };
}
const parse = (r: { body?: string }) => (r.body ? JSON.parse(r.body) : null);
const callTool = (name: string, args: unknown = {}) => JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name, arguments: args } });

// ---------- ce qui est refusé, dans l'ordre, et ce qui n'est PAS touché ----------
{
  const t = setup();
  const g = await t.run({ method: "GET" });
  ok("GET : 405 avec Allow: POST, rien d'autre n'a été appelé", g.status === 405 && g.headers.Allow === "POST" && t.calls.verify === 0 && t.calls.client === 0);
  for (const m of ["PUT", "DELETE", "PATCH", "OPTIONS", "HEAD"]) ok(`${m} : 405`, (await t.run({ method: m })).status === 405);

  const o = await t.run({ origin: "https://evil.example" });
  ok("Origin d'un autre site : 403 avant tout contrôle de jeton", o.status === 403 && t.calls.verify === 0);

  const none = await t.run({ auth: null });
  ok("sans jeton : 401 avec WWW-Authenticate qui pointe la découverte", none.status === 401 && /^Bearer resource_metadata="https:\/\/jobpilot-ashy\.vercel\.app\/\.well-known\/oauth-protected-resource"$/.test(none.headers["WWW-Authenticate"]) && t.calls.verify === 0);
  ok("jeton mal formé : 401", (await t.run({ auth: "Basic abc" })).status === 401 && (await t.run({ auth: "Bearer a b" })).status === 401);
  const bad = await t.run({ auth: "Bearer nimporte" });
  ok("jeton à signature invalide : 401 invalid_token", bad.status === 401 && /invalid_token/.test(bad.headers["WWW-Authenticate"]));
  const exp = await t.run({ auth: "Bearer expired" });
  ok("jeton expiré : 401", exp.status === 401);
  ok("rôle anonyme : 401", (await t.run({ auth: "Bearer anon" })).status === 401);
  const down = await t.run({ auth: "Bearer down" });
  ok("service d'authentification injoignable : 503, pas 401 (Claude ne doit pas croire sa connexion perdue)", down.status === 503 && !down.headers["WWW-Authenticate"]);

  const br = await t.run({ auth: "Bearer browser" });
  ok("jeton d'une session ordinaire (sans client_id) : 403", br.status === 403 && !br.headers["WWW-Authenticate"]);
  ok("jeton d'une autre application : 403", (await t.run({ auth: "Bearer other" })).status === 403);
  const fr = await t.run({ auth: "Bearer friend" });
  ok("jeton d'un autre compte (un ami) : 403 qui ne cite pas son adresse", fr.status === 403 && !fr.body!.includes("ami@"));
  ok("rien n'a été demandé à la base pour tous ces refus", t.calls.client === 0 && t.calls.guard === 0 && t.calls.rate === 0);

  const off = setup({}, { OWNER_EMAILS: "juliana@example.test" });
  ok("connecteur éteint (MCP_CLIENT_IDS absent) : 503 même avec un bon jeton", (await off.run()).status === 503 && off.calls.client === 0);
}

// ---------- verrou de la base ----------
{
  const locked = setup({ guardReady: async () => false });
  const r = await locked.run();
  ok("verrou absent : 503 « reste verrouillé », aucun outil n'a tourné", r.status === 503 && /verrouillé/.test(parse(r).error) && locked.calls.rate === 0 && locked.calls.log.length === 0);
  const thrown = setup({ guardReady: async () => { throw new Error("rpc cassée : détail secret"); } });
  const r2 = await thrown.run();
  ok("verrou illisible : fermé aussi, sans détail", r2.status === 503 && !r2.body!.includes("secret"));
  const onlyOnce = setup();
  await onlyOnce.run();
  ok("le verrou est vérifié à chaque requête de la porte (le cache est dans server.ts)", onlyOnce.calls.guard === 1);
}

// ---------- limite de requêtes ----------
{
  const err429 = Object.assign(new Error("Trop de demandes : réessaie dans 10 minutes."), { status: 429 });
  const limited = setup({ rate: async () => { throw err429; } });
  const r = await limited.run();
  ok("limite atteinte : 429 avec Retry-After et le message pour la personne", r.status === 429 && r.headers["Retry-After"] === "600" && /Trop de demandes/.test(parse(r).error) && limited.calls.log.length === 0);
  const broken = setup({ rate: async () => { throw new Error("connexion refusée postgres://u:mdp@h"); } });
  const b = await broken.run();
  ok("autre panne du compteur : 500 générique, sans détail", b.status === 500 && !b.body!.includes("postgres") && !b.body!.includes("mdp"));
}

// ---------- le chemin qui marche ----------
{
  const t = setup();
  const init = await t.run({ body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude", version: "1" } } }) });
  ok("initialize : 200 JSON, jamais mis en cache", init.status === 200 && init.headers["Cache-Control"] === "no-store" && /^application\/json/.test(init.headers["Content-Type"]) && parse(init).result.serverInfo.name === "jobpilot");
  const list = await t.run();
  ok("tools/list : 21 outils (13 de suivi + 6 de travail + 2 de courrier)", parse(list).result.tools.length === 21);
  const note = await t.run({ body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) });
  ok("notification : 202 sans corps", note.status === 202 && note.body === undefined && note.headers["Cache-Control"] === "no-store");
  const call = await t.run({ body: callTool("lister_candidatures") });
  ok("tools/call : la liste vient de la base du jeton, journalisée", parse(call).result.content[0].text.includes("Acme") && t.calls.log.includes("lister_candidatures:true"));
  ok("le client de base est construit avec le jeton de la requête, jamais un autre", t.calls.clientToken === "owner");
  const badTool = await t.run({ body: callTool("supprimer_tout") });
  ok("outil qui n'existe pas : erreur de protocole, rien n'a tourné", parse(badTool).error.code === -32602 && t.calls.log.every((l) => !l.startsWith("supprimer")));
  const json = await t.run({ body: "{pas du json" });
  ok("JSON invalide : -32700 en 200 (comme le veut JSON-RPC)", json.status === 200 && parse(json).error.code === -32700);
  const huge = await t.run({ body: "x".repeat(70_000) });
  ok("corps trop gros : refusé sans être interprété", parse(huge).error.message.includes("volumineux"));
  const batch = await t.run({ body: JSON.stringify([{ jsonrpc: "2.0", id: 1, method: "ping" }]) });
  ok("lot de messages : refusé", parse(batch).error.code === -32600);
  const claudeOrigin = await t.run({ origin: "https://claude.ai" });
  ok("Origin claude.ai : accepté", claudeOrigin.status === 200);
  const sub = await t.run({ url: "https://jobpilot-ashy.vercel.app/api/mcp?x=1" });
  ok("adresse avec paramètres : acceptée, l'adresse de découverte reste celle du site", sub.status === 200);
  const err = await t.run({ auth: "Bearer nimporte", url: "https://autre-domaine.test/api/mcp" });
  ok("la découverte pointe l'origine de la requête (pas une adresse fixe)", /https:\/\/autre-domaine\.test\/\.well-known/.test(err.headers["WWW-Authenticate"]));

  const write = await t.run({ body: callTool("changer_statut", { candidature_id: APPS[0].id, statut: "refuse" }) });
  ok("écriture par le chemin complet : appliquée à la ligne de la personne du jeton", parse(write).result.isError === undefined && t.f.tables.applications[0].status === "refuse");
  ok("aucun effacement possible par la porte", !t.f.log.some((l) => l.startsWith("delete ")));
  ok("aucune réponse ne contient le jeton", ![init, list, call, write].some((r) => r.body?.includes("owner\"") && /Bearer|"owner"/.test(r.body)));
}
done();
