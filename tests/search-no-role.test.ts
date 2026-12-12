// Recherche sans poste saisi (12 décembre 2026, Juliana : « faudrait pouvoir faire des recherches sans forcément remplir cette case… je ne sais pas quoi chercher, j'ai rien en tête »).
// Lecture prise : quand aucun poste n'est saisi, la recherche suit les cibles du profil (à défaut, les intitulés de ses expériences) ; le reste des critères (zone, contrats,
// période, années, mots exclus) est gardé. Sans réseau, sans vraie base : fausse base et fausses sources, de bout en bout.
import { readFileSync } from "node:fs";
import { ok, done } from "./helpers";
import { fakeSupabase } from "./fake-supabase";
import { completeProfile } from "../lib/profile";
import { activeCriteria, buildDay, sanitizeSaved, toSearchCriteria } from "../lib/day";
import { profileRoles } from "../lib/profile-roles";

const env = process.env as Record<string, string | undefined>;
env.ADZUNA_APP_ID = "id-test"; env.ADZUNA_APP_KEY = "key-test"; env.ADZUNA_API_BASE = "http://adz.test";
delete env.JOOBLE_API_KEY;
delete env.AI_DAILY_BUDGET;

const read = (p: string) => readFileSync(p, "utf8"); // les tests tournent depuis la racine du dépôt

// ---------- profileRoles : logique pure ----------
const t = (...titles: string[]) => titles.map((title, i) => ({ id: `t${i}`, title, pitch: "" }));
ok("les cibles du profil, dans l'ordre du profil", profileRoles({ targets: t("Data Analyst", "BI Analyst", "Analytics Engineer"), experiences: [] }).join("|") === "Data Analyst|BI Analyst|Analytics Engineer");
ok("5 postes au plus (comme une recherche saisie), doublons et vides écartés sans tenir compte de la casse",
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
ok("la route des critères n'exige plus de poste (seulement un poste OU un profil qui en a)", !/Choisis au moins un poste/.test(criteriaRoute) && /profileRoles\(profile\)/.test(criteriaRoute));
ok("la recherche enregistrée du matin reçoit les postes du profil, jamais des mots vides", /toSearchCriteria\(fallback\.length \? \{ \.\.\.crit, roles: fallback \} : crit\)/.test(criteriaRoute));
ok("l'aperçu complète les mots par le profil AVANT de compter l'action au quota", /profileRoles\(profile\)/.test(searchRoute) && searchRoute.indexOf("throw new HttpError") < searchRoute.indexOf("spendAi(") && /from_profile/.test(searchRoute));
ok("l'écran n'exige plus de poste (ni à l'enregistrement, ni à l'aperçu)", !/Choisis au moins un poste/.test(page) && /if \(crit\) \{/.test(page));
ok("l'écran dit ce qui sera cherché quand le champ est vide, et ce qui l'a été", /id="no-role-hint"/.test(page) && /je cherche d'après ton profil/.test(page) && /Aucun poste saisi : j'ai cherché d'après ton profil/.test(page));
ok("la suite d'un aperçu sans poste reprend les postes réellement cherchés", /setLastCrit\(r\.from_profile && used\.length \? \{ \.\.\.criteria, keywords: used\.join\(", "\) \} : criteria\)/.test(page));
ok("la tâche du matin n'est plus bloquée par des critères sans poste", /!profile\.preferences\?\.criteria\) return \{ skipped/.test(day) && /aucun poste \(ni saisi, ni dans le profil\)/.test(day));
done();
