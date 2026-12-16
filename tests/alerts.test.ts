// Refonte de Recherche, Alertes et fin de la limite de 5 postes (16 décembre 2026, Juliana : « enlever la limite de 5 », « je préfère la maquette 1 qu'on mettra dans Recherche »).
// Sans réseau : logique pure (alertes, liens, limite) et lecture du source pour ce qui tient au câblage de l'écran et de la route.
// Limite : l'écran n'a pas été essayé dans un vrai navigateur derrière la connexion, ni les vrais Indeed et LinkedIn (les liens sont des pages de recherche, pas des créations d'alerte).
import { readFileSync } from "node:fs";
import { ok, done } from "./helpers";
import { ALERT_SITES, MAX_ALERTS, alertKey, alertLink, alertSuggestions, isMade, pendingCount, sanitizeMade, toggleMade } from "../lib/alerts";
import { MAX_ROLES, ROLES_PER_RUN, splitRoles } from "../lib/job-families";
import { sanitizeSaved } from "../lib/day";
import { MAX_TARGET_ROLES, normalizeAnswers } from "../lib/onboarding";
import { FALLBACK_ROLES, profileRoles } from "../lib/profile-roles";
import { SITES, searchWhere } from "../lib/job-sites";

const read = (p: string) => readFileSync(p, "utf8");

// ---------- la limite de 5 postes n'existe plus ----------
const seven = "Data Analyst, BI Analyst, Business Analyst, Data Engineer, Analytics Engineer, Chef de projet, Consultant SI";
ok("une recherche garde 7 postes saisis (la limite de 5 est levée)", splitRoles(seven).length === 7, splitRoles(seven).join("|"));
ok("critères enregistrés : 7 postes gardés", sanitizeSaved({ roles: splitRoles(seven) }).roles.length === 7);
ok("questionnaire : 7 postes visés gardés", normalizeAnswers({ target_roles: splitRoles(seven) }).target_roles.length === 7);
ok("il ne reste qu'un garde-fou technique très au-dessus de l'usage (40), identique partout", MAX_ROLES === 40 && MAX_TARGET_ROLES === MAX_ROLES);
ok("le garde-fou coupe bien un envoi absurde de 100 postes", splitRoles(Array.from({ length: 100 }, (_, i) => `Poste ${i}`).join(", ")).length === MAX_ROLES);
ok("sans poste saisi, la recherche suit toujours 5 postes au plus (candidatures puis cibles)", FALLBACK_ROLES === 5 && ROLES_PER_RUN === 5
  && profileRoles({ targets: ["A", "B", "C", "D", "E", "F", "G"].map((t, i) => ({ id: `t${i}`, title: `Poste ${t}`, pitch: "" })), experiences: [] }).length === 5);

{
  const form = read("components/onboarding-form.tsx");
  ok("questionnaire : plus de max={5} ni de message « 5 postes au maximum »", !/max=\{5\}/.test(form) && !form.includes("5 postes au maximum"));
  const page = read("app/recherche/page.tsx");
  ok("Recherche : le champ des postes n'a plus de limite (ni max, ni message)", !page.includes("max={MAX_ROLES}") && !page.includes("postes au maximum par recherche"));
  ok("Recherche : les cibles du profil se cochent sans limite", !/roles\.length >= MAX_ROLES/.test(page));
  ok("Recherche : au-delà de 5 postes, la page dit honnêtement que le budget de requêtes aux sites est limité", page.includes("roles.length > ROLES_PER_RUN") && page.includes("ne peut pas tous les chercher à chaque fois"));
}

// ---------- propositions d'alertes ----------
{
  const s = alertSuggestions({ applied: ["Chargé de reporting BI", "Consultant Power BI"], targets: ["Data Analyst", "consultant power bi h/f", "Business Analyst"], typed: ["Data Analyst", "Data Engineer"] });
  ok("ordre : postulés, cibles, puis postes saisis ; un même poste n'est proposé qu'une fois (H/F et casse ne comptent pas)",
    s.map((x) => x.what).join("|") === "Chargé de reporting BI|Consultant Power BI|Data Analyst|Business Analyst|Data Engineer", s.map((x) => x.what).join("|"));
  ok("chaque alerte dit d'où elle vient", s.map((x) => x.kind).join("|") === "applied|applied|target|target|search", s.map((x) => x.kind).join("|"));
  ok("clés stables, sans accents ni espaces, jamais deux fois la même", s.every((x) => x.key === alertKey(x.what) && /^[a-z0-9-]+$/.test(x.key)) && new Set(s.map((x) => x.key)).size === s.length, s.map((x) => x.key).join("|"));
  ok("la clé d'un poste ne change pas si on l'écrit autrement (accents, majuscules, espaces)", alertKey("  Chargé  de Reporting BI ") === alertKey("charge de reporting bi") && alertKey("Chargé de reporting BI") === "charge-de-reporting-bi");
  ok("vides et valeurs étranges ignorés sans planter", alertSuggestions({ applied: ["", "  ", 5 as never], targets: null as never, typed: undefined }).length === 0 && alertSuggestions({}).length === 0);
  const many = alertSuggestions({ targets: Array.from({ length: 20 }, (_, i) => `Poste numéro ${i}`) });
  ok(`${MAX_ALERTS} alertes proposées au plus`, many.length === MAX_ALERTS);
}

// ---------- « Créée » : lecture sûre, coche, décoche ----------
{
  ok("lecture : sites inconnus, clés vides ou trop longues et valeurs étranges écartés",
    JSON.stringify(sanitizeMade({ "data-analyst": ["Indeed", "Monster", "Indeed"], "": ["Indeed"], ["x".repeat(81)]: ["Indeed"], bi: "Indeed", vide: [] }))
    === JSON.stringify({ "data-analyst": ["Indeed"] }));
  ok("lecture : rien, un tableau ou du texte donnent {}", JSON.stringify(sanitizeMade(null)) === "{}" && JSON.stringify(sanitizeMade([])) === "{}" && JSON.stringify(sanitizeMade("x")) === "{}");
  const a = toggleMade({}, "data-analyst", "Indeed", true);
  const b = toggleMade(a, "data-analyst", "LinkedIn", true);
  ok("cocher « Créée » sur un site, puis sur l'autre", isMade(a, "data-analyst", "Indeed") && !isMade(a, "data-analyst", "LinkedIn") && isMade(b, "data-analyst", "LinkedIn") && b["data-analyst"].join() === "Indeed,LinkedIn");
  ok("cocher deux fois ne double rien, l'objet reçu n'est pas modifié", toggleMade(b, "data-analyst", "Indeed", true)["data-analyst"].length === 2 && a["data-analyst"].join() === "Indeed");
  const c = toggleMade(toggleMade(b, "data-analyst", "Indeed", false), "data-analyst", "LinkedIn", false);
  ok("décocher les deux sites retire l'alerte de la liste", !("data-analyst" in c) && JSON.stringify(c) === "{}");
  const sugg = alertSuggestions({ targets: ["Data Analyst", "BI Analyst", "Business Analyst"] });
  ok("la pastille compte les alertes sans aucun site coché", pendingCount(sugg, {}) === 3 && pendingCount(sugg, b) === 2 && pendingCount(sugg, toggleMade(b, "bi-analyst", "Indeed", true)) === 1);
  const lots = Object.fromEntries(Array.from({ length: 90 }, (_, i) => [`k${i}`, ["Indeed"]]));
  ok("60 alertes retenues au plus", Object.keys(sanitizeMade(lots)).length === 60);
}

// ---------- liens ----------
{
  const indeed = alertLink("Indeed", "Data Analyst", "Paris");
  const linkedin = alertLink("LinkedIn", "Data Analyst", "");
  ok("Indeed : page de recherche préremplie, sans limite de date (une alerte porte sur les offres à venir)", indeed === "https://fr.indeed.com/jobs?q=Data%20Analyst&l=Paris", indeed);
  ok("LinkedIn : page de recherche préremplie, France par défaut, sans limite de date", linkedin === "https://www.linkedin.com/jobs/search/?keywords=Data%20Analyst&location=France", linkedin);
  ok("un poste avec & ou # est encodé, jamais coupé", alertLink("Indeed", "R&D #1", "").includes("q=R%26D%20%231") && !alertLink("Indeed", "R&D #1", "").includes("&D"));
  ok("poste vide : aucun lien", alertLink("Indeed", "   ", "Paris") === "");
  ok("les sites d'alertes sont bien des sites connus de « Chercher ailleurs »", ALERT_SITES.every((n) => SITES.some((x) => x.name === n)));
  ok("le lieu vient de la zone : première ville, sinon premier département, sinon rien",
    searchWhere({ scope: "ville", departments: [], cities: [{ name: "Lyon" }] } as never) === "Lyon"
    && searchWhere({ scope: "departement", departments: [{ code: "93", name: "Seine-Saint-Denis" }], cities: [] }) === "Seine-Saint-Denis"
    && searchWhere({ scope: "france", departments: [], cities: [] }) === "" && searchWhere(null) === "");
}

// ---------- route : « Créée » retenu sur le compte, sans IA ----------
{
  const route = read("app/api/alerts/route.ts");
  ok("route : réservée à la personne connectée, valide l'alerte et le site avant tout", route.includes("requireUser()") && route.includes("throw new HttpError(400") && route.includes("ALERT_SITES.find"));
  ok("route : écrit dans preferences.alerts_made par patchPreferences (qui lève si la base refuse)", route.includes("patchPreferences(supabase, user.id, { alerts_made: made })") && /if \(error\) throw error/.test(read("lib/profile.ts")));
  ok("route : aucun appel d'IA ni de lecture de site", !/from "@\/lib\/(ai|llm|fetch-offer|safe-fetch)"/.test(route));
  ok("route : la clé reçue doit être une clé d'alerte valide (pas de texte libre rangé dans le profil)", route.includes("key !== alertKey(key)"));
}

// ---------- écran : une seule page, deux boutons, rien de doublé ----------
{
  const page = read("app/recherche/page.tsx");
  ok("deux boutons en haut (Chercher / Alertes), la pastille compte les alertes à créer", page.includes('aria-pressed={view === "chercher"}') && page.includes('aria-pressed={view === "alertes"}') && page.includes("pending > 0"));
  ok("« #alertes » ouvre directement les Alertes", page.includes('window.location.hash === "#alertes"'));
  ok("plus de « Valider mes critères », « Recherche enregistrée » ni « Ranger les bonnes pistes »", !page.includes("Valider mes critères") && !page.includes("Recherche enregistrée") && !page.includes("Ranger les bonnes pistes") && !page.includes("storeTop"));
  ok("« Enregistrer sans chercher » remplace le bouton 1, « Préparer ma journée » enregistre quand c'est modifié", page.includes("Enregistrer sans chercher") && page.includes("(dirty || savedSig === null || savedQuota !== quota) && !(await saveCriteria(true))"));
  ok("la liste du jour garde sa redirection vers Recommandées quand il reste des offres", page.includes("if (loop.left > 0) router.push(\"/recommandees\")"));
  ok("réglages repliés avec un résumé d'une ligne, contrat / période / années / liste du jour s'y trouvent", page.includes("Réglages de la recherche") && page.includes("Candidatures par jour") && page.includes("Années d'expérience maximum"));
  ok("un seul endroit pour « Candidatures par jour » et les années : Réglages ne les a plus", !/daily_quota|max_years|dailyQuota|maxYears/.test(read("components/settings-controls.tsx")) && !/dailyQuota|maxYears/.test(read("app/parametres/page.tsx")));
  ok("la liste du jour et les années se règlent dans Recherche : Réglages le dit avec un lien", read("app/parametres/page.tsx").includes('href="/recherche"'));
  const boards = read("components/other-boards.tsx");
  ok("sites d'emploi : plus de choix de sites, tous les boutons sont là", !boards.includes("jp-boards") && !boards.includes("ChipGroup") && boards.includes("SITES.map"));
  const criteria = read("app/api/criteria/route.ts");
  ok("critères : « Adaptées à mon expérience » met aussi à jour preferences.max_years (pré-score et tri le lisent)", criteria.includes("max_years: crit.maxYears"));
  const alerts = read("components/search-alerts.tsx");
  ok("Alertes : « Ouvrir » ouvre un nouvel onglet sans lien sortant dangereux, « Créée » est un bouton à bascule", alerts.includes('target="_blank" rel="noreferrer"') && alerts.includes("aria-pressed={on}"));
  ok("Alertes : aucune promesse de création automatique", !/crée(r)? (automatiquement|pour toi)/i.test(alerts) && alerts.includes("Tu crées l'alerte toi-même"));
}

done();
