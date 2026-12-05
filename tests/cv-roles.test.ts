// Intitulés de poste à précision variable (30 novembre) : une base fixe, une liste de précisions autorisées, l'IA choisit dans la liste.
// Tout titre hors liste est remis tel que le profil l'écrit ; une expérience sans base garde son intitulé unique (comportement d'avant).
import { readFileSync } from "node:fs";
import { bestRole, groundedRole, hasRoleChoice, matchRole, pickRole, precisionsOf, roleChoices, roleChoicesPrompt } from "../lib/cv-roles";
import { stemsOf } from "../lib/cv-guard";
import { enforceFacts, offerWords } from "../lib/cv-facts";
import { checkCv } from "../lib/cv-check";
import { forAi } from "../lib/ai";
import type { CvDoc, Experience, Profile } from "../lib/types";
import { ok, done } from "./helpers";

const A = (text: string) => ({ text, tags: [] as string[] });

// Les trois cas du CV maître de Juliana (SNCF, ORANO, Bpifrance) + un poste sans précision (Axens)
const sncf: Experience = {
  id: "s", company: "SNCF", role: "Chargée de projet numérique – SIRH", role_base: "Chargée de projet numérique",
  role_precisions: ["Agile Scrum (SIRH)", "AMOA & recette", "Recette UAT & support N3", "SIRH"], role_officiel: "Assistante cheffe de projet numérique",
  location: "Saint-Denis", start: "sept. 2024", end: "sept. 2025", achievements: [A("Piloter des projets SIRH en Agile Scrum"), A("Recette UAT et support de niveau 3")],
};
const orano: Experience = {
  id: "o", company: "ORANO", role: "Chargée de projet digital – Data & Power BI", role_base: "Chargée de projet digital",
  role_precisions: ["Data & Power BI", "Intégration de données & CRM", "CRM Dynamics 365", "Pilotage de projets data"],
  location: "Châtillon", start: "sept. 2022", end: "sept. 2023", achievements: [A("Développer des dashboards Power BI pour le CODIR"), A("Administrer le CRM Microsoft Dynamics 365")],
};
const bpi: Experience = {
  id: "b", company: "Bpifrance", role: "Chargée de pilotage opérationnel – Reporting", role_base: "Chargée de pilotage opérationnel",
  role_precisions: ["Reporting", "Suivi des données", "Tableaux de bord"], location: "Maisons-Alfort", start: "mars 2024", end: "juin 2024", achievements: [A("Mettre à jour des bases de données Excel")],
};
const axens: Experience = { id: "a", company: "Axens", role: "Data Coordinator", location: "Rueil", start: "sept. 2023", end: "déc. 2023", achievements: [A("Saisir des données dans SAP")] };

const profile = {
  identity: { name: "Test", email: "t@exemple.fr", links: [] },
  experiences: [sncf, bpi, axens, orano],
  education: [], projects: [], skills: {}, certifications: [], languages: [], rules: [],
} as unknown as Profile;

const base = (patch: Partial<CvDoc> = {}): CvDoc => ({
  headline: "Chargé de projet", summary: "", experiences: [], education: [], skills: [], projects: [], certifications: [], languages: "", ats_keywords_used: [], notes_for_candidate: [], ...patch,
});
const roleOf = (cv: CvDoc, company: string) => cv.experiences.find((e) => e.company === company)?.role;
const row = (p: Experience, role: string, bullets = ["Analyser des flux"]) => ({ company: p.company, role, location: p.location ?? "", dates: `${p.start} - ${p.end}`, bullets });

// ---------- Les intitulés permis ----------
ok("le défaut vient d'abord, puis « base – précision » pour chaque précision, sans doublon (« SIRH » redonne le défaut)",
  roleChoices(sncf).join(" | ") === "Chargée de projet numérique – SIRH | Chargée de projet numérique – Agile Scrum (SIRH) | Chargée de projet numérique – AMOA & recette | Chargée de projet numérique – Recette UAT & support N3");
ok("une expérience sans base ni précision n'a qu'un intitulé : aucun choix", roleChoices(axens).join() === "Data Coordinator" && !hasRoleChoice(axens));
ok("des précisions sans base sont ignorées (pas de base à fixer)", precisionsOf({ role: "Analyste", role_precisions: ["BI"] }).length === 0);
ok("une base sans précision n'ouvre aucun choix", !hasRoleChoice({ role: "Analyste – BI", role_base: "Analyste" }));
ok("des valeurs étranges dans le JSON (nombre, objet, chaîne seule) ne font pas planter",
  precisionsOf({ role: "x", role_base: "Analyste", role_precisions: "BI" as unknown as string[] }).length === 0
  && precisionsOf({ role: "x", role_base: "Analyste", role_precisions: [3, null, { a: 1 }, "  BI  ", "bi", ""] as unknown as string[] }).join() === "BI"
  && roleChoices({ role: "x", role_base: 5 as unknown as string }).join() === "x");

// ---------- Ce que l'IA a le droit d'écrire ----------
ok("une précision de la liste est reconnue, écrite comme le profil l'écrit", matchRole(sncf, "Chargée de projet numérique – AMOA & recette") === "Chargée de projet numérique – AMOA & recette");
ok("tiret court, tiret long, accents ou casse différents : même intitulé", matchRole(sncf, "chargee de projet numerique - amoa & recette") === "Chargée de projet numérique – AMOA & recette" && matchRole(sncf, "Chargée de projet numérique — AMOA & recette") === "Chargée de projet numérique – AMOA & recette");
ok("une précision hors liste est refusée", matchRole(sncf, "Chargée de projet numérique – Data & IA") === null);
ok("la base remplacée par un autre titre est refusée, même avec une bonne précision", matchRole(sncf, "Cheffe de projet – SIRH") === null && matchRole(sncf, "Product Owner – SIRH") === null && matchRole(sncf, "Data Analyst") === null);
ok("la précision seule, sans la base, est refusée", matchRole(sncf, "AMOA & recette") === null);
ok("l'intitulé officiel (vrai) n'est pas une faute s'il est écrit, mais il n'est jamais proposé", matchRole(sncf, "Assistante cheffe de projet numérique") === "Assistante cheffe de projet numérique" && !roleChoices(sncf).some((c) => c.includes("Assistante")));

// ---------- enforceFacts : la précision de la liste reste, le reste est remis ----------
{
  const r = enforceFacts(base({ experiences: [row(sncf, "Chargée de projet numérique – AMOA & recette")] }), profile);
  ok("précision autorisée : gardée, aucune correction signalée", roleOf(r.cv, "SNCF") === "Chargée de projet numérique – AMOA & recette" && r.report.roles.length === 0 && r.cv.notes_for_candidate.length === 0);
}
{
  const r = enforceFacts(base({ experiences: [row(sncf, "Chargée de projet numérique - AMOA & recette")] }), profile);
  ok("tiret court écrit par l'IA : remis au tiret du profil, sans signalement", roleOf(r.cv, "SNCF") === "Chargée de projet numérique – AMOA & recette" && r.report.roles.length === 0);
}
{
  const r = enforceFacts(base({ experiences: [row(sncf, "Cheffe de projet – SIRH")] }), profile);
  ok("la base remplacée : l'intitulé du profil revient et c'est signalé", roleOf(r.cv, "SNCF") === "Chargée de projet numérique – SIRH" && r.report.roles.length === 1 && r.report.roles[0].from === "Cheffe de projet – SIRH");
}
{
  const r = enforceFacts(base({ experiences: [row(sncf, "Chargée de projet numérique – Data & IA")] }), profile);
  ok("précision inventée : l'intitulé du profil revient", roleOf(r.cv, "SNCF") === "Chargée de projet numérique – SIRH" && r.report.roles.length === 1);
}
{
  const r = enforceFacts(base({ experiences: [row(axens, "Data Analyst senior")] }), profile);
  ok("sans base ni liste, le comportement d'avant est intact : l'intitulé du profil est remis", roleOf(r.cv, "Axens") === "Data Coordinator" && r.report.roles.length === 1);
}
{
  const r = enforceFacts(base({ experiences: [row(sncf, "Chargée de projet numérique – SIRH"), row(orano, "Chargée de projet digital – Pilotage de projets data"), row(bpi, "Chargée de pilotage opérationnel – Tableaux de bord"), row(axens, "Data Coordinator")] }), profile);
  ok("plusieurs postes à précision dans le même CV : chacun garde la sienne", roleOf(r.cv, "SNCF") === "Chargée de projet numérique – SIRH" && roleOf(r.cv, "Bpifrance") === "Chargée de pilotage opérationnel – Tableaux de bord" && roleOf(r.cv, "Axens") === "Data Coordinator" && roleOf(r.cv, "ORANO") === "Chargée de projet digital – Pilotage de projets data" && r.report.roles.length === 0);
}
{
  // Deux postes dans la même entreprise : le rapprochement se fait par la période, puis par l'intitulé (défaut OU précision)
  const stage: Experience = { id: "st", company: "SNCF", role: "Stagiaire data", location: "Paris", start: "juin 2021", end: "août 2021", achievements: [A("Nettoyer des données")] };
  const two = { ...profile, experiences: [sncf, stage] } as unknown as Profile;
  const r = enforceFacts(base({ experiences: [{ ...row(sncf, "Chargée de projet numérique – Recette UAT & support N3"), dates: "Sept 2024 - Sept 2025" }, { ...row(stage, "Stage data"), dates: "Juin 2021 - Août 2021" }] }), two);
  ok("deux postes dans la même entreprise : la précision va au bon poste, l'autre garde le sien", r.cv.experiences.map((e) => e.role).join(" | ") === "Chargée de projet numérique – Recette UAT & support N3 | Stagiaire data");
}
{
  const again = enforceFacts(enforceFacts(base({ experiences: [row(orano, "Chargée de projet digital – CRM Dynamics 365")] }), profile).cv, profile);
  ok("deuxième passage : rien ne change", roleOf(again.cv, "ORANO") === "Chargée de projet digital – CRM Dynamics 365" && again.report.roles.length === 0);
}

// ---------- Une expérience remise (oubliée par l'IA) prend la précision la plus proche de l'offre ----------
{
  const offer = offerWords({ title: "Chargé de projet CRM", domain: "", keywords: ["CRM", "Dynamics 365"], must_have: [], missions: [] } as never);
  const r = enforceFacts(base({ headline: "Chargé de projet CRM", experiences: [row(axens, "Data Coordinator")] }), profile, offer);
  const o = r.cv.experiences.find((e) => e.company === "ORANO");
  ok("ORANO remis pour une offre CRM : « CRM Dynamics 365 » plutôt que le défaut", !!o && o.role === "Chargée de projet digital – CRM Dynamics 365", o?.role);
  const s = r.cv.experiences.find((e) => e.company === "SNCF");
  ok("la plus récente du profil remise : un intitulé permis de sa liste", !!s && roleChoices(sncf).includes(s.role), s?.role);
}
ok("sans mot en commun avec l'offre, l'intitulé du profil", bestRole(orano, stemsOf("comptabilité fournisseurs")) === "Chargée de projet digital – Data & Power BI");

// ---------- « Contrôler mes CV » ----------
{
  const issues = checkCv(base({ headline: "Chargé de projet", experiences: [row(sncf, "Chargée de projet numérique – AMOA & recette"), row(axens, "Data Coordinator")] }), profile);
  ok("le Contrôle ne reproche pas une précision autorisée", issues.every((i) => !i.text.includes("poste écrit")));
  const bad = checkCv(base({ headline: "Chargé de projet", experiences: [row(sncf, "Cheffe de projet – SIRH"), row(axens, "Data Coordinator")] }), profile);
  ok("mais il signale une base remplacée", bad.some((i) => i.text.includes("poste écrit") && i.text.includes("Cheffe de projet – SIRH")));
}

// ---------- La consigne envoyée à l'IA ----------
{
  const p = roleChoicesPrompt(profile);
  ok("la consigne liste, par poste, les intitulés permis et le défaut", p.includes("SNCF") && p.includes("« Chargée de projet numérique – AMOA & recette »") && p.includes("ORANO") && p.includes("Bpifrance") && p.includes("par défaut « Chargée de projet numérique – SIRH »"));
  ok("elle autorise d'adapter l'intitulé, base comprise, à condition de rester fidèle aux missions du poste", p.includes("base comprise") && p.includes("appuyé par les réalisations de CE poste") && p.includes("ne diffère jamais des missions"));
  ok("elle interdit de monter d'un niveau et dit que le reste est remis au profil", p.includes("ne montes jamais d'un niveau") && p.includes("senior") && p.includes("chef") && p.includes("sera remis à celui du profil"));
  ok("elle donne la base de chaque poste", p.includes("base « Chargée de projet numérique »") && p.includes("base « Chargée de pilotage opérationnel »"));
  ok("une base sans précision suffit à ouvrir le bloc (l'intitulé du poste y figure, sans liste)", (() => { const t = roleChoicesPrompt({ experiences: [{ id: "z", company: "Zeta", role: "Analyste – BI", role_base: "Analyste", start: "2020", end: "2021", achievements: [] }] } as unknown as Profile); return t.includes("Zeta") && t.includes("par défaut « Analyste – BI »") && !t.includes("; intitulés listés :"); })());
  ok("l'expérience sans précision n'y figure pas (son intitulé reste mot pour mot)", !p.includes("Axens"));
  ok("l'intitulé officiel n'y figure pas", !p.includes("Assistante cheffe"));
  ok("aucune expérience à précision : aucun bloc ajouté au prompt", roleChoicesPrompt({ experiences: [axens] } as unknown as Profile) === "");
  ok("l'intitulé officiel ne part pas vers l'IA (forAi)", !JSON.stringify(forAi(profile)).includes("Assistante cheffe") && JSON.stringify(forAi(profile)).includes("role_precisions"));
  const src = readFileSync("lib/ai.ts", "utf8");
  ok("generateCv ajoute la consigne au prompt du CV", /const roleBlock = roleChoicesPrompt\(profile\)/.test(src) && /\$\{roleBlock \?/.test(src));
}

// ---------- Intitulé ADAPTÉ à l'offre (5 décembre) : base comprise, mais fidèle aux missions du poste ----------
{
  // Un poste dont les missions disent : recette, AMOA, SIRH, Power BI, Jira, backlog, tableaux de bord
  const nata: Experience = {
    id: "n", company: "Nata Immobilier", sector: "Immobilier", type: "CDI", role: "Chargée de projets digitaux – Business Analysis", role_base: "Chargée de projets digitaux",
    role_precisions: ["Business Analysis", "AMOA & recette"], location: "Abidjan", start: "oct. 2026", end: "aujourd'hui",
    achievements: [{ text: "Rédiger les cahiers des charges et la recette de l'application de suivi des contrats", tags: ["AMOA", "recette"] }, { text: "Suivre le backlog dans Jira et animer les points avec les équipes", tags: ["Jira", "Scrum"] }, { text: "Construire des tableaux de bord Power BI pour la direction", tags: ["Power BI", "BI"] }],
  };
  const adaptable = { ...profile, experiences: [nata, axens, sncf] } as unknown as Profile;

  ok("un intitulé fidèle aux missions est accepté, même hors liste, base changée (« Business Analyst » ne l'est pas : mot absent, voir plus bas)", groundedRole(nata, "Chargée de projets Power BI et recette") === "Chargée de projets Power BI et recette");
  ok("la base peut être reformulée avec des mots du poste : « Chargée de recette et de tableaux de bord »", groundedRole(nata, "Chargée de recette et de tableaux de bord") === "Chargée de recette et de tableaux de bord");
  ok("un tiret court devient le séparateur du profil", groundedRole(nata, "Chargée de projets digitaux - Jira & Scrum") === "Chargée de projets digitaux – Jira & Scrum");
  ok("un intitulé du profil est évidemment accepté aussi", groundedRole(nata, "Chargée de projets digitaux – Business Analysis") !== null);

  // Ce qui ne doit JAMAIS passer
  ok("un mot de niveau absent des intitulés du poste est refusé : « Cheffe de projets digitaux »", groundedRole(nata, "Cheffe de projets digitaux") === null);
  ok("« Responsable », « Senior », « Lead », « Manager », « Directrice », « Expert » refusés", ["Responsable de projets digitaux", "Chargée de projets digitaux senior", "Lead Power BI", "Project Manager", "Directrice des projets digitaux", "Experte Power BI"].every((t) => groundedRole(nata, t) === null));
  ok("l'intitulé OFFICIEL ne donne aucun droit de monter : « Assistante cheffe » au contrat n'autorise pas « Cheffe de projet »", groundedRole(sncf, "Cheffe de projet numérique") === null && matchRole(sncf, "Assistante cheffe de projet numérique") !== null);
  ok("un outil que le poste ne cite pas est refusé (Salesforce, Qlik, SAP)", ["Chargée de projets Salesforce", "Chargée de projets digitaux – Qlik", "Chargée de projets SAP"].every((t) => groundedRole(nata, t) === null));
  ok("limite assumée : la comparaison est lexicale, « Tableau » passe parce que les missions disent « tableaux de bord »", groundedRole(nata, "Chargée de projets Tableau") !== null);
  ok("un métier que les missions ne montrent pas est refusé (Product Owner, Data Engineer, Comptable)", ["Product Owner", "Data Engineer", "Comptable"].every((t) => groundedRole(nata, t) === null));
  ok("un sigle doit être écrit tel quel dans le profil : « BI » oui (étiquette), « ERP », « RH », « SQL » non", groundedRole(nata, "Chargée de projets BI") !== null && ["Chargée de projets ERP", "Chargée de projets RH", "Chargée de projets SQL"].every((t) => groundedRole(nata, t) === null));
  ok("bourrage de mots-clés refusé (plus de 10 mots)", groundedRole(nata, "Chargée de projets digitaux Jira Scrum Power BI recette AMOA backlog contrats") === null);
  ok("plus de 90 signes refusé", groundedRole(nata, "Chargée de projets digitaux " + "recette ".repeat(12)) === null);
  ok("vide, ou fait de petits mots seulement : refusé", groundedRole(nata, "") === null && groundedRole(nata, "de la et") === null);
  ok("sans base (comportement d'avant), jamais d'adaptation : l'intitulé reste mot pour mot", groundedRole(axens, "Data Coordinator SAP") === null && groundedRole(axens, "Data Coordinator") === null);
  ok("des valeurs étranges dans le JSON ne font pas planter", groundedRole({ role: "x", role_base: "Analyste", achievements: [null, { text: 5, tags: "x" }] } as unknown as Experience, "Analyste") === "Analyste");

  // enforceFacts : accepté, gardé, signalé (une note, pas une correction)
  {
    const r = enforceFacts(base({ experiences: [{ ...row(nata, "Chargée de projets Power BI et recette"), dates: "oct. 2026 - aujourd'hui" }] }), adaptable);
    ok("intitulé adapté et fidèle : gardé tel quel, aucune correction signalée", roleOf(r.cv, "Nata Immobilier") === "Chargée de projets Power BI et recette" && r.report.roles.length === 0);
    ok("il est rapporté (à relire) avec l'intitulé du profil", r.report.adaptedRoles.length === 1 && r.report.adaptedRoles[0].role === "Chargée de projets Power BI et recette" && r.report.adaptedRoles[0].profile === "Chargée de projets digitaux – Business Analysis");
    ok("la note dit les deux intitulés et de vérifier", r.cv.notes_for_candidate.some((n) => n.includes("intitulé adapté à l'offre") && n.includes("Chargée de projets Power BI et recette") && n.includes("ton profil dit « Chargée de projets digitaux – Business Analysis »")));
    const again = enforceFacts(r.cv, adaptable);
    ok("deuxième passage : même intitulé, pas de note en double", roleOf(again.cv, "Nata Immobilier") === "Chargée de projets Power BI et recette" && again.cv.notes_for_candidate.filter((n) => n.includes("intitulé adapté")).length === 1);
  }
  {
    const r = enforceFacts(base({ experiences: [{ ...row(nata, "Cheffe de projets digitaux"), dates: "oct. 2026 - aujourd'hui" }] }), adaptable);
    ok("intitulé qui monte d'un niveau : l'intitulé du profil revient et c'est signalé comme avant", roleOf(r.cv, "Nata Immobilier") === "Chargée de projets digitaux – Business Analysis" && r.report.roles.length === 1 && r.report.adaptedRoles.length === 0);
  }
  {
    const r = enforceFacts(base({ experiences: [{ ...row(nata, "Chargée de projets digitaux – AMOA & recette"), dates: "oct. 2026 - aujourd'hui" }] }), adaptable);
    ok("un intitulé de la liste n'est jamais présenté comme « adapté » : pas de note", r.report.adaptedRoles.length === 0 && r.cv.notes_for_candidate.length === 0);
  }
  {
    const r = enforceFacts(base({ experiences: [row(axens, "Data Coordinator SAP")] }), adaptable);
    ok("sans base, l'intitulé est remis comme avant", roleOf(r.cv, "Axens") === "Data Coordinator" && r.report.roles.length === 1);
  }

  // « Contrôler mes CV » : un intitulé adapté et fidèle va dans « À relire », jamais dans « À corriger »
  {
    const issues = checkCv(base({ headline: "Chargé de projet", experiences: [{ ...row(nata, "Chargée de projets Power BI et recette"), dates: "oct. 2026 - aujourd'hui" }] }), adaptable);
    ok("le Contrôle range l'intitulé adapté dans « À relire » avec celui du profil", issues.some((i) => i.level === "read" && i.text.includes("intitulé adapté") && i.text.includes("Chargée de projets Power BI et recette")) && issues.every((i) => !i.text.includes("poste écrit")));
    const bad = checkCv(base({ headline: "Chargé de projet", experiences: [{ ...row(nata, "Directrice des projets digitaux"), dates: "oct. 2026 - aujourd'hui" }] }), adaptable);
    ok("et signale « À corriger » un intitulé qui monte d'un niveau", bad.some((i) => i.level === "fix" && i.text.includes("poste écrit") && i.text.includes("Directrice des projets digitaux")));
  }

  // Choix automatique de l'intitulé dans la liste de la personne (5 décembre) : l'IA laisse l'intitulé par défaut, le code prend la précision qui reprend les mots de l'offre
  {
    const cvDefault = base({ headline: "Chargé de projet recette", experiences: [{ ...row(nata, "Chargée de projets digitaux – Business Analysis"), dates: "oct. 2026 - aujourd'hui" }] });
    const r = enforceFacts(cvDefault, adaptable, "Chargé de projet recette cahier de recette tests fonctionnels AMOA");
    ok("intitulé par défaut + offre qui parle de recette : la précision « AMOA & recette » est choisie dans la liste", roleOf(r.cv, "Nata Immobilier") === "Chargée de projets digitaux – AMOA & recette");
    ok("ce choix n'est ni une correction ni un intitulé « adapté » : aucun rapport, aucune note", r.report.roles.length === 0 && r.report.adaptedRoles.length === 0 && r.cv.notes_for_candidate.length === 0);
    const none = enforceFacts({ ...cvDefault, headline: "Comptable fournisseurs" }, adaptable, "Comptable fournisseurs rapprochement bancaire");
    ok("offre sans mot en commun avec les précisions : l'intitulé du profil reste", roleOf(none.cv, "Nata Immobilier") === "Chargée de projets digitaux – Business Analysis");
    const blind = enforceFacts(cvDefault, adaptable);
    ok("sans offre (Contrôle d'un CV enregistré) : rien ne change", roleOf(blind.cv, "Nata Immobilier") === "Chargée de projets digitaux – Business Analysis");
    const chosen = enforceFacts(base({ headline: "Chargé de projet recette", experiences: [{ ...row(nata, "Chargée de projets digitaux – AMOA & recette"), dates: "oct. 2026 - aujourd'hui" }] }), adaptable, "Chargé de projet Business Analysis spécifications");
    ok("un intitulé déjà choisi par l'IA dans la liste n'est jamais remplacé", roleOf(chosen.cv, "Nata Immobilier") === "Chargée de projets digitaux – AMOA & recette");
    const sipim: Experience = { id: "p", company: "SIPIM", role: "Chargée de Data Management – Reporting", role_base: "Chargée de Data Management", role_precisions: ["Reporting", "Gestion de projet", "Qualité des données"], start: "janv. 2026", end: "sept. 2026", achievements: [{ text: "Contrôler la qualité des données et suivre les anomalies", tags: ["Qualité des données"] }, { text: "Piloter le reporting", tags: ["Reporting"] }] };
    ok("un seul mot en commun ne suffit pas : « règles de gestion » ne donne pas « Gestion de projet »", pickRole(sipim, stemsOf("Data quality règles de gestion gouvernance")) === null);
    ok("deux mots en commun suffisent : « qualité des données » donne « Qualité des données »", pickRole(sipim, stemsOf("Data quality qualité des données")) === "Chargée de Data Management – Qualité des données");
    ok("une précision d'un seul mot est choisie quand l'offre la reprend entièrement", pickRole({ ...sipim, role: "Chargée de Data Management – Qualité des données" }, stemsOf("Reporting mensuel")) === "Chargée de Data Management – Reporting");
    ok("sans mot en commun, ou sans choix possible : null", pickRole(sipim, stemsOf("Comptable fournisseurs")) === null && pickRole(axens, stemsOf("Data Coordinator SAP")) === null);
    ok("même sous une base qui dit « projets », « Gestion de projet » exige deux mots de l'offre (« règles de gestion » seul ne suffit pas)", pickRole(nata, stemsOf("Data quality règles de gestion")) === null && pickRole({ ...nata, role: "Chargée de projets digitaux – Business Analysis", role_precisions: ["Business Analysis", "Gestion de projet"] }, stemsOf("Chef de projet gestion de projet agile")) === "Chargée de projets digitaux – Gestion de projet");
    const noBase = enforceFacts(base({ headline: "Data Coordinator SAP", experiences: [row(axens, "Data Coordinator")] }), adaptable, "Data Coordinator SAP qualité des données");
    ok("une expérience sans base ne change jamais d'intitulé", roleOf(noBase.cv, "Axens") === "Data Coordinator");
    const level = enforceFacts(cvDefault, { ...adaptable, experiences: [{ ...nata, role_precisions: ["Business Analysis", "AMOA & recette", "Cheffe"] }, axens, sncf] } as unknown as Profile, "Cheffe de projet cheffe pilotage");
    ok("le choix reste dans la liste de la personne : la base ne bouge jamais", (roleOf(level.cv, "Nata Immobilier") ?? "").startsWith("Chargée de projets digitaux"));
  }
}

done();
