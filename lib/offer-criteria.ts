/**
 * Les critères de Juliana, jugés par le CODE sur le texte d'une offre (20 décembre 2026, paquet 66 ; Juliana, devant 12 offres « À postuler » posées par la routine :
 * « anglais pro demandé donc devait pas passer », « Confirmé (5 à 10 ans) », « 4 ans d'exp », « offre indisponible »). Avant, rien dans le code ne contrôlait une offre au moment
 * de la ranger « À postuler » (outil `decider_offre`) : seule la lecture de Claude s'en chargeait, et un texte d'extrait (300 signes) ne dit ni l'anglais ni les années.
 * Logique pure (aucun réseau, aucune IA), testée par tests/offer-criteria.test.ts.
 *
 * Ce qui écarte : anglais EXIGÉ (courant, professionnel, confirmé, bilingue, C1/C2, « fluent ») ; années demandées au-delà de la limite (3 par défaut ; « confirmé » seul = 3, jamais écarté) ;
 * titre de niveau senior, lead, expert ou direction ; stage ou alternance ; phrase refusée de la liste de la personne.
 * Ce qui ne fait que PRÉVENIR : « anglais » cité sans niveau (compétence listée), « anglais un plus », annonce que l'on n'a lue qu'en extrait (rien n'est alors vérifié).
 * Limite : la détection est LEXICALE (une formule inhabituelle passe) ; elle ne remplace pas la lecture de l'annonce, elle rattrape les cas nets.
 */
import { requiredYears } from "./quick-score";
import { fold, refusedHit } from "./refused-phrases";
import { JUDGE_CHARS } from "./text-verdict";

export const DEFAULT_MAX_YEARS = 3;
/** Sous cette longueur, le texte lu n'est qu'un extrait de liste : les années et l'anglais n'y sont pas forcément. */
export const FULL_TEXT_CHARS = 700;

export type Violation = { kind: "anglais" | "annees" | "senior" | "contrat" | "phrase"; detail: string };
export type CriteriaVerdict = {
  /** Aucun critère violé dans ce qui a été lu. */
  ok: boolean;
  violations: Violation[];
  /** Ce qui reste à regarder (anglais sans niveau, annonce non lue en entier…). */
  notes: string[];
  /** Le texte est celui d'une annonce complète (pas un extrait) : les « ok » sont alors fiables. */
  verified: boolean;
};

// ---------- Anglais ----------

const LEVEL = "(?:courant|couramment|professionnel(?:le)?|pro|confirme(?:e)?|bilingue|fluide|operationnel(?:le)?|avance(?:e)?|excellent|parfait|impératif|imperatif|exige|obligatoire|indispensable|requis|c1|c2)";
/** « anglais courant », « anglais professionnel », « anglais pro »… */
const EN_AFTER = new RegExp(`\\b(?:anglais|english)\\s+(?:${LEVEL})\\b`);
/** « niveau d'anglais professionnel », « niveau d anglais confirmé », « niveau d'anglais courant ». */
const EN_NIVEAU = new RegExp(`\\bniveau\\s+(?:d|en)?\\s*(?:anglais|english)\\s+(?:${LEVEL})\\b`);
/** « courant en anglais », « bilingue anglais », « bon niveau d'anglais », « maîtrise de l'anglais », « très bon anglais ». */
const EN_BEFORE = /\b(?:courant|bilingue|fluide|operationnel|excellent|parfait)\s+(?:en\s+|d\s+|de\s+)?(?:l\s+)?(?:anglais|english)\b|\b(?:bon|tres bon|excellent|bonne)\s+(?:niveau\s+)?(?:d\s+|en\s+|de\s+)?(?:l\s+)?anglais\b|\bmaitrise\s+(?:de\s+|d\s+)?(?:l\s+)?anglais\b|\btres bon anglais\b/;
/** « fluent English », « professional English », « English is required »… */
const EN_ENGLISH = /\b(?:fluent|proficient|professional|business|excellent|good command of|strong)\s+(?:in\s+)?english\b|\benglish\s+(?:fluency|proficiency|is required|is mandatory|required|mandatory|speaker)\b|\bbilingual\b/;
const ANY_EN = /\b(?:anglais|english)\b/;

/** Ce qui rend l'anglais facultatif quand il le suit (« anglais courant (souhaité) ») ou le précède (« un plus : anglais courant »). */
const OPTIONAL_AFTER = /^\s*(?:est |serait |sera )?(?:un |une )?(?:plus|atout|apprecie|souhaite|bienvenu|appreciable|facultatif|optionnel)/;
const OPTIONAL_BEFORE = /(?:un plus|atouts?|apprecie\w*|ideal\w*|souhait\w*|notions? (?:d|de))\W{0,4}$/;

/**
 * Une raison d'anglais EXIGÉ lue dans le texte (rendue telle qu'écrite, avec un peu de contexte), ou null.
 * Ne regarde ni « anglais un plus » ni « notions d'anglais » ; « anglais courant (français un plus) » est bien une exigence.
 */
export function englishRequired(raw: string): string | null {
  const text = fold(raw);
  for (const re of [EN_NIVEAU, EN_AFTER, EN_BEFORE, EN_ENGLISH]) {
    const g = new RegExp(re.source, "g");
    for (const m of text.matchAll(g)) {
      const at = m.index ?? 0;
      const end = at + m[0].length;
      const after = text.slice(end, end + 30);
      const before = text.slice(Math.max(0, at - 22), at);
      if (OPTIONAL_AFTER.test(after) || OPTIONAL_BEFORE.test(before)) continue;
      return m[0].replace(/\s+/g, " ").trim();
    }
  }
  return null;
}

/** « anglais » cité sans niveau (compétence listée) : à regarder, jamais un motif d'écarter. Une mention qui se dit facultative (« anglais un plus ») n'en est pas une. */
export function englishMentioned(raw: string): boolean {
  const text = fold(raw);
  for (const m of text.matchAll(new RegExp(ANY_EN.source, "g"))) {
    const at = m.index ?? 0;
    if (OPTIONAL_AFTER.test(text.slice(at + m[0].length, at + m[0].length + 30)) || OPTIONAL_BEFORE.test(text.slice(Math.max(0, at - 22), at))) continue;
    return true;
  }
  return false;
}

// ---------- Contrat ----------

/** « Senior », « Lead », « Expert », « Head of », « Directeur » dans le TITRE ; « confirmé » n'y est PAS (règle de Juliana : « confirmé » = 3 ans, ça n'écarte pas). */
const SENIOR_TITLE = /(?<![\p{L}\d])(?:s[eé]nior|lead|expert|head of|directeur|directrice)(?![\p{L}\d])/iu;
const NOT_A_JOB = /\b(?:stage|stagiaire|alternance|alternant|alternante|apprentissage|apprenti|apprentie|internship|work study)\b/;

// ---------- Verdict ----------

export type CriteriaInput = {
  title: string;
  /** Le texte de l'annonce : celui qui est gardé sur l'offre, ou la page lue. */
  text: string | null | undefined;
  seniority?: string | null;
  contract?: string | null;
  /** Les exigences « Indispensable » de la fiche (une ligne chacune). */
  mustHave?: string[] | null;
  maxYears?: number | null;
  phrases?: unknown;
  /** Le pourcentage vient d'un extrait de liste (`analysis.estimated`). */
  estimated?: boolean | null;
};

export function judgeOffer(i: CriteriaInput): CriteriaVerdict {
  const violations: Violation[] = [];
  const notes: string[] = [];
  const text = (i.text ?? "").slice(0, JUDGE_CHARS);
  const must = (i.mustHave ?? []).filter((m) => typeof m === "string");
  const maxYears = i.maxYears ?? DEFAULT_MAX_YEARS;
  const verified = !i.estimated && text.length >= FULL_TEXT_CHARS;

  // Anglais : le texte de l'annonce ET les exigences « indispensables » de la fiche
  const haystack = [text, ...must].join(" ; ");
  const en = englishRequired(haystack);
  if (en) violations.push({ kind: "anglais", detail: `anglais exigé (« ${en} »)` });
  else if (englishMentioned(haystack)) notes.push("l'annonce cite l'anglais sans en dire le niveau : à regarder avant de postuler");

  // Années : le texte, le niveau demandé de la fiche et chaque exigence ; « confirmé » seul vaut 3 (jamais écarté)
  const sources = [text, i.seniority ?? "", ...must];
  let years: number | null = null;
  for (const s of sources) {
    if (!s) continue;
    const n = requiredYears(s, ""); // le titre senior est jugé à part (violation « senior »), pas comme des années
    if (n != null && (years == null || n > years)) years = n;
  }
  if (years != null && years > maxYears) violations.push({ kind: "annees", detail: `demande ${years} an${years > 1 ? "s" : ""} d'expérience (ta limite : ${maxYears})` });

  // Titre : niveau senior, lead, expert, directeur (« manager » seul n'y est pas : « Project Manager » est un métier de projet, c'est à Claude de juger un poste d'encadrement)
  if (SENIOR_TITLE.test(i.title)) {
    violations.push({ kind: "senior", detail: `le titre est de niveau senior, lead, expert ou direction (« ${i.title} »)` });
  }

  // Stage ou alternance : le titre ou le contrat le dit
  if (NOT_A_JOB.test(fold(`${i.title} ${i.contract ?? ""}`))) violations.push({ kind: "contrat", detail: "stage ou alternance" });

  // Les phrases refusées de la personne
  const hit = refusedHit(`${i.title} ${text} ${must.join(" ")}`, i.phrases);
  if (hit) violations.push({ kind: "phrase", detail: `contient « ${hit} » (ta liste de phrases refusées)` });

  if (!verified) notes.push("annonce lue en extrait seulement : les années, l'anglais et les mots refusés ne sont PAS vérifiés. Cherche le texte entier (site de l'employeur, autre site d'emploi) avant de postuler");
  return { ok: violations.length === 0, violations, notes, verified };
}

/** Une phrase pour la personne qui dit ce qui est violé. */
export const violationsText = (v: CriteriaVerdict): string => v.violations.map((x) => x.detail).join(" ; ");
