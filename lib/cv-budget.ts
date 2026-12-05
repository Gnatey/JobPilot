/**
 * Budget de page d'un CV (logique pure, testée par `tests/cv-budget.test.ts`).
 *
 * Pourquoi : `enforceFacts` plafonne à 5 expériences (`MAX_EXPERIENCES`) mais rien ne regardait la PLACE. Un CV de 5 expériences de 4 puces,
 * 2 projets et la photo mesurait 300 mm à la taille minimale (86 %) pour 257 mm disponibles : page 2 avec seulement les langues et
 * certifications (PDF d'Edge de Juliana, 5 décembre 2026 ; mesure du banc Linux et PDF Windows à moins de 1 % : ce n'était pas un défaut de
 * mesure, le CV était trop long). L'avertissement de l'écran (« trop long même à 86 % ») arrivait après coup, à elle de couper.
 *
 * Ici, à la génération, on ESTIME la hauteur (sans navigateur : le serveur n'en a pas) et on retire de quoi tenir, dans l'ordre :
 * (1) le dernier projet non épinglé (un projet « Toujours sur mes CV » reste), (2) les puces les moins proches de l'offre des expériences
 * les moins proches, sans descendre sous 3 puces, (3) si cela ne suffit pas : d'abord des puces de plus (jusqu'à 2 par expérience) quand cela
 * suffit à tenir, sinon l'expérience la moins proche de l'offre (jamais la plus récente, jamais sous `MIN_EXPERIENCES`), (4) encore des puces, jusqu'à 2. Chaque retrait est dit dans `notes_for_candidate` ; tout reste dans le profil.
 *
 * L'estimation est une APPROXIMATION : elle compte les lignes d'après le nombre de signes. Elle a été réglée sur des mesures du vrai modèle
 * (banc Linux, police de même métrique que Georgia) ; le facteur de chaque modèle vient de UN seul CV. L'avertissement « trop long » de
 * `FitPage` reste le contrôle de dernier recours.
 */
import type { CvDoc } from "./types";
import { experiencesRecentFirst, nameKey, tailLines } from "./cv-format";
import { stemsOf } from "./cv-guard";
import { MIN_EXPERIENCES } from "./cv-facts";
import { PRINT_HEIGHT_MM, PRINT_WIDTH_MM } from "./print-layout";

/** Mêmes valeurs que `MIN_ZOOM` et `SAFE_RATIO` de `components/fit-page.tsx` (fichier « use client » : on ne peut pas l'importer ici ; `tests/cv-budget.test.ts` les compare). */
export const FIT_MIN_ZOOM = 0.86;
export const FIT_SAFE_RATIO = 0.95;
/** Marge d'erreur de l'estimation : on vise 3 % sous la hauteur que FitPage accepte à la taille minimale. */
export const ESTIMATE_MARGIN = 0.97;
export const PAGE_BUDGET_MM = PRINT_HEIGHT_MM * FIT_SAFE_RATIO * ESTIMATE_MARGIN;

/** Hauteur d'un modèle par rapport au modèle Classique, pour le MÊME CV (mesure du banc : CV de 5 expériences, 5 décembre 2026 ; ESN remesuré le 6 décembre après le retrait de l'étiquette « Réalisations » : 1,183 avant). Un modèle inconnu vaut 1. */
export const TEMPLATE_FACTOR: Record<string, number> = {
  compact: 0.902, classique: 1, moderne: 1.024, esn: 1.114, timeline: 1.086, elegant: 0.994, bandeau: 1.028, colonnes: 0.995,
};

const Z = FIT_MIN_ZOOM;
/** Le texte est mis en forme sur une feuille plus large quand FitPage le réduit (184 mm / 0,86) : plus de signes par ligne, lignes moins hautes. */
const LAYOUT_W = PRINT_WIDTH_MM / Z;
const LINE = (10 * 1.38 * 25.4) / 72; // 10 pt, interligne 1,38 (modèle Classique), en mm
/** Largeur moyenne d'un signe à 10 pt, en mm, pertes de retour à la ligne comprises (réglé sur le banc). */
const CHAR_MM = 1.62;
const HEADER_MM = 27;
const PHOTO_EXTRA_MM = 13;
const HEADING_MM = 10.6;

const cpl = (indentMm = 0) => Math.max(20, Math.floor((LAYOUT_W - indentMm) / CHAR_MM));
const lines = (signs: number, per: number) => Math.max(1, Math.ceil(signs / per));
const len = (s: string | undefined) => (s ?? "").trim().length;

/** Hauteur estimée du CV tel qu'il s'imprime, en mm, à la taille minimale de FitPage. `photo` : la photo prend la place d'un bloc de 40 mm en tête. */
export function estimateHeightMm(cv: CvDoc, opts: { template?: string; photo?: boolean } = {}): number {
  const full = cpl();
  const bullet = cpl(5.3);
  let mm = HEADER_MM + (opts.photo ? PHOTO_EXTRA_MM : 0);
  if (len(cv.summary)) mm += 3.7 + lines(len(cv.summary), full) * LINE;
  const exps = cv.experiences ?? [];
  if (exps.length) mm += HEADING_MM;
  for (const x of exps) {
    mm += 2.1 + lines(len(x.role) + len(x.company) + (len(x.location) ? len(x.location) + 2 : 0) + len(x.dates) + 5, full) * LINE + 0.5;
    for (const b of x.bullets ?? []) mm += lines(len(b), bullet) * LINE;
  }
  const edu = cv.education ?? [];
  if (edu.length) mm += HEADING_MM;
  for (const e of edu) mm += 1.05 + lines(len(e.degree) + len(e.school) + len(e.dates) + 6, full) * LINE;
  const skills = cv.skills ?? [];
  if (skills.length) mm += HEADING_MM;
  for (const s of skills) mm += 0.5 + lines(len(s.label) + len(s.items) + 3, full) * LINE;
  const projects = cv.projects ?? [];
  if (projects.length) mm += HEADING_MM;
  for (const p of projects) mm += 0.5 + lines(len(p.name) + len(p.description) + (len(p.link) ? 26 : 0) + 3, full) * LINE;
  const tail = tailLines(cv);
  if (tail.length) mm += HEADING_MM;
  for (const t of tail) mm += 0.5 + lines(t.label.length + t.text.length + 3, full) * LINE;
  return mm * Z * (TEMPLATE_FACTOR[opts.template ?? ""] ?? 1);
}

export type BudgetReport = {
  /** Projets retirés (noms). */
  projects: string[];
  /** Puces retirées, par entreprise. */
  bullets: { company: string; n: number }[];
  /** Expériences retirées (entreprises). */
  experiences: string[];
  /** Le CV dépasse encore le budget après tous les retraits permis. */
  still: boolean;
  before: number;
  after: number;
};

/** Un nom de projet du CV et un projet épinglé du profil : même comparaison que `pinProjects` (`lib/cv-edit.ts`). */
const sameName = (a: string, b: string) => {
  const x = nameKey(a), y = nameKey(b);
  return x.length >= 3 && y.length >= 3 && (x === y || x.includes(y) || y.includes(x));
};

export type FitOptions = { template?: string; photo?: boolean; pinned?: string[] };

/**
 * Retire de quoi tenir sur une page, dans l'ordre décrit en tête de fichier. Rend le MÊME objet si le CV tient déjà.
 * `offerHint` : les mots de l'offre (`offerWords`). `pinned` : noms des projets « Toujours sur mes CV », jamais retirés.
 */
export function fitToPage(cv: CvDoc, offerHint: string, opts: FitOptions = {}): { cv: CvDoc; report: BudgetReport } {
  const before = estimateHeightMm(cv, opts);
  const report: BudgetReport = { projects: [], bullets: [], experiences: [], still: false, before, after: before };
  if (before <= PAGE_BUDGET_MM) return { cv, report };

  const work: CvDoc = { ...cv, projects: [...(cv.projects ?? [])], experiences: (cv.experiences ?? []).map((x) => ({ ...x, bullets: [...(x.bullets ?? [])] })) };
  const over = () => estimateHeightMm(work, opts) > PAGE_BUDGET_MM;
  const want = stemsOf(`${offerHint} ${cv.headline ?? ""}`);
  const hits = (text: string) => [...stemsOf(text)].filter((s) => want.has(s)).length;

  // Rang de chaque expérience : proximité avec l'offre (mots repris par le poste et les puces), puis ancienneté (la plus ancienne part la première)
  const order = experiencesRecentFirst(work).map((e) => e.x);
  const latest = order[0];
  const closeness = new Map(work.experiences.map((x) => [x, hits(`${x.role} ${x.bullets.join(" ")}`) + hits(x.role)]));
  const age = (x: CvDoc["experiences"][number]) => order.indexOf(x);
  const weakest = (list: CvDoc["experiences"]) => [...list].sort((a, b) => (closeness.get(a)! - closeness.get(b)!) || (age(b) - age(a)))[0];

  // (1) Le dernier projet non épinglé (il en reste toujours au moins un)
  const pinned = opts.pinned ?? [];
  while (over() && work.projects.length > 1) {
    let k = -1;
    for (let n = work.projects.length - 1; n >= 0; n--) if (!pinned.some((p) => sameName(p, work.projects[n].name))) { k = n; break; }
    if (k < 0) break;
    report.projects.push(work.projects[k].name);
    work.projects.splice(k, 1);
  }

  // (2) et (4) Les puces les moins proches de l'offre, des expériences les moins proches, jusqu'à un plancher
  const trimBullets = (floor: number) => {
    while (over()) {
      const cands = work.experiences.filter((x) => x.bullets.length > floor);
      if (!cands.length) return;
      const x = weakest(cands);
      let k = x.bullets.length - 1;
      for (let n = x.bullets.length - 1; n >= 0; n--) if (hits(x.bullets[n]) < hits(x.bullets[k])) k = n;
      x.bullets.splice(k, 1);
      const row = report.bullets.find((r) => r.company === x.company);
      if (row) row.n += 1; else report.bullets.push({ company: x.company, n: 1 });
    }
  };
  trimBullets(3);

  // (3) L'expérience la moins proche : jamais la plus récente, jamais sous MIN_EXPERIENCES. Avant de perdre un poste entier (Juliana, 10 novembre :
  // « ça enlève une expérience »), on essaie de tenir avec des puces de moins (jusqu'à 2 par expérience) : si cela suffit, c'est ce qui est gardé.
  while (over() && work.experiences.length > MIN_EXPERIENCES) {
    const savedBullets = work.experiences.map((x): [typeof x, string[]] => [x, [...x.bullets]]), savedRows = report.bullets.map((r) => ({ ...r }));
    trimBullets(2);
    if (!over()) break;
    for (const [x, b] of savedBullets) x.bullets = b;
    report.bullets = savedRows;
    const out = weakest(work.experiences.filter((x) => x !== latest));
    if (!out) break;
    report.experiences.push(out.company);
    work.experiences.splice(work.experiences.indexOf(out), 1);
    // ses puces déjà comptées comme retirées n'ont plus lieu d'être dites
    report.bullets = report.bullets.filter((r) => r.company !== out.company);
  }
  trimBullets(2);

  report.after = estimateHeightMm(work, opts);
  report.still = over();
  return { cv: work, report };
}

/** La phrase écrite dans `notes_for_candidate` ; null si rien n'a été retiré. */
export function budgetNote(r: BudgetReport): string | null {
  const parts: string[] = [];
  if (r.projects.length) parts.push(`${r.projects.length > 1 ? "les projets" : "le projet"} ${r.projects.map((p) => `« ${p} »`).join(", ")}`);
  const nb = r.bullets.reduce((s, b) => s + b.n, 0);
  if (nb) parts.push(`${nb} puce${nb > 1 ? "s" : ""} (${r.bullets.map((b) => `${b.company} : ${b.n}`).join(", ")})`);
  if (r.experiences.length) parts.push(`${r.experiences.length > 1 ? "les expériences" : "l'expérience"} ${r.experiences.map((e) => `« ${e} »`).join(", ")}`);
  if (!parts.length && !r.still) return null;
  const left = parts.length ? `Pour que le CV tienne sur une page, j'ai laissé de côté ${parts.join(" ; ")}. Tout reste dans ton profil : « Autre version » le reprend si l'offre le demande.` : "";
  const tail = r.still ? ` Il reste un peu long : si l'avertissement « trop long » s'affiche, retire une puce ou une expérience (section « Expériences de ce CV »).` : "";
  return `${left}${tail}`.trim();
}
