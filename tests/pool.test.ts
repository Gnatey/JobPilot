// Le vivier de Recommandées (paquet 72, 21 décembre 2026) : tenu autour de 100 offres « au chaud », sans analyse ni score ; rempli par le CODE (sites d'offres, alertes e-mail) quand il passe sous 50 ;
// une offre n'en sort d'office que sur une PREUVE ÉCRITE (annonce retirée, anglais exigé, années au-delà de la limite, titre senior, phrase refusée) ; une annonce illisible reste au chaud.
// Logique pure + fausse base + fausses sources, de bout en bout.
import { ok, done } from "./helpers";
import { fakeSupabase } from "./fake-supabase";
import { completeProfile } from "../lib/profile";
import { POOL_MIN, POOL_TARGET, POOL_VERIFY_MAX, poolEffect, poolNeed, waitAtMost } from "../lib/pool";
import { countPool, isOwnerId, refillPool } from "../lib/pool-db";
import type { OfferRead } from "../lib/fetch-offer";

const env = process.env as Record<string, string | undefined>;
env.ADZUNA_APP_ID = "id-test"; env.ADZUNA_APP_KEY = "key-test"; env.ADZUNA_API_BASE = "http://adz.test";
delete env.JOOBLE_API_KEY;
delete env.AI_DAILY_BUDGET;
env.OWNER_EMAILS = "owner@x.fr";
delete env.SEED_PROFILE_EMAIL;

// ---------- combien il manque ----------
ok("le vivier vise 100 et repart sous 50", POOL_TARGET === 100 && POOL_MIN === 50);
ok("poolNeed : au moins 50 offres = rien à chercher", poolNeed(50) === 0 && poolNeed(51) === 0 && poolNeed(100) === 0 && poolNeed(240) === 0);
ok("poolNeed : sous 50, on complète jusqu'à 100", poolNeed(49) === 51 && poolNeed(10) === 90 && poolNeed(0) === 100);
ok("poolNeed : un compte abîmé (négatif, NaN, décimal) ne fait jamais planter", poolNeed(-5) === 100 && poolNeed(Number.NaN) === 100 && poolNeed(49.4) === 51 && poolNeed(Infinity) === 100);

// ---------- ce que devient une offre dont on a lu la page ----------
const base = { status: "new", title: "Data Analyst", maxYears: 3 as number | null, phrases: [] as unknown, verdict: "online" as const };
const clean = "Data Analyst : reporting Power BI, SQL, tableaux de bord pour la direction. Vous avez 2 ans d'expérience.";
ok("page lue sans rien d'écrit contre les critères : l'offre reste au chaud", poolEffect({ ...base, text: clean }) === null);
const gone = poolEffect({ ...base, verdict: "gone", text: null });
ok("annonce prouvée retirée : Écartées, « Offre plus disponible » (neutre)", gone?.status === "rejected" && gone.hid === "gone" && /expiree/.test(gone.reject_reason));
const en = poolEffect({ ...base, text: `${clean} Anglais courant exigé.` });
ok("anglais EXIGÉ écrit dans l'annonce : Masquées, avec la phrase", en?.status === "filtered" && /^fit_texte:/.test(en.reject_reason) && /anglais/i.test(en.why));
ok("« anglais un plus » ou « notions d'anglais » ne fait rien", poolEffect({ ...base, text: `${clean} Anglais un plus.` }) === null && poolEffect({ ...base, text: `${clean} Notions d'anglais.` }) === null);
const yrs = poolEffect({ ...base, text: `${clean} Minimum 5 ans d'expérience.` });
ok("5 ans demandés (limite 3) : Masquées, hid = years", yrs?.status === "filtered" && yrs.hid === "years" && /5 an/.test(yrs.why));
ok("« confirmé » seul n'écarte jamais (règle de Juliana : c'est 3 ans)", poolEffect({ ...base, text: `${clean} Profil confirmé.` }) === null);
ok("« 3 à 5 ans » passe (c'est 3)", poolEffect({ ...base, text: `${clean} Entre 3 et 5 ans d'expérience.` }) === null);
ok("titre senior ou lead : Masquées", poolEffect({ ...base, title: "Lead Data Analyst", text: clean })?.status === "filtered");
ok("stage ou alternance dans le titre : Masquées", poolEffect({ ...base, title: "Data Analyst en alternance", text: clean })?.status === "filtered");
const ph = poolEffect({ ...base, phrases: ["école d'ingénieur"], text: `${clean} Diplômé d'une école d'ingénieur.` });
ok("une phrase refusée de sa liste, écrite dans l'annonce : Masquées", ph?.status === "filtered" && /école d'ingénieur/.test(ph.why));
ok("annonce illisible (site qui bloque, page vide) : JAMAIS touchée (RÈGLE N° 2)", poolEffect({ ...base, verdict: "unknown", text: null }) === null && poolEffect({ ...base, verdict: "skipped", text: null }) === null && poolEffect({ ...base, text: "" }) === null);
ok("une offre déjà analysée ou tranchée n'est jamais écartée toute seule", poolEffect({ ...base, status: "analyzed", text: `${clean} Anglais courant exigé.` }) === null && poolEffect({ ...base, status: "rejected", verdict: "gone", text: null }) === null);
ok("sans limite d'années connue, la limite par défaut (3) s'applique", poolEffect({ ...base, maxYears: null, text: "Data Analyst : reporting Power BI. 5 ans d'expérience minimum." })?.hid === "years");

// ---------- attendre sans bloquer ----------
{
  const t0 = Date.now();
  await waitAtMost(Promise.resolve(1), 2_000);
  ok("waitAtMost : rend la main dès que la tâche est finie", Date.now() - t0 < 500);
  const t1 = Date.now();
  await waitAtMost(new Promise(() => undefined), 40);
  ok("waitAtMost : rend la main au bout du délai quand la tâche ne finit pas", Date.now() - t1 >= 35 && Date.now() - t1 < 1_000);
  await waitAtMost(Promise.reject(new Error("boom")), 1_000);
  ok("waitAtMost : une tâche qui échoue ne fait jamais échouer l'attente", true);
}

// ---------- propriétaire ----------
{
  const admin = (email: string | null | "throw") => ({ auth: { admin: { getUserById: async () => { if (email === "throw") throw new Error("réseau"); return { data: { user: email ? { email } : null } }; } } } }) as never;
  ok("isOwnerId : l'adresse du propriétaire (casse libre) est reconnue", await isOwnerId(admin("owner@x.fr"), "u1") && await isOwnerId(admin("Owner@X.fr"), "u1"));
  ok("isOwnerId : un ami, un compte sans adresse ou une erreur = non (jamais d'ouverture par doute)", !(await isOwnerId(admin("ami@x.fr"), "u1")) && !(await isOwnerId(admin(null), "u1")) && !(await isOwnerId(admin("throw"), "u1")));
}

// ---------- remplissage de bout en bout (fausse base, fausses sources) ----------
const now = new Date().toISOString();
type Hit = { id: string; title: string; description: string; company: string };
let pagesAsked: number[] = [];
let byPage: Record<number, Hit[]> = {};
let sourceDown = false;
(globalThis as unknown as { fetch: unknown }).fetch = async (url: string) => {
  if (sourceDown) throw new Error("source en panne");
  const m = String(url).match(/\/search\/(\d+)/);
  const page = m ? Number(m[1]) : 1;
  pagesAsked.push(page);
  const results = (byPage[page] ?? []).map((h) => ({ id: h.id, title: h.title, description: h.description, created: now, redirect_url: `https://adz.test/j/${h.id}`, company: { display_name: h.company }, location: { display_name: "Paris" }, contract_time: "full_time", contract_type: "permanent" }));
  return { ok: true, status: 200, json: async () => ({ results }), text: async () => "{}" };
};
const SKILLS = "SQL Power BI Python reporting tableaux de bord";
const hit = (id: string, title = "Data Analyst"): Hit => ({ id, title, description: `${title} : ${SKILLS}`, company: `Entreprise ${id}` });
const hits = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => hit(`${prefix}${i + 1}`));
const reco = (id: string, status = "new", extra: Record<string, unknown> = {}) => ({ id, user_id: "u1", status, senior: false, title: "Data Analyst", company: `Société ${id}`, location: "Paris", url: `https://example.com/${id}`, source: "adzuna", origin: "search", snippet: `Data Analyst ${SKILLS}`, received_at: now, offer_id: null, quick_score: 70, dedupe_key: `k:${id}`, ...extra });
const profile = (prefs: Record<string, unknown> = {}) => completeProfile({
  skills: { "Bases de données": ["SQL", "Power BI", "Python", "Excel"] },
  targets: [{ title: "Data Analyst" }],
  preferences: { daily_quota: 10, criteria: { roles: ["Data Analyst"], zone: null, contracts: [], publishedWithin: "14", maxYears: null, saved_at: "2026-12-11T00:00:00Z" }, ...prefs },
});
const setup = (n: number, prefs: Record<string, unknown> = {}, extraRows: Record<string, unknown>[] = []) => {
  const p = profile(prefs);
  const rows = [...Array.from({ length: n }, (_, i) => reco(`c${i + 1}`)), ...extraRows];
  return fakeSupabase({ recommendations: rows, profiles: [{ user_id: "u1", data: p }] });
};
const statusOf = (db: ReturnType<typeof setup>, id: string) => (db.tables.recommendations ?? []).find((r) => r.id === id || r.dedupe_key === id);

// 60 offres au chaud : assez, rien n'est cherché
{
  pagesAsked = []; byPage = { 1: hits("a", 5) };
  const db = setup(60);
  const r = await refillPool(db.sb as never, "u1", { pages: 3 });
  ok("assez d'offres au chaud (60) : rien n'est cherché ni ajouté", r.skipped === "assez d'offres au chaud" && pagesAsked.length === 0 && r.added === 0 && r.before === 60 && r.after === 60);
}

// 10 offres : on complète avec les sites, page après page, sans analyse ni score
{
  pagesAsked = []; byPage = { 1: hits("a", 30), 2: hits("b", 30), 3: hits("c", 30), 4: hits("d", 30) };
  const db = setup(10);
  const r = await refillPool(db.sb as never, "u1", { pages: 3, maxRequests: 6 });
  ok("sous 50 : les sites sont lus, page après page (1 à 3), jamais au-delà de ce qui est demandé", pagesAsked.length > 0 && Math.max(...pagesAsked) <= 3 && !pagesAsked.includes(4));
  ok("le vivier est rempli par le code : 10 + les offres des sites", r.before === 10 && r.fromSites > 0 && r.after === 10 + r.fromSites && r.added === r.fromSites, JSON.stringify(r));
  ok("il ne dépasse pas ce qu'il faut : arrêt dès que le compte est atteint (page suivante non lue si inutile)", r.after <= 10 + 90 + 30);
  const stored = (db.tables.recommendations ?? []).filter((x) => x.origin === "search" && x.status === "new");
  ok("rien n'est analysé : aucune offre analysée, aucun lien vers une offre", (db.tables.offers ?? []).length === 0 && stored.every((x) => x.offer_id == null || x.offer_id === undefined) && stored.every((x) => x.status === "new"));
  ok("les offres rangées sont classées par le pré-score du code (quick_score renseigné)", stored.length > 0 && stored.every((x) => typeof x.quick_score === "number"));
  ok("rien n'est supprimé : les 10 d'avant sont toujours là", (db.tables.recommendations ?? []).filter((x) => /^c\d+$/.test(String(x.id))).length === 10);
  ok("countPool compte les offres À trier, hors « trop senior »", await countPool(db.sb as never, "u1") === r.after);
}

// pile de 200 offres déjà là mais vieilles de plus de 3 semaines : elles ne comptent plus (Masquées), le vivier est rempli
{
  pagesAsked = []; byPage = { 1: hits("a", 20) };
  const old = new Date(Date.now() - 30 * 864e5).toISOString();
  const db = setup(0, {}, Array.from({ length: 60 }, (_, i) => reco(`o${i + 1}`, "new", { received_at: old })));
  const r = await refillPool(db.sb as never, "u1", { pages: 1 });
  ok("les offres de plus de 3 semaines sont rangées en Masquées avant le compte, puis le vivier est rempli", r.before === 0 && r.fromSites > 0 && (db.tables.recommendations ?? []).filter((x) => x.status === "filtered" && /^o\d+$/.test(String(x.id))).length === 60, JSON.stringify(r));
}

// vérification : seules les preuves écrites sortent, une annonce illisible reste
{
  pagesAsked = [];
  byPage = { 1: [hit("gone1"), hit("eng1"), hit("yrs1"), hit("blk1"), hit("ok1"), hit("sen1", "Data Analyst Senior")] };
  const db = setup(10, { refused_phrases: ["école d'ingénieur"] });
  const asked: string[] = [];
  const read = async (url: string): Promise<OfferRead> => {
    asked.push(url);
    if (url.includes("gone1")) return { text: null, gone: true, why: "le site répond « page introuvable » (404)" };
    if (url.includes("eng1")) return { text: `Data Analyst. Vous maîtrisez SQL et Power BI. Anglais courant exigé. ${"x".repeat(200)}`, gone: false };
    if (url.includes("yrs1")) return { text: `Data Analyst. Minimum 5 ans d'expérience en BI. ${"x".repeat(200)}`, gone: false };
    if (url.includes("blk1")) return { text: null, gone: false }; // page illisible
    return { text: `Data Analyst. Reporting Power BI, SQL. 2 ans d'expérience. ${"x".repeat(200)}`, gone: false, posted: new Date().toISOString() };
  };
  const r = await refillPool(db.sb as never, "u1", { pages: 1, verify: true, read });
  const row = (id: string) => (db.tables.recommendations ?? []).find((x) => String(x.dedupe_key).includes(id) || String(x.url).includes(id));
  ok("la page de chaque offre rangée est lue (six à la fois), sans IA", asked.length >= 4, String(asked.length));
  ok("annonce retirée : Écartées (« Offre plus disponible »)", row("gone1")?.status === "rejected" && /expiree/.test(String(row("gone1")?.reject_reason)), JSON.stringify(row("gone1")));
  ok("anglais exigé écrit dans l'annonce : Masquées avec le pourquoi", row("eng1")?.status === "filtered" && /fit_texte:.*anglais/i.test(String(row("eng1")?.reject_reason)));
  ok("5 ans demandés : Masquées avec le pourquoi", row("yrs1")?.status === "filtered" && /fit_texte:.*5 an/.test(String(row("yrs1")?.reject_reason)));
  ok("page illisible : l'offre RESTE au chaud (jamais écartée sur un doute)", row("blk1")?.status === "new");
  ok("annonce sans rien contre les critères : au chaud", row("ok1")?.status === "new");
  ok("le bilan compte les pages lues, les retirées et les écartées pour un critère", r.verified === 4 + 0 || r.verified >= 4, JSON.stringify(r));
  ok("le bilan : 1 retirée, au moins 2 écartées par un critère écrit, et le vivier recompté après", r.gone === 1 && r.broke >= 2 && r.after === (db.tables.recommendations ?? []).filter((x) => x.status === "new" && x.senior !== true).length, JSON.stringify(r));
}

// plafond de pages lues
{
  pagesAsked = []; byPage = { 1: hits("m", 80) };
  const db = setup(0);
  const asked: string[] = [];
  const r = await refillPool(db.sb as never, "u1", { pages: 1, verify: true, read: async (u) => { asked.push(u); return { text: null, gone: false }; } });
  ok("au plus 60 pages lues par passage (le reste attend l'analyse, qui relit la page)", POOL_VERIFY_MAX === 60 && asked.length <= 60 && r.added > 0, String(asked.length));
}

// panne d'une source : noté, rien ne casse, rien n'est perdu
{
  pagesAsked = []; sourceDown = true; byPage = { 1: hits("a", 5) };
  const db = setup(10);
  const r = await refillPool(db.sb as never, "u1", { pages: 2 });
  sourceDown = false;
  ok("source en panne : le passage ne plante pas, il le dit, le vivier est inchangé", r.added === 0 && r.after === 10 && !!r.note, JSON.stringify(r));
}

// alertes e-mail demandées sans Gmail connecté : jamais d'erreur
{
  pagesAsked = []; byPage = { 1: hits("a", 5) };
  const db = setup(10);
  const r = await refillPool(db.sb as never, "u1", { alerts: true, pages: 1 });
  ok("alertes demandées sans Gmail connecté : rien de lu, les sites prennent le relais", r.fromAlerts === 0 && r.fromSites > 0, JSON.stringify(r));
}

// aucun poste à chercher
{
  pagesAsked = [];
  const p = completeProfile({ skills: {}, targets: [], experiences: [], preferences: {} });
  const db = fakeSupabase({ recommendations: [], profiles: [{ user_id: "u1", data: p }] });
  const r = await refillPool(db.sb as never, "u1", { pages: 1 });
  ok("sans poste saisi ni profil à suivre : rien n'est cherché, la raison est dite", pagesAsked.length === 0 && r.added === 0 && /aucun poste/.test(r.note ?? ""), JSON.stringify(r));
}

done();
