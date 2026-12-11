// 11 décembre 2026, Juliana : « ma journée ne doit pas rechercher des offres, c'est fini ; cette option se déplace dans l'onglet Recherche… Préparer ma journée doit faire
// tout le reste sauf ça ». Deux gestes séparés : « Rechercher des offres » (alertes e-mail, puis sites d'emploi, le nombre voulu) et « Préparer ma journée » (Suivi, choix
// parmi les offres DÉJÀ reçues, Tri rapide). Fausse base, fausses sources, sans réseau.
import { readFileSync } from "node:fs";
import { ok, done } from "./helpers";
import { fakeSupabase } from "./fake-supabase";
import { completeProfile } from "../lib/profile";
import { buildDay, searchOffers } from "../lib/day";

const env = process.env as Record<string, string | undefined>;
env.ADZUNA_APP_ID = "id-test"; env.ADZUNA_APP_KEY = "key-test"; env.ADZUNA_API_BASE = "http://adz.test";
delete env.JOOBLE_API_KEY;
delete env.AI_DAILY_BUDGET;

const now = new Date().toISOString();
type Hit = { id: string; title: string; description: string; company: string };
let asked: string[] = [];
let answers: Hit[] = [];
(globalThis as unknown as { fetch: unknown }).fetch = async (url: string) => {
  asked.push((new URL(String(url)).searchParams.get("what") ?? "").toLowerCase());
  const results = answers.map((h) => ({ id: h.id, title: h.title, description: h.description, created: now, redirect_url: `https://adz.test/j/${h.id}`, company: { display_name: h.company }, location: { display_name: "Paris" } }));
  return { ok: true, status: 200, json: async () => ({ results }), text: async () => "{}" };
};

const SKILLS = "SQL Power BI Python reporting tableaux de bord";
const profile = (quota: number) => completeProfile({
  skills: { "Bases de données": ["SQL", "Power BI", "Python", "Excel", "PostgreSQL"] },
  targets: [{ title: "Data Analyst" }],
  preferences: { daily_quota: quota, criteria: { roles: ["Data Analyst"], zone: null, contracts: [], publishedWithin: "14", maxYears: null, saved_at: "2026-12-11T00:00:00Z" } },
});
const reco = (id: string, title: string, snippet: string, score = 60) => ({ id, user_id: "u1", status: "new", senior: false, title, company: `Société ${id}`, location: "Paris", url: `https://example.com/${id}`, source: "adzuna", origin: "search", snippet, received_at: now, offer_id: null, quick_score: score });

// ---------- « Rechercher des offres » : range au plus `want` nouvelles offres, les meilleures, sans toucher à la liste du jour ----------
{
  asked = [];
  answers = [1, 2, 3, 4, 5].map((n) => ({ id: `w${n}`, title: `Data Analyst ${n}`, description: `${SKILLS} offre ${n}`, company: `Entreprise ${n}` }));
  const p = profile(3);
  const old = reco("old", "Data Analyst senior fraîchement reçu", SKILLS, 80);
  const db = fakeSupabase({ recommendations: [old], profiles: [{ user_id: "u1", data: p }] });
  const before = JSON.stringify(db.tables.profiles);
  const r = await searchOffers(db.sb as never, { id: "u1", email: "x@y.fr" }, p, { want: 2 });
  const fresh = db.tables.recommendations.filter((x) => x.id !== "old");
  ok("la recherche part sur les sites", r.web.searched === true && asked.length > 0, asked.join("|"));
  ok("5 offres lues, 2 voulues : exactement 2 nouvelles restent rangées dans « À trier »", r.added === 2 && fresh.length === 2 && fresh.every((x) => x.status === "new"), `${r.added} / ${fresh.length}`);
  ok("l'offre déjà reçue n'est jamais retirée ni comptée", db.tables.recommendations.some((x) => x.id === "old"));
  ok("la liste du jour et le profil ne bougent pas (la recherche ne prépare pas la journée)", JSON.stringify(db.tables.profiles) === before);
  ok("assez d'offres : aucun message d'écart", r.message === undefined, String(r.message));
}
{
  asked = [];
  answers = [{ id: "w1", title: "Data Analyst", description: SKILLS, company: "Seule SA" }];
  const p = profile(3);
  const db = fakeSupabase({ recommendations: [], profiles: [{ user_id: "u1", data: p }] });
  const r = await searchOffers(db.sb as never, { id: "u1", email: "x@y.fr" }, p, { want: 3 });
  ok("1 offre trouvée pour 3 voulues : le dit, avec le nombre", r.added === 1 && /1 nouvelle offre sur 3 voulues/.test(r.message ?? ""), String(r.message));
}
{
  // Aucune source branchée : pas d'erreur, un message clair
  const saved = { id: env.ADZUNA_APP_ID, key: env.ADZUNA_APP_KEY };
  delete env.ADZUNA_APP_ID; delete env.ADZUNA_APP_KEY;
  asked = [];
  const p = profile(3);
  const db = fakeSupabase({ recommendations: [], profiles: [{ user_id: "u1", data: p }] });
  const r = await searchOffers(db.sb as never, { id: "u1", email: "x@y.fr" }, p, { want: 3 });
  ok("sans source de recherche : 0 offre, aucune requête, le message renvoie vers les alertes Gmail", r.added === 0 && asked.length === 0 && /alertes Gmail/.test(r.message ?? ""), String(r.message));
  env.ADZUNA_APP_ID = saved.id; env.ADZUNA_APP_KEY = saved.key;
}

// ---------- « Préparer ma journée » : choisit parmi l'existant, ne cherche RIEN ----------
{
  asked = [];
  answers = [{ id: "w1", title: "Data Analyst", description: SKILLS, company: "Jamais lue SA" }];
  const p = profile(5);
  const db = fakeSupabase({ recommendations: [reco("a", "Data Analyst", SKILLS, 70), reco("b", "Data Analyst junior", SKILLS, 60)], profiles: [{ user_id: "u1", data: p }] });
  const r = await buildDay(db.sb as never, { id: "u1", email: "x@y.fr" }, p, { noWeb: true });
  ok("liste de 5 demandée, 2 offres en réserve : aucune requête aux sites, la liste prend les 2", asked.length === 0 && r.ids.length === 2 && r.web?.searched === false, `${asked.join("|")} / ${r.ids.length}`);
  ok("le message dit d'aller dans « Rechercher des offres », jamais « élargis ta période »", /Rechercher des offres/.test(r.message ?? "") && !/Élargis/.test(r.message ?? ""), String(r.message));
}

// ---------- Câblage : route et écran ----------
const route = readFileSync("app/api/day/route.ts", "utf8");
ok("la route /api/day cherche seulement avec `search: true` ; « Préparer ma journée » passe toujours `noWeb: true`", /search === true\) return searchOffers\(/.test(route) && /buildDay\(supabase, user, profile, \{ more: more === true, noWeb: true \}\)/.test(route));
const page = readFileSync("app/recherche/page.tsx", "utf8");
const body = (name: string) => { const i = page.indexOf(`async function ${name}(`); const j = page.indexOf("\n  async function ", i + 10); return page.slice(i, j); };
const searchFn = body("searchNow"), dayFn = body("prepareDay");
ok("« Rechercher des offres » lit les alertes e-mail PUIS les sites, et ne touche pas au Suivi ni à la liste du jour", searchFn.indexOf("await readMails(quota)") > 0 && searchFn.indexOf('"/api/day"') > searchFn.indexOf("await readMails(quota)") && /search: true/.test(searchFn) && !/updateSuivi|router\.push\("\/recommandees\/tri/.test(searchFn));
ok("« Préparer ma journée » met le Suivi à jour puis choisit : ni lecture des alertes, ni recherche sur les sites", dayFn.indexOf("await updateSuivi()") > 0 && !/readMails|search: true/.test(dayFn));
ok("l'écran a trois boutons numérotés : Valider, Rechercher des offres, Préparer ma journée", /Valider mes critères/.test(page) && /Rechercher des offres \(\{quota\}\)/.test(page) && /Préparer ma journée \(\{quota\}\)/.test(page) && page.indexOf("Rechercher des offres ({quota})") < page.indexOf("Préparer ma journée ({quota})"));
done();
