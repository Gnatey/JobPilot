// « Préparer ma journée » en profondeur (30 novembre, Juliana : « il doit sortir les meilleures offres, pas seulement piquer ici et là, un vrai travail de fond »).
// Quatre choses, de bout en bout, avec une fausse base et de fausses sources : (1) les titres voisins entrent dans la liste (Chargé de projet, Project manager…),
// (2) un « Chef de projet » d'un autre domaine (BTP, événementiel) n'y entre pas et le message le dit, (3) la recherche web part quand la réserve est trop mince
// pour CHOISIR (le double de la liste), pas seulement quand elle est vide, (4) les meilleures offres de l'ensemble sont prises, les autres retirées.
import { ok, done } from "./helpers";
import { fakeSupabase } from "./fake-supabase";
import { completeProfile } from "../lib/profile";
import { buildDay, wantedCandidates } from "../lib/day";

const env = process.env as Record<string, string | undefined>;
env.ADZUNA_APP_ID = "id-test"; env.ADZUNA_APP_KEY = "key-test"; env.ADZUNA_API_BASE = "http://adz.test";
delete env.JOOBLE_API_KEY;
delete env.AI_DAILY_BUDGET;

const now = new Date().toISOString();
type Hit = { id: string; title: string; description: string; company: string };
let asked: string[] = [];
let answers: Record<string, Hit[]> = {};
(globalThis as unknown as { fetch: unknown }).fetch = async (url: string) => {
  const what = (new URL(String(url)).searchParams.get("what") ?? "").toLowerCase();
  asked.push(what);
  const results = (answers[what] ?? []).map((h) => ({ id: h.id, title: h.title, description: h.description, created: now, redirect_url: `https://adz.test/j/${h.id}`, company: { display_name: h.company }, location: { display_name: "Paris" } }));
  return { ok: true, status: 200, json: async () => ({ results }), text: async () => "{}" };
};

const SKILLS = "SQL Power BI Python reporting tableaux de bord";
const profile = (quota: number, roles: string[]) => completeProfile({
  skills: { "Bases de données": ["SQL", "Power BI", "Python", "Excel", "PostgreSQL"] },
  targets: [{ title: "Data Analyst" }, { title: "Business Analyst" }],
  preferences: { daily_quota: quota, criteria: { roles, zone: null, contracts: [], publishedWithin: "14", maxYears: null, saved_at: "2026-11-30T00:00:00Z" } },
});
const reco = (id: string, title: string, snippet: string, score = 60) => ({ id, user_id: "u1", status: "new", senior: false, title, company: `Société ${id}`, location: "Paris", url: `https://example.com/${id}`, source: "adzuna", origin: "search", snippet, received_at: now, offer_id: null, quick_score: score });
const titlesOf = (db: ReturnType<typeof fakeSupabase>, ids: string[]) => ids.map((id) => (db.tables.recommendations.find((r) => r.id === id)?.title ?? `?${id}`) as string);

ok("la liste veut le double d'offres candidates (au plus 40) avant de choisir", wantedCandidates(5) === 10 && wantedCandidates(14) === 28 && wantedCandidates(30) === 40 && wantedCandidates(1) === 2);

// ---------- (1) + (2) : équivalents acceptés, autre domaine mis de côté, sans recherche web ----------
{
  const rows = [
    reco("a", "Chef de projet digital", `${SKILLS} refonte du site web`),
    reco("b", "Chargée de projet SI", `${SKILLS} ERP`),
    reco("c", "Digital Project Manager", `${SKILLS} agile`),
    reco("d", "Responsable de projets informatiques", `${SKILLS} SAP`),
    reco("btp", "Chef de projet BTP", "Pilotage de chantiers, planning, budgets. Maîtrise d'Excel et de Word.", 20),
    reco("event", "Chargé de projet événementiel", "Organisation de salons et de séminaires.", 20),
    reco("chantier", "Chef de chantier", "Gros œuvre, planning.", 20),
    reco("da", "Data Analyst", SKILLS, 90),
  ];
  asked = [];
  const p = profile(3, ["Chef de projet"]);
  const db = fakeSupabase({ recommendations: rows, profiles: [{ user_id: "u1", data: p }] });
  const r = await buildDay(db.sb as never, { id: "u1", email: "x@y.fr" }, p, { noWeb: true });
  const t = titlesOf(db, r.ids);
  ok("« Chef de projet » : le chargé, le responsable, le project manager entrent ; ni le BTP, ni l'événementiel, ni le chef de chantier, ni le Data Analyst",
    r.ids.length === 3 && t.every((x) => /projet|Project/.test(x)) && !t.some((x) => /BTP|événementiel|chantier|Data Analyst/.test(x)), JSON.stringify(t));
  ok("les deux offres de projet d'un autre domaine sont comptées « mises de côté », pas écartées en silence", r.aside === 2, String(r.aside));
  ok("réserve suffisante pour choisir (4 candidates, liste de 3 : le double serait 6) : mais noWeb, aucune requête", asked.length === 0);
}

// ---------- (3) + (4) : réserve mince → recherche web ; les meilleures de l'ensemble sont prises ----------
{
  const rows = [
    reco("old1", "Chef de projet digital", "refonte du site web, un peu de suivi", 20),
    reco("btp", "Chef de projet BTP", "Pilotage de chantiers, planning, budgets.", 20),
  ];
  asked = [];
  answers = {
    "chef de projet data": [{ id: "w1", title: "Chef de projet Data", description: `${SKILLS} Python`, company: "Acme" }],
    "chargé de projet data": [{ id: "w2", title: "Chargé de projet data H/F", description: `${SKILLS} Power BI pilotage`, company: "Beta" }, { id: "w3", title: "Chargé de projet data", description: `${SKILLS}`, company: "Gamma" }],
    "project manager data": [{ id: "w4", title: "Data Project Manager", description: `${SKILLS} agile`, company: "Delta" }],
    "chef de projet": [{ id: "w5", title: "Chef de projet travaux", description: "Chantier, planning, budgets, sous-traitants.", company: "Bâtiment SA" }],
  };
  const p = profile(2, ["Chef de projet Data", "Chef de projet"]);
  const db = fakeSupabase({ recommendations: rows, profiles: [{ user_id: "u1", data: p }] });
  const r = await buildDay(db.sb as never, { id: "u1", email: "x@y.fr" }, p);
  const t = titlesOf(db, r.ids);
  ok("réserve mince (1 candidate pour une liste de 2 : il en faut 4) : la recherche web part", r.web?.searched === true && asked.length > 0, asked.join("|"));
  ok("les titres voisins sont cherchés sur le site avec le domaine saisi (« chargé de projet data », « project manager data »)", asked.includes("chargé de projet data") && asked.includes("project manager data") && asked.includes("chef de projet data") && asked.includes("chef de projet"), asked.join("|"));
  ok("la liste prend les 2 MEILLEURES de l'ensemble (réserve + web), pas les premières venues : les offres data bien notées, pas l'ancienne offre faible", r.ids.length === 2 && t.every((x) => /data/i.test(x)), JSON.stringify(t));
  ok("« Chef de projet travaux » (web) et « Chef de projet BTP » (réserve) sont d'un autre domaine : jamais dans la liste, jamais rangés par la recherche", !t.some((x) => /travaux|BTP/.test(x)) && !db.tables.recommendations.some((x) => x.title === "Chef de projet travaux"));
  ok("ce que la recherche a rangé sans que la liste le prenne est retiré (13 novembre) ; la réserve d'avant reste", db.tables.recommendations.filter((x) => String(x.id).startsWith("recommendations-")).length === 2 && db.tables.recommendations.some((x) => x.id === "old1"), JSON.stringify(db.tables.recommendations.map((x) => [x.id, x.title])));
}

// ---------- Assez de candidates : pas de recherche ----------
{
  const rows = ["a", "b", "c", "d"].map((k, i) => reco(k, `Chargé de projet digital ${i + 1}`, `${SKILLS} web`));
  asked = [];
  const p = profile(2, ["Chef de projet"]);
  const db = fakeSupabase({ recommendations: rows, profiles: [{ user_id: "u1", data: p }] });
  const r = await buildDay(db.sb as never, { id: "u1", email: "x@y.fr" }, p);
  ok("4 candidates pour une liste de 2 (= le double) : la réserve suffit pour bien choisir, aucune requête aux sites", r.web?.searched === false && asked.length === 0 && r.ids.length === 2);
}

// ---------- Le message dit ce qui a été mis de côté ----------
{
  asked = [];
  answers = {};
  const rows = [reco("btp", "Chef de projet BTP", "Pilotage de chantiers, planning, budgets.", 20), reco("ok", "Chef de projet digital", `${SKILLS} web`)];
  const p = profile(5, ["Chef de projet"]);
  const db = fakeSupabase({ recommendations: rows, profiles: [{ user_id: "u1", data: p }] });
  const r = await buildDay(db.sb as never, { id: "u1", email: "x@y.fr" }, p);
  ok("liste incomplète : le message dit combien d'offres au bon intitulé sont d'un autre domaine, et quels titres voisins ont été cherchés", /1 offre au bon intitulé est d'un autre domaine que le tien/.test(r.message ?? "") && /titres voisins de tes postes/.test(r.message ?? ""), r.message);
}
done();
