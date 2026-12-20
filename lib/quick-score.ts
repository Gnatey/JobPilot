import type { Profile } from "./types";
import type { Learning } from "./learning";

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Sigles de deux lettres qui disent le métier (« BI », « IA ») : ils comptent comme des mots. */
const SHORT = new Set(["bi", "ia", "ai", "ml", "ux", "ui", "rh", "hr"]);
export const words = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/[^a-z0-9+#]+/).filter((w) => w.length > 2 || SHORT.has(w));

/**
 * Années d'expérience demandées par l'offre (null si non précisé).
 * Trois pièges mesurés le 5 décembre 2026 (une offre écartée à tort n'apparaît nulle part, Recherche la compte seulement « trop exigeante ») :
 * « équipe de 10+ personnes » et « 2+ projets » donnaient 10 et 2 ans (le « + » seul suffisait) ; « rattaché au Directeur des SI », « vous êtes expert(e) SQL »,
 * « accompagné par un lead » donnaient 5 ans (un mot de séniorité n'importe où dans l'annonce) ; « Fort de 25 ans d'expérience, notre cabinet… » donnait 25 ans (l'âge de l'entreprise).
 * Maintenant : un nombre doit être collé à « ans » ou « years » ; « senior », « lead », « expert », « directeur », « head of » ne comptent que dans le TITRE
 * (ou dans « profil senior », « poste expert », « niveau confirmé » du texte) ; un nombre précédé de « fort de », « depuis », « grâce à » ou au-dessus de 15 est l'âge de l'entreprise.
 */
const ABOUT_COMPANY = /(?:fort(?:e|s|es)?\s+d(?:e|['’]une?)|depuis|gr[âa]ce\s+[àa])\s+(?:plus\s+de\s+|pr[èe]s\s+de\s+)?$/;
const MAX_ASKED = 15;
/**
 * Paquet 53 (17 décembre 2026 ; Juliana : « les offres que je récupère depuis Recherche sont la plupart supérieures à 3 ans »). `requiredYears` ne lisait ni « 5 années
 * d'expérience » (seul « ans » existait), ni « Expérience : 5 ans », ni « at least 4 years of experience », ni « 4 yrs » : une offre dont les années n'étaient pas lues passait le
 * filtre (années inconnues = on garde), et Adzuna / Jooble ne donnent qu'un extrait, donc la lecture est la seule barrière. L'unité est maintenant « an(s), année(s), year(s), yr(s) ».
 */
const UNIT = String.raw`(?:ans?|ann[ée]es?|years?|yrs?)`;
const rx = (src: string) => new RegExp(src, "g");
const NUMERIC: RegExp[] = [
  // « entre 3 et 5 ans d'expérience » : la borne basse (comme « 3 à 5 ans »), jamais le « 5 ans d'expérience » qui suit (paquet 66 : Edenred lu 5 ans à tort)
  rx(String.raw`entre\s*(\d{1,2})\s*(?:et|à|-|–)\s*\d{1,2}\s*${UNIT}`),
  rx(String.raw`(\d{1,2})\s*(?:\+\s*(?:${UNIT}|d['’ ]exp)|${UNIT}\s+et\s+plus|${UNIT}\s+(?:minimum|mini|min)\b)`),
  rx(String.raw`minimum\s*(?:de\s*)?(\d{1,2})\s*${UNIT}`),
  rx(String.raw`(\d{1,2})\s*(?:à|-|–)\s*\d{1,2}\s*${UNIT}\s*(?:d['’ ]exp|minimum|en|sur|dans|of)`),
  rx(String.raw`(\d{1,2})\s*${UNIT}\s*(?:d['’ ]exp[ée]rience|d['’ ]exp|(?:of|in)\s+(?:\w+\s+){0,2}?exp(?:erience)?|['’]\s*exp(?:erience)?|exp[ée]rience|exp\b|en\s+tant\s+que|sur\s+un\s+poste)`),
  rx(String.raw`exp[ée]rience\s*(?:de|d['’ ]au moins|minimum)\s*(\d{1,2})\s*${UNIT}`),
  /(\d{1,2})\s*an\(s\)/g,
  // « Expérience : 5 ans », « Expérience souhaitée : 3 à 5 ans », « Expérience requise : minimum 4 ans »
  rx(String.raw`exp[ée]rience(?:\s+(?:requise|souhait[ée]e?|demand[ée]e?|attendue|exig[ée]e|minimum|minimale|professionnelle))?\s*[:：]\s*(?:(?:de|d['’]au\s+moins|au\s+moins|minimum|plus\s+de)\s+)?(\d{1,2})\s*(?:(?:à|-|–)\s*\d{1,2}\s*)?${UNIT}`),
];
/** Un nombre d'années qui n'est pas une exigence : durée d'un contrat ou d'une mission, garantie, ancienneté ou âge de l'entreprise. */
const NOT_YEARS_BEFORE = /(?:dur[ée]e|garantie|p[ée]riode|pendant|engagement|(?:cdd|contrat|mission|alternance|stage)\s+(?:de|d['’]une?))[^.;:,\n]{0,12}$/;
const NOT_YEARS_AFTER = /^\s*(?:d['’]\s*(?:existence|histoire|activit[ée]|expertise|anciennet[ée]|garantie)|sur\s+le\s+march[ée]|de\s+(?:pr[ée]sence|garantie|contrat))/;
/** « Notre expérience de 12 ans », « notre expertise… » : c'est l'entreprise qui parle. */
const OUR_EXPERIENCE = /(?:notre|nos|leur|leurs)\s+(?:exp[ée]rience|expertise|savoir-faire|histoire)[^.;\n]{0,25}$/;
/** Ce qui suit le nombre dit que l'expérience est demandée à la personne : « d'expérience », « en tant que », « dans la data »… */
const EXPERIENCE_CUE = /^\s*(?:d['’]\s*exp|en\s+tant\s+que|sur\s+(?:un|ce)\s+poste|(?:dans|sur)\s+(?:la|le|les|un|une|ce)\s+(?:data|donn|bi\b|d[ée]cisionnel|domaine|m[ée]tier|secteur|analyse|gestion|pilotage|poste|fonction|r[ôo]le)|(?:de|en)\s+(?:data|bi\b|gestion|pilotage|analyse))/;
/** « Avec plus de 10 ans dans la data, nous accompagnons… » : la phrase continue sur l'entreprise. */
const COMPANY_AFTER = /^[^.;\n]{0,40},\s*(?:nous|notre|nos|le\s+groupe|la\s+soci[ée]t[ée])\b/;
/**
 * Formulations plus lâches : un nombre « seul » (« 3-5 ans », « au moins 4 ans dans la data », « une expérience significative de 5 ans »). Une durée de contrat ou
 * l'âge d'une entreprise s'écrit pareil : chacune demande en plus un indice dans la phrase (`ok`).
 */
const WEAK: { re: RegExp; ok: (before: string, after: string) => boolean }[] = [
  { re: rx(String.raw`(\d{1,2})\s*(?:à|-|–)\s*\d{1,2}\s*${UNIT}\b`), ok: (b, a) => !NOT_YEARS_BEFORE.test(b) && !NOT_YEARS_AFTER.test(a) },
  { re: rx(String.raw`(?:au\s+moins|d['’]au\s+moins|plus\s+de|minimum(?:\s+de)?)\s*(\d{1,2})\s*${UNIT}\b`), ok: (b, a) => EXPERIENCE_CUE.test(a) && !NOT_YEARS_AFTER.test(a) && !COMPANY_AFTER.test(a) && !NOT_YEARS_BEFORE.test(b) },
  { re: rx(String.raw`exp[ée]rience(?:\s+[a-zà-ÿ]+){1,3}?\s+(?:de|d['’]au\s+moins|au\s+moins|minimum(?:\s+de)?|plus\s+de)\s+(\d{1,2})\s*${UNIT}\b`), ok: (_b, a) => !NOT_YEARS_AFTER.test(a) },
];
const SENIOR_WORD = /(^|[^a-z])(s[ée]nior|lead|head of|directeur|directrice|expert)(?![a-zà-ÿ])/;
const SENIOR_PHRASE = /(?:profil|poste|niveau)\s+(?:s[ée]nior|expert)(?![a-zà-ÿ])/;
const CONFIRMED_WORD = /(^|[^a-z])confirm[ée]e?s?(?![a-zà-ÿ])/;
const CONFIRMED_PHRASE = /(?:profil|niveau|exp[ée]rience|consultante?|analyste|ing[ée]nieure?)\s+confirm[ée]e?s?(?![a-zà-ÿ])/;

/** `title` : l'intitulé du poste, séparé du texte (les mots de séniorité ne se cherchent que là). */
export function requiredYears(text: string, title = ""): number | null {
  const head = title.toLowerCase();
  const t = `${head} ${text.toLowerCase()}`;
  if (/d[ée]butant(e)?s? accept|jeune dipl[ôo]m|sans exp[ée]rience|(?<!\d)0\s*(?:à|-)\s*2\s*ans/.test(t)) return 0;
  for (const re of NUMERIC) {
    for (const m of t.matchAll(re)) {
      const n = Number(m[1]);
      if (n > MAX_ASKED) continue;
      const at = m.index ?? 0;
      if (ABOUT_COMPANY.test(t.slice(Math.max(0, at - 40), at))) continue;
      if (OUR_EXPERIENCE.test(t.slice(Math.max(0, at - 40), at + m[0].length))) continue;
      return n;
    }
  }
  for (const w of WEAK) {
    for (const m of t.matchAll(w.re)) {
      const n = Number(m[1]);
      if (n > MAX_ASKED) continue;
      const at = m.index ?? 0;
      const end = at + m[0].length;
      if (ABOUT_COMPANY.test(t.slice(Math.max(0, at - 40), at)) || OUR_EXPERIENCE.test(t.slice(Math.max(0, at - 40), end))) continue;
      if (!w.ok(t.slice(Math.max(0, at - 30), at), t.slice(end, end + 60))) continue;
      return n;
    }
  }
  if (SENIOR_WORD.test(head) || SENIOR_PHRASE.test(t)) return 5;
  if (CONFIRMED_WORD.test(head) || CONFIRMED_PHRASE.test(t)) return 3;
  return null;
}

/**
 * Niveau de pré-tri affiché à la place du pourcentage tant que l'offre n'a pas été analysée par l'IA.
 * Un seul pourcentage existe par offre : celui de l'analyse complète. Le pré-tri, lui, ne sert qu'à classer.
 */
export type PreBand = { id: "top" | "maybe" | "far"; label: string; hint: string };
export function preBand(score: number | null | undefined): PreBand {
  const s = score ?? 0;
  if (s >= 70) return { id: "top", label: "Bonne piste", hint: "Beaucoup de points communs avec ton profil" };
  if (s >= 50) return { id: "maybe", label: "À regarder", hint: "Quelques points communs avec ton profil" };
  return { id: "far", label: "Peu probable", hint: "Peu de points communs avec ton profil" };
}
/** Seuils proposés dans les filtres de tri (même vocabulaire que les pastilles). */
export const PRE_FILTERS = [
  { min: 0, label: "Toutes les offres" },
  { min: 50, label: "À regarder et mieux" },
  { min: 70, label: "Bonnes pistes seulement" },
] as const;

export type Quick = { score: number; matched: string[]; senior: boolean; years: number | null; penalties: string[] };

/**
 * Pré-score gratuit (sans IA) :
 * compétences du profil présentes dans le texte + proximité du titre avec les métiers visés,
 * moins les pénalités apprises des offres écartées et de l'expérience demandée.
 */
const compiled = new WeakMap<Profile, { skills: { name: string; re: RegExp }[]; targetWords: Set<string> }>();
/** Les expressions régulières du profil sont construites une seule fois (la page Recommandées score des centaines d'offres). */
function prepare(profile: Profile) {
  let c = compiled.get(profile);
  if (!c) {
    const names = [...new Set(Object.values(profile.skills).flat().map((s) => s.toLowerCase()))].filter((s) => s.length > 1);
    c = {
      skills: names.map((name) => ({ name, re: new RegExp(`(^|[^a-z0-9])${esc(name)}([^a-z0-9]|$)`) })),
      targetWords: new Set(profile.targets.flatMap((t) => words(t.title))),
    };
    compiled.set(profile, c);
  }
  return c;
}

export function quickScore(profile: Profile, title: string, text: string, learning?: Learning | null, company?: string): Quick {
  const blob = `${title} ${text}`.toLowerCase();
  const { skills, targetWords } = prepare(profile);
  const matched = skills.filter((s) => s.re.test(blob)).map((s) => s.name);
  const tw = words(title);
  const titleHit = tw.length ? tw.filter((w) => targetWords.has(w)).length / tw.length : 0;

  const penalties: string[] = [];
  let score = matched.length * 8 + titleHit * 45;

  // Sans limite choisie (« 5 ans et plus », ou questionnaire pas encore rempli), aucune offre n'est jugée trop exigeante
  const maxYears = profile.preferences.max_years;
  const years = requiredYears(text, title);
  const senior = maxYears != null && years != null && years > maxYears;
  if (senior) {
    score -= 25;
    penalties.push(`demande ${years} ans d'expérience`);
  }

  if (learning) {
    if (company && learning.blockedCompanies.includes(company.toLowerCase().trim())) {
      score -= 60;
      penalties.push("entreprise écartée");
    }
    const bad = tw.filter((w) => learning.penaltyWords.includes(w));
    if (bad.length) {
      score -= 12 * bad.length;
      penalties.push(`mots souvent écartés : ${bad.join(", ")}`);
    }
    const good = tw.filter((w) => learning.boostWords.includes(w));
    if (good.length) score += 6 * good.length;
  }

  return { score: Math.max(0, Math.min(100, Math.round(score))), matched: matched.slice(0, 8), senior, years, penalties };
}
