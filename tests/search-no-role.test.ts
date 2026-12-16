// Recherche sans poste saisi (12 décembre 2026, Juliana : « faudrait pouvoir faire des recherches sans forcément remplir cette case… je ne sais pas quoi chercher, j'ai rien en tête »).
// Lecture prise : quand aucun poste n'est saisi, la recherche suit les cibles du profil (à défaut, les intitulés de ses expériences) ; le reste des critères (zone, contrats,
// période, années, mots exclus) est gardé. Sans réseau, sans vraie base : fausse base et fausses sources, de bout en bout.
import { readFileSync } from "node:fs";
import { ok, done } from "./helpers";
import { fakeSupabase } from "./fake-supabase";
import { completeProfile } from "../lib/profile";
import { activeCriteria, buildDay, sanitizeSaved, toSearchCriteria } from "../lib/day";
import { profileRoles } from "../lib/profile-roles";
import { appliedRoles } from "../lib/applied-roles";
import { loadAppliedRoles } from "../lib/applied-roles-db";

const env = process.env as Record<string, string | undefined>;
env.ADZUNA_APP_ID = "id-test"; env.ADZUNA_APP_KEY = "key-test"; env.ADZUNA_API_BASE = "http://adz.test";
delete env.JOOBLE_API_KEY;
delete env.AI_DAILY_BUDGET;

const read = (p: string) => readFileSync(p, "utf8"); // les tests tournent depuis la racine du dépôt

// ---------- profileRoles : logique pure ----------
const t = (...titles: string[]) => titles.map((title, i) => ({ id: `t${i}`, title, pitch: "" }));
ok("les cibles du profil, dans l'ordre du profil", profileRoles({ targets: t("Data Analyst", "BI Analyst", "Analytics Engineer"), experiences: [] }).join("|") === "Data Analyst|BI Analyst|Analytics Engineer");
ok("5 postes au plus quand rien n'est saisi (la limite ne vaut plus pour une recherche saisie), doublons et vides écartés sans tenir compte de la casse",
  profileRoles({ targets: t("A1", "a1", " ", "B2", "C3", "D4", "E5", "F6"), experiences: [] }).join("|") === "A1|B2|C3|D4|E5");
ok("sans cible : les intitulés des expériences les plus récentes, la base d'abord, 3 au plus", (() => {
  const exp = (role: string, start: string, end: string, base?: string) => ({ id: role, company: "X", role, role_base: base, start, end, achievements: [] });
  const r = profileRoles({ targets: [], experiences: [
    exp("Assistante d'accueil", "2019", "2020"), exp("Chargée de projet numérique – SIRH", "2025", "2026", "Chargée de projet numérique"),
    exp("Data Analyst", "2023", "2024"), exp("Stagiaire", "2018", "2018"),
  ] as never });
  return r.join("|") === "Chargée de projet numérique|Data Analyst|Assistante d'accueil";
})());
ok("rien nulle part : liste vide, sans planter sur des valeurs étranges", profileRoles({ targets: [], experiences: [] }).length === 0 && profileRoles(null).length === 0 && profileRoles({ targets: [null, { title: 5 }] as never, experiences: "x" as never }).length === 0);

// ---------- activeCriteria : critères validés SANS poste ----------
const base = { skills: { "Bases de données": ["SQL", "Power BI", "Python", "Excel"] }, targets: t("Data Analyst", "Business Analyst") };
const zone = { scope: "departement" as const, departments: [{ code: "75", name: "Paris" }], cities: [] };
const saved = (roles: string[]) => ({ roles, zone, contracts: ["CDI"], publishedWithin: "7" as const, maxYears: 3, exclude: "stage", saved_at: "2026-12-12T00:00:00Z" });
const emptyRoles = completeProfile({ ...base, preferences: { daily_quota: 4, criteria: saved([]) } });
const c1 = activeCriteria(emptyRoles);
ok("sans poste saisi : les postes viennent du profil", c1.roles.join("|") === "Data Analyst|Business Analyst", c1.roles.join("|"));
ok("… et le reste des critères validés est GARDÉ (zone, contrat, période, années, mots exclus)", c1.zone?.scope === "departement" && c1.contracts.join() === "CDI" && c1.publishedWithin === "7" && c1.maxYears === 3 && c1.exclude === "stage");
ok("les postes saisis restent ceux de la personne (le profil n'y touche pas)", activeCriteria(completeProfile({ ...base, preferences: { criteria: saved(["Chef de projet"]) } })).roles.join() === "Chef de projet");
ok("une cible ajoutée au profil est suivie sans rien ré-enregistrer", activeCriteria(completeProfile({ ...base, targets: t("Data Analyst", "Business Analyst", "Data Engineer"), preferences: { criteria: saved([]) } })).roles.length === 3);
ok("sans critères validés : toujours le questionnaire (cibles du profil)", activeCriteria(completeProfile({ ...base })).roles.join("|") === "Data Analyst|Business Analyst");
ok("le format des sources reçoit ces postes (jamais une requête vide)", toSearchCriteria(c1).keywords === "Data Analyst, Business Analyst");
ok("l'enregistrement accepte une liste de postes vide", sanitizeSaved({ roles: [], zone: null }).roles.length === 0);

// ---------- buildDay de bout en bout : fausses sources, requête réellement envoyée ----------
const now = new Date().toISOString();
const asked: string[] = [];
(globalThis as unknown as { fetch: unknown }).fetch = async (url: string) => {
  asked.push(decodeURIComponent(String(new URL(url).searchParams.get("what") ?? "")));
  const results = Array.from({ length: 6 }, (_, i) => ({ id: `w${i}`, title: "Data Analyst", description: "Data Analyst : SQL Power BI Python reporting tableaux de bord", created: now, redirect_url: `https://adz.test/j/${i}`, company: { display_name: `Entreprise ${i}` }, location: { display_name: "Paris" }, contract_time: "full_time" }));
  return { ok: true, status: 200, json: async () => ({ results }), text: async () => "{}" };
};
const user = { id: "u1", email: "x@y.fr" };
{
  const { sb } = fakeSupabase({ recommendations: [], profiles: [{ user_id: "u1", data: emptyRoles }] });
  const r = await buildDay(sb as never, user, emptyRoles, {});
  ok("sans poste saisi, les sites reçoivent les cibles du profil", asked.length > 0 && asked.some((q) => /data analyst/i.test(q)), JSON.stringify(asked));
  ok("… et le message de la liste ne parle pas d'un poste vide (« à «  » »)", !/« +»/.test(r.message ?? ""), r.message);
}
{
  // Aucun poste ni dans la recherche ni dans le profil : une erreur claire, sans rien chercher
  asked.length = 0;
  const nothing = completeProfile({ skills: {}, targets: [], preferences: { criteria: saved([]) } });
  const { sb } = fakeSupabase({ recommendations: [], profiles: [{ user_id: "u1", data: nothing }] });
  let err = "";
  await buildDay(sb as never, user, nothing, {}).catch((e: Error) => { err = e.message; });
  ok("aucun poste nulle part : message clair, aucune recherche envoyée", /Aucun poste saisi/.test(err) && asked.length === 0, err);
}

// ---------- câblage : serveur et écran ----------
const criteriaRoute = read("app/api/criteria/route.ts");
const searchRoute = read("app/api/search/route.ts");
const page = read("app/recherche/page.tsx");
const day = read("lib/day.ts");
ok("la route des critères n'exige plus de poste (seulement un poste OU un profil qui en a)", !/Choisis au moins un poste/.test(criteriaRoute) && /profileRoles\(profile, applied\)/.test(criteriaRoute));
ok("la recherche enregistrée du matin reçoit les postes du profil, jamais des mots vides", /toSearchCriteria\(fallback\.length \? \{ \.\.\.crit, roles: fallback \} : crit\)/.test(criteriaRoute));
ok("l'aperçu complète les mots par les candidatures et le profil AVANT de compter l'action au quota", /profileRoles\(profile, applied\)/.test(searchRoute) && /loadAppliedRoles\(supabase, user\.id\)/.test(searchRoute) && searchRoute.indexOf("throw new HttpError") < searchRoute.indexOf("spendAi(") && /from_profile/.test(searchRoute));
ok("l'écran n'exige plus de poste (ni à l'enregistrement, ni à l'aperçu)", !/Choisis au moins un poste/.test(page) && /if \(crit\) \{/.test(page));
ok("l'écran dit ce qui sera cherché quand le champ est vide, et ce qui l'a été", /id="no-role-hint"/.test(page) && /je cherche d'après \$\{appliedNow\.length \? "ce que tu as postulé et ton profil" : "ton profil"\}/.test(page) && /Aucun poste saisi : j'ai cherché d'après \{fromApplied \? "ce que tu as postulé et ton profil" : "ton profil"\}/.test(page));
ok("l'écran lit tes candidatures pour orienter le champ vide", /loadAppliedRoles\(sb\)/.test(page));
ok("la suite d'un aperçu sans poste reprend les postes réellement cherchés", /setLastCrit\(r\.from_profile && used\.length \? \{ \.\.\.criteria, keywords: used\.join\(", "\) \} : criteria\)/.test(page));
ok("la tâche du matin n'est plus bloquée par des critères sans poste", /!profile\.preferences\?\.criteria\) return \{ skipped/.test(day) && /aucun poste \(ni saisi, ni dans le profil\)/.test(day));

// ---------- candidatures : « regarder aussi les offres où chaque profil postule et s'orienter vers ça » ----------
const app = (title: string, status: string, applied_at: string | null = "2026-12-01T10:00:00Z", extra: Record<string, unknown> = {}) => ({ title, status, applied_at, updated_at: applied_at ?? "2026-12-01T10:00:00Z", ...extra });
ok("les postes postulés viennent des candidatures PARTIES, les plus nombreuses d'abord", appliedRoles([
  app("Data Analyst H/F", "postule"), app("Data Analyst (H/F)", "refuse"), app("Chargé de reporting BI", "postule"), app("Consultant Power BI", "postule"),
]).join("|") === "Data Analyst|Chargé de reporting BI|Consultant Power BI");
ok("un intitulé qui a mené à un échange (entretien, test, relance, offre) passe devant", appliedRoles([
  app("Data Analyst", "postule"), app("Data Analyst", "postule"), app("Analyste BI", "entretien", "2026-11-20T10:00:00Z"),
]).join("|") === "Analyste BI|Data Analyst");
ok("« À postuler », une offre abandonnée ou disparue sans envoi ne sont pas des candidatures", appliedRoles([
  app("Data Analyst", "a_postuler", null), app("Business Analyst", "abandonne", null), app("Data Engineer", "expiree", null),
]).length === 0);
ok("… mais une candidature envoyée puis abandonnée ou disparue compte", appliedRoles([app("Data Analyst", "abandonne", "2026-11-01T10:00:00Z"), app("BI Analyst", "expiree", "2026-11-02T10:00:00Z")]).length === 2);
ok("jamais : senior, stage, alternance, repères de ligne, titres vides ou illisibles", appliedRoles([
  app("Data Analyst Senior", "postule"), app("Stage Data Analyst", "postule"), app("Alternance Business Analyst H/F", "postule"), app("Annonce à analyser", "postule"), app("Poste ?", "postule"),
  app("", "postule"), app("x", "postule"), { title: 42 as never, status: "postule" }, null as never, app("Lead Data Engineer", "postule"),
]).length === 0);
ok("3 postes au plus, rien qui plante sur une liste étrange", appliedRoles(Array.from({ length: 9 }, (_, i) => app(`Poste distinct ${String.fromCharCode(97 + i)}`, "postule"))).length === 3 && appliedRoles(null).length === 0 && appliedRoles("x" as never).length === 0);
ok("le titre est nettoyé comme celui d'un CV (sans H/F, lieu, nom de site)", appliedRoles([app("Emploi - Data Analyst H/F - Acme Recrutement", "postule")]).join() === "Data Analyst");

// profileRoles : candidatures d'abord (3 au plus), puis cibles, sans répéter un même intitulé
const tg = t("Data Analyst", "Business Analyst", "Data Engineer", "Analytics Engineer");
ok("postulés d'abord, puis les cibles du profil", profileRoles({ targets: tg, experiences: [] }, ["Chargé de reporting BI", "Consultant Power BI"]).join("|") === "Chargé de reporting BI|Consultant Power BI|Data Analyst|Business Analyst|Data Engineer");
ok("un intitulé postulé qui est aussi une cible n'est cherché qu'une fois (H/F, casse et accents ne comptent pas)", profileRoles({ targets: tg, experiences: [] }, ["data analyst h/f"]).join("|") === "data analyst h/f|Business Analyst|Data Engineer|Analytics Engineer");
ok("5 postes au plus, dont 3 postulés au plus", profileRoles({ targets: tg, experiences: [] }, ["A1", "B2", "C3", "D4"]).join("|") === "A1|B2|C3|Data Analyst|Business Analyst");
ok("sans cible mais avec des candidatures : les candidatures", profileRoles({ targets: [], experiences: [] }, ["Chargé de reporting BI"]).join() === "Chargé de reporting BI");
ok("sans candidature : exactement le comportement d'avant (cibles seules)", profileRoles({ targets: tg, experiences: [] }, []).join("|") === "Data Analyst|Business Analyst|Data Engineer|Analytics Engineer");

// lecture des candidatures : fausse base, par personne, jamais bloquante
{
  const rows = [
    { id: "1", user_id: "u1", ...app("Chargé de reporting BI", "postule") }, { id: "2", user_id: "u1", ...app("Chargé de reporting BI", "refuse") },
    { id: "3", user_id: "u1", ...app("Data Analyst", "a_postuler", null) }, { id: "4", user_id: "u2", ...app("Juriste", "postule") },
  ];
  const { sb } = fakeSupabase({ applications: rows });
  ok("lues pour la personne demandée seulement", (await loadAppliedRoles(sb as never, "u1")).join() === "Chargé de reporting BI" && (await loadAppliedRoles(sb as never, "u2")).join() === "Juriste");
  const broken = fakeSupabase({}, {}, { missing: ["applications"] });
  ok("table illisible : liste vide, la recherche suit le profil seul", (await loadAppliedRoles(broken.sb as never, "u1")).length === 0);
  ok("l'appel qui plante ne remonte jamais d'erreur", (await loadAppliedRoles({ from: () => { throw new Error("boom"); } } as never, "u1")).length === 0);
}

// de bout en bout : sans poste saisi, les sites reçoivent d'abord ce que la personne a postulé
{
  asked.length = 0;
  const rows = [{ id: "1", user_id: "u1", ...app("Chargé de reporting BI H/F", "entretien") }, { id: "2", user_id: "u1", ...app("Consultant Power BI", "postule") }];
  const { sb } = fakeSupabase({ recommendations: [], applications: rows, profiles: [{ user_id: "u1", data: emptyRoles }] });
  await buildDay(sb as never, user, emptyRoles, {});
  ok("sans poste saisi, les sites reçoivent les postes postulés ET les cibles du profil", asked.some((q) => /reporting bi/i.test(q)) && asked.some((q) => /power bi/i.test(q)) && asked.some((q) => /data analyst/i.test(q)), JSON.stringify(asked));
}
{
  // avec des postes saisis, les candidatures ne sont même pas lues
  asked.length = 0;
  const typed = completeProfile({ ...base, preferences: { criteria: saved(["Chef de projet"]) } });
  const db = fakeSupabase({ recommendations: [], applications: [{ id: "1", user_id: "u1", ...app("Consultant Power BI", "postule") }], profiles: [{ user_id: "u1", data: typed }] });
  await buildDay(db.sb as never, user, typed, {});
  ok("avec des postes saisis : aucune lecture des candidatures, seuls ces postes sont cherchés", !db.log.some((l: string) => /applications/.test(l)) && asked.length > 0 && asked.every((q) => !/power bi/i.test(q)), JSON.stringify([asked, db.log.filter((l: string) => /applications/.test(l))]));
}
ok("l'aperçu et les critères lisent les candidatures seulement quand rien n'est saisi", /loadAppliedRoles\(supabase, user\.id\)/.test(searchRoute) && /crit\.roles\.length \? \[\] : await loadAppliedRoles/.test(criteriaRoute));
done();
