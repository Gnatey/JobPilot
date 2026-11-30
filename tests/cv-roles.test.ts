// Intitulés de poste à précision variable (30 novembre) : une base fixe, une liste de précisions autorisées, l'IA choisit dans la liste.
// Tout titre hors liste est remis tel que le profil l'écrit ; une expérience sans base garde son intitulé unique (comportement d'avant).
import { readFileSync } from "node:fs";
import { bestRole, hasRoleChoice, matchRole, precisionsOf, roleChoices, roleChoicesPrompt } from "../lib/cv-roles";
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
  ok("elle dit que la base ne change jamais et cite les titres interdits", p.includes("JAMAIS") && p.includes("Product Owner") && p.includes("Data Analyst"));
  ok("l'expérience sans précision n'y figure pas (son intitulé reste mot pour mot)", !p.includes("Axens"));
  ok("l'intitulé officiel n'y figure pas", !p.includes("Assistante cheffe"));
  ok("aucune expérience à précision : aucun bloc ajouté au prompt", roleChoicesPrompt({ experiences: [axens] } as unknown as Profile) === "");
  ok("l'intitulé officiel ne part pas vers l'IA (forAi)", !JSON.stringify(forAi(profile)).includes("Assistante cheffe") && JSON.stringify(forAi(profile)).includes("role_precisions"));
  const src = readFileSync("lib/ai.ts", "utf8");
  ok("generateCv ajoute la consigne au prompt du CV", /const roleBlock = roleChoicesPrompt\(profile\)/.test(src) && /\$\{roleBlock \?/.test(src));
}

done();
