// « Préparer ma journée » complète la liste (paquet 42, 11 décembre 2026) : quand la vérification des annonces a écarté des offres de la liste, un tour de complément
// ne cherche que ce qui manque (quota moins les offres encore valables), avec la page suivante des sites ; la réponse dit quelles offres ont été ajoutées (pour les vérifier)
// et si les sites n'ont plus rien à donner. Fausse base et fausses sources, de bout en bout.
import { ok, done } from "./helpers";
import { fakeSupabase } from "./fake-supabase";
import { completeProfile } from "../lib/profile";
import { buildDay } from "../lib/day";
import { today } from "../lib/format";
import { MAX_PAGE } from "../lib/sources/types";

const env = process.env as Record<string, string | undefined>;
env.ADZUNA_APP_ID = "id-test"; env.ADZUNA_APP_KEY = "key-test"; env.ADZUNA_API_BASE = "http://adz.test";
delete env.JOOBLE_API_KEY;
delete env.AI_DAILY_BUDGET;

const now = new Date().toISOString();
type Hit = { id: string; title: string; description: string; company: string };
let pagesAsked: number[] = [];
let byPage: Record<number, Hit[]> = {};
(globalThis as unknown as { fetch: unknown }).fetch = async (url: string) => {
  const m = String(url).match(/\/search\/(\d+)/);
  const page = m ? Number(m[1]) : 1;
  pagesAsked.push(page);
  const results = (byPage[page] ?? []).map((h) => ({ id: h.id, title: h.title, description: h.description, created: now, redirect_url: `https://adz.test/j/${h.id}`, company: { display_name: h.company }, location: { display_name: "Paris" }, contract_time: "full_time", contract_type: "permanent" }));
  return { ok: true, status: 200, json: async () => ({ results }), text: async () => "{}" };
};

const SKILLS = "SQL Power BI Python reporting tableaux de bord";
const hit = (id: string, title = "Data Analyst"): Hit => ({ id, title, description: `${title} : ${SKILLS}`, company: `Entreprise ${id}` });
const reco = (id: string, status: string, title = "Data Analyst") => ({ id, user_id: "u1", status, senior: false, title, company: `Société ${id}`, location: "Paris", url: `https://example.com/${id}`, source: "adzuna", origin: "search", snippet: `${title} ${SKILLS}`, received_at: now, offer_id: null, quick_score: 70 });
const profile = (quota: number, dayIds: string[] | null) => completeProfile({
  skills: { "Bases de données": ["SQL", "Power BI", "Python", "Excel"] },
  targets: [{ title: "Data Analyst" }],
  preferences: { daily_quota: quota, criteria: { roles: ["Data Analyst"], zone: null, contracts: [], publishedWithin: "14", maxYears: null, saved_at: "2026-12-11T00:00:00Z" }, ...(dayIds ? { day: { date: today(), ids: dayIds, batches: 1 } } : {}) },
});
const user = { id: "u1", email: "x@y.fr" };
const run = (rows: Record<string, unknown>[], p: ReturnType<typeof profile>, opts: Parameters<typeof buildDay>[3]) => {
  const db = fakeSupabase({ recommendations: rows, profiles: [{ user_id: "u1", data: p }] });
  return buildDay(db.sb as never, user, p, opts).then((r) => ({ r, db }));
};

// ---------- complément : 4 demandées, 3 écartées par la vérification → on cherche 3, page 2 ----------
{
  pagesAsked = [];
  byPage = { 2: [hit("w1"), hit("w2"), hit("w3"), hit("w4"), hit("w5")] };
  // la liste du jour avait d1..d4 ; la vérification en a masqué 3 (statut « filtered » / « rejected »), il en reste 1 à trancher
  const rows = [reco("d1", "new"), reco("d2", "filtered"), reco("d3", "rejected"), reco("d4", "filtered")];
  const { r } = await run(rows, profile(4, ["d1", "d2", "d3", "d4"]), { refill: true, page: 2 });
  ok("complément : la page demandée est celle cherchée sur le site (page 2, pas la 1)", pagesAsked.length > 0 && pagesAsked.every((p) => p === 2), pagesAsked.join(","));
  ok("complément : seulement ce qui manque (4 demandées, 1 encore valable) → 3 ajoutées", r.added === 3 && r.addedIds.length === 3, String(r.added));
  ok("les ajoutées viennent de la page 2 (jamais une offre déjà dans la liste du jour)", r.addedIds.every((id) => !["d1", "d2", "d3", "d4"].includes(id)));
  ok("la liste garde les anciennes et ajoute les nouvelles, dans l'ordre", r.ids.slice(0, 4).join() === "d1,d2,d3,d4" && r.ids.length === 7);
  ok("le compte à trancher est de nouveau le nombre demandé (1 + 3 = 4)", r.left === 4, String(r.left));
  ok("ce n'est jamais présenté comme « liste déjà prête »", !r.resumed && !r.message);
}

// ---------- complément inutile : la liste est déjà pleine ----------
{
  pagesAsked = [];
  byPage = { 1: [hit("x1")] };
  const rows = [reco("d1", "new"), reco("d2", "new"), reco("d3", "analyzed")];
  const { r } = await run(rows, profile(3, ["d1", "d2", "d3"]), { refill: true, page: 2 });
  ok("liste pleine : rien n'est cherché, rien n'est ajouté", pagesAsked.length === 0 && r.added === 0 && r.addedIds.length === 0 && r.left === 3);
}

// ---------- sans complément, la liste prête est reprise (comportement d'avant) ----------
{
  pagesAsked = [];
  const rows = [reco("d1", "new"), reco("d2", "filtered")];
  const { r } = await run(rows, profile(4, ["d1", "d2"]), {});
  ok("sans « refill », une liste en cours est reprise telle quelle (resumed), rien n'est cherché", r.resumed === true && r.addedIds.length === 0 && pagesAsked.length === 0 && /déjà prête/.test(r.message ?? ""));
}

// ---------- premier tour : addedIds = les offres prises ----------
{
  pagesAsked = [];
  byPage = { 1: [hit("a"), hit("b"), hit("c"), hit("d"), hit("e"), hit("f"), hit("g"), hit("h")] };
  const { r } = await run([], profile(3, null), {});
  ok("premier tour : les sites sont lus à la page 1", pagesAsked.length > 0 && pagesAsked.every((p) => p === 1));
  ok("premier tour : `addedIds` = exactement les offres prises dans la liste", r.addedIds.length === 3 && r.added === 3 && r.addedIds.every((id) => r.ids.includes(id)));
  ok("sites encore généreux : pas « épuisés »", r.exhausted !== true);
}

// ---------- sites épuisés ----------
{
  pagesAsked = [];
  byPage = {};
  const { r } = await run([reco("d1", "filtered")], profile(3, ["d1"]), { refill: true, page: 3 });
  ok("une page qui ne rend plus rien : « épuisés », rien d'ajouté", r.exhausted === true && r.added === 0 && r.addedIds.length === 0);
  ok("et la réponse explique le manque (message complet + raisons à part pour l'écran)", /Aucune nouvelle offre ne correspond/.test(r.message ?? "") && typeof r.why === "string");
}

// ---------- page bornée ----------
{
  pagesAsked = [];
  byPage = { [MAX_PAGE]: [hit("z1")] };
  const { r } = await run([reco("d1", "filtered")], profile(3, ["d1"]), { refill: true, page: 99 });
  ok(`la page est bornée à ${MAX_PAGE} (jamais plus loin que ce que les sources gratuites permettent)`, pagesAsked.length > 0 && pagesAsked.every((p) => p === MAX_PAGE), pagesAsked.join(","));
  ok(`à la page ${MAX_PAGE}, les sites sont déclarés épuisés (la boucle s'arrête)`, r.exhausted === true);
  pagesAsked = [];
  await run([reco("d1", "filtered")], profile(3, ["d1"]), { refill: true, page: Number.NaN });
  ok("une page illisible retombe sur la page 1", pagesAsked.length > 0 && pagesAsked.every((p) => p === 1));
}

// ---------- route : paramètres lus et bornés ----------
{
  const { readFileSync } = await import("node:fs");
  const route = readFileSync("app/api/day/route.ts", "utf8");
  ok("la route transmet `refill` (booléen strict) et `page` (nombre fini) à buildDay", /refill: refill === true/.test(route) && /Number\.isFinite\(page\)/.test(route));
}
done();
