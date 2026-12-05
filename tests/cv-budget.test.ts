// Budget de page d'un CV généré (lib/cv-budget.ts) : l'estimation de hauteur colle aux mesures du vrai modèle, un CV court n'est pas touché,
// un CV trop long est ramené sous le budget dans le bon ordre, avec une note qui dit ce qui a été laissé de côté. Sans réseau ni IA.
import { readFileSync } from "node:fs";
import { ESTIMATE_MARGIN, FIT_MIN_ZOOM, FIT_SAFE_RATIO, PAGE_BUDGET_MM, TEMPLATE_FACTOR, budgetNote, estimateHeightMm, fitToPage } from "../lib/cv-budget";
import { MIN_EXPERIENCES } from "../lib/cv-facts";
import { PRINT_HEIGHT_MM } from "../lib/print-layout";
import type { CvDoc } from "../lib/types";
import { ok, done } from "./helpers";

const base: CvDoc = (JSON.parse(readFileSync("tests/fixtures/cv-budget-base.json", "utf8")) as { cv: CvDoc }).cv;
const clone = (c: CvDoc): CvDoc => structuredClone(c);
const OFFER = "chef de projet it pilotage sirh power bi reporting agile";

/* ---------- Mêmes constantes que FitPage ---------- */
{
  const fit = readFileSync("components/fit-page.tsx", "utf8");
  ok("les constantes du budget sont celles de FitPage (taille minimale 0,86, hauteur visée 95 %)", new RegExp(`MIN_ZOOM = ${FIT_MIN_ZOOM}\\b`).test(fit) && new RegExp(`SAFE_RATIO = ${FIT_SAFE_RATIO}\\b`).test(fit));
  ok("le budget est sous la hauteur que FitPage accepte à la taille minimale, avec une marge d'erreur", Math.abs(PAGE_BUDGET_MM - PRINT_HEIGHT_MM * FIT_SAFE_RATIO * ESTIMATE_MARGIN) < 1e-9 && PAGE_BUDGET_MM < PRINT_HEIGHT_MM * FIT_SAFE_RATIO);
}

/* ---------- L'estimation colle aux mesures (Chrome, banc Linux, modèle Classique, 5 décembre 2026) ---------- */
{
  // Hauteur réelle à 86 %, en mm, de variantes du même CV : avec photo sauf « nophoto »
  const variant = (name: string): { cv: CvDoc; photo: boolean } => {
    const cv = clone(base);
    if (name.includes("nobpi")) cv.experiences = cv.experiences.filter((e) => e.company !== "Bpifrance");
    if (name.includes("noproj2")) cv.projects = cv.projects.slice(0, 1);
    if (name.includes("b3")) cv.experiences.forEach((e) => { if (e.company !== "Nata Immobilier") e.bullets = e.bullets.slice(0, 3); });
    if (name.includes("few3")) cv.experiences = cv.experiences.filter((e) => ["Nata Immobilier", "SNCF", "ORANO"].includes(e.company));
    if (name.includes("b2")) cv.experiences.forEach((e) => { e.bullets = e.bullets.slice(0, 2); });
    if (name.includes("b1")) cv.experiences.forEach((e) => { e.bullets = e.bullets.slice(0, 1); });
    return { cv, photo: !name.includes("nophoto") };
  };
  const real: Record<string, number> = {
    base: 300.0, nophoto: 288.8, nobpi: 280.1, nobpi_noproj2: 271.2, b3: 281.9, nobpi_noproj2_b3: 253.1,
    few3: 251.3, few3_b2: 219.3, b2: 254.1, b1: 230.9, few3_b1: 205.4, nobpi_b2: 238.8,
  };
  let worst = 0, sq = 0;
  for (const [name, mm] of Object.entries(real)) {
    const v = variant(name);
    const e = estimateHeightMm(v.cv, { template: "classique", photo: v.photo });
    worst = Math.max(worst, Math.abs(e / mm - 1));
    sq += (e / mm - 1) ** 2;
  }
  const rms = Math.sqrt(sq / Object.keys(real).length);
  ok("estimation : chaque variante est à moins de 3 % de la hauteur mesurée", worst < 0.03, `pire écart ${(worst * 100).toFixed(1)} %`);
  ok("estimation : erreur moyenne sous 1,5 %", rms < 0.015, `${(rms * 100).toFixed(2)} %`);

  // Modèles : même CV, hauteurs mesurées à 86 % avec photo
  const byTemplate: Record<string, number> = { classique: 300.0, moderne: 307.3, esn: 355.0, compact: 270.6, timeline: 325.9, elegant: 298.3, bandeau: 308.3, colonnes: 298.4 };
  const worstT = Math.max(...Object.entries(byTemplate).map(([t, mm]) => Math.abs(estimateHeightMm(base, { template: t, photo: true }) / mm - 1)));
  ok("estimation : les 8 modèles sont à moins de 3 % de la hauteur mesurée", worstT < 0.03, `pire écart ${(worstT * 100).toFixed(1)} %`);
  ok("estimation : tous les modèles ont un facteur", Object.keys(TEMPLATE_FACTOR).length === 8 && Object.keys(byTemplate).every((t) => t in TEMPLATE_FACTOR));
  ok("estimation : un modèle inconnu vaut le modèle Classique", estimateHeightMm(base, { template: "inconnu" }) === estimateHeightMm(base, { template: "classique" }));
  ok("estimation : la photo ajoute de la place, plus de texte aussi", estimateHeightMm(base, { photo: true }) > estimateHeightMm(base) && estimateHeightMm(base) > estimateHeightMm(variant("b2").cv));
  const empty = { headline: "", summary: "", experiences: [], education: [], skills: [], projects: [], certifications: [], languages: "", ats_keywords_used: [] } as unknown as CvDoc;
  ok("estimation : un CV vide ne plante pas", Number.isFinite(estimateHeightMm(empty)) && estimateHeightMm(empty) < 60);
}

/* ---------- Un CV qui tient n'est pas touché ---------- */
{
  const short = clone(base);
  short.experiences = short.experiences.filter((e) => ["Nata Immobilier", "SNCF", "ORANO"].includes(e.company)).map((e) => ({ ...e, bullets: e.bullets.slice(0, 2) }));
  short.projects = short.projects.slice(0, 1);
  const r = fitToPage(short, OFFER, { template: "classique", photo: true });
  ok("un CV court est rendu tel quel (même objet)", r.cv === short && !r.report.still && r.report.projects.length === 0 && r.report.bullets.length === 0 && r.report.experiences.length === 0);
  ok("un CV court : aucune note", budgetNote(r.report) === null);
}

/* ---------- Un CV trop long est ramené sous le budget ---------- */
{
  const before = JSON.stringify(base);
  const cases: { template: string; photo: boolean }[] = [];
  for (const template of ["compact", "classique", "moderne", "esn", "timeline", "elegant", "bandeau", "colonnes"]) for (const photo of [true, false]) cases.push({ template, photo });
  let allFit = 0, kept = true, latestKept = true, floorKept = true, expKept = true;
  for (const c of cases) {
    const input = clone(base);
    const r = fitToPage(input, OFFER, { ...c, pinned: [] });
    if (!r.report.still && estimateHeightMm(r.cv, c) <= PAGE_BUDGET_MM) allFit++;
    if (r.report.before > PAGE_BUDGET_MM && estimateHeightMm(r.cv, c) >= r.report.before) kept = false;
    if (!r.cv.experiences.some((e) => e.company === "Nata Immobilier")) latestKept = false;
    if (r.cv.experiences.length < MIN_EXPERIENCES) expKept = false;
    if (r.cv.experiences.some((e) => e.bullets.length < Math.min(2, e.bullets.length))) floorKept = false;
  }
  ok("le CV du banc est ramené sous le budget avec chacun des 8 modèles, avec et sans photo", allFit === cases.length, `${allFit} sur ${cases.length}`);
  ok("chaque retrait fait baisser la hauteur", kept);
  ok("l'expérience la plus récente du profil reste toujours", latestKept);
  ok(`jamais moins de ${MIN_EXPERIENCES} expériences`, expKept);
  ok("jamais moins de 2 puces par expérience", floorKept);
  ok("le CV d'origine n'est jamais modifié sur place", JSON.stringify(base) === before);

  // Ordre : le projet d'abord, puis des puces ; un poste entier seulement quand les puces ne suffisent pas
  const classique = fitToPage(clone(base), OFFER, { template: "classique", photo: true, pinned: [] });
  ok("ordre : le dernier projet part d'abord", classique.report.projects.length === 1 && classique.report.projects[0] === "Cahier de recette JobPilot" && classique.cv.projects.length === 1);
  ok("ordre : des puces en moins plutôt qu'un poste entier quand cela suffit", classique.report.experiences.length === 0 && classique.cv.experiences.length === 5 && classique.report.bullets.length > 0);
  ok("ordre : le rapport compte les puces réellement retirées", classique.report.bullets.reduce((s, b) => s + b.n, 0) === base.experiences.reduce((s, e) => s + e.bullets.length, 0) - classique.cv.experiences.reduce((s, e) => s + e.bullets.length, 0));
  const esn = fitToPage(clone(base), OFFER, { template: "esn", photo: true, pinned: [] });
  ok("ordre : quand les puces ne suffisent pas, les expériences les moins proches de l'offre partent", esn.report.experiences.length > 0 && esn.cv.experiences.length >= MIN_EXPERIENCES && !esn.report.experiences.includes("Nata Immobilier"));
  ok("la note dit les projets, les puces et les expériences laissés de côté, et que tout reste dans le profil", (() => { const n = budgetNote(esn.report) ?? ""; return /projet/.test(n) && /puce/.test(n) && /expérience/.test(n) && /profil/.test(n) && /Autre version/.test(n); })());
}

/* ---------- Un projet « Toujours sur mes CV » n'est jamais retiré ---------- */
{
  const pinnedBoth = fitToPage(clone(base), OFFER, { template: "classique", photo: true, pinned: ["JobPilot"] });
  ok("projet épinglé : les deux projets restent (le nom épinglé est contenu dans les deux), les puces absorbent", pinnedBoth.cv.projects.length === 2 && pinnedBoth.report.projects.length === 0);
  const pinnedSecond = fitToPage(clone(base), OFFER, { template: "classique", photo: true, pinned: ["Cahier de recette"] });
  ok("projet épinglé : c'est le projet non épinglé qui part, même s'il n'est pas le dernier", pinnedSecond.report.projects.length === 1 && pinnedSecond.report.projects[0] === "JobPilot" && pinnedSecond.cv.projects.map((p) => p.name).join() === "Cahier de recette JobPilot");
  const one = clone(base); one.projects = one.projects.slice(0, 1);
  const r = fitToPage(one, OFFER, { template: "esn", photo: true });
  ok("il reste toujours au moins un projet", r.cv.projects.length === 1 && r.report.projects.length === 0);
}

/* ---------- Trop long même après tout : on le dit ---------- */
{
  const huge = clone(base);
  huge.experiences = huge.experiences.map((e) => ({ ...e, bullets: e.bullets.map((b) => `${b} ${b} ${b} ${b}`) }));
  const r = fitToPage(huge, OFFER, { template: "esn", photo: true });
  ok("trop long même après tous les retraits permis : `still` est vrai et la note le dit", r.report.still && /Expériences de ce CV/.test(budgetNote(r.report) ?? ""));
}

/* ---------- Branchement ---------- */
{
  const ai = readFileSync("lib/ai.ts", "utf8");
  ok("generateCv : le budget passe APRÈS les liens et avant le retour, avec les projets épinglés du profil", /const linked = attachLinks\(/.test(ai) && /fitToPage\(linked, offerWords\(offer\)/.test(ai) && /pinned: \(profile\.projects/.test(ai) && /budgetNote\(fitted\.report\)/.test(ai));
  ok("generateCv : la note s'ajoute à notes_for_candidate sans remplacer les autres", /notes_for_candidate: \[\.\.\.\(fitted\.cv\.notes_for_candidate \?\? \[\]\), note\]/.test(ai));
  const route = readFileSync("app/api/offers/[id]/generate/route.ts", "utf8");
  ok("la route passe le modèle choisi et la présence d'une photo (existence seulement)", /generateCv\(profile, extract, offer\.analysis, variant, \{ template, photo: await hasPhoto\(supabase\)/.test(route));
  const sync = readFileSync("lib/sync.ts", "utf8");
  ok("la préparation du matin passe le modèle recommandé", /generateCv\(profile, extracted, analysis, analysis\.recommended_variant, \{ template: analysis\.recommended_template \}\)/.test(sync));
  const pdb = readFileSync("lib/photo-db.ts", "utf8");
  const has = pdb.slice(pdb.indexOf("export async function hasPhoto"), pdb.indexOf("export async function hasPhoto") + 400);
  ok("hasPhoto ne lit que l'existence (jamais l'image) et ne lève jamais", /select\("user_id"\)/.test(has) && !/select\("data"\)/.test(has) && !/throw/.test(has));
  const view = readFileSync("components/document-view.tsx", "utf8");
  ok("Dossier du CV : la liste « Expériences de ce CV » est branchée, ouverte quand le CV est trop long, avec « Annuler »", /<CvExperiences cv=\{content as CvDoc\} open=\{fit\.over\}/.test(view) && /label: "Annuler"/.test(view));
}

done();
