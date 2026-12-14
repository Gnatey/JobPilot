/**
 * Quels mots d'une offre comptent le plus ? Classement des mots-clés par IMPORTANCE, sans IA (logique pure, testée par tests/offer-keywords.test.ts).
 *
 * Retour de Juliana (14 décembre 2026) : « les mots les plus importants d'une offre doivent se retrouver en premier plan ». Avant, les mots-clés restaient dans
 * l'ordre où l'IA les avait écrits, et seuls les 8 premiers écarts étaient proposés : un mot décisif (« IA générative ») pouvait passer derrière des mots de décor.
 *
 * Un mot-clé compte d'autant plus que l'annonce le DIT là où elle décrit le poste :
 * - dans l'intitulé (+40) ;
 * - dans une exigence « Indispensable » (+25 chacune, deux au plus) ;
 * - dans une mission (+14 chacune, trois au plus) ;
 * - dans un « plus » (+6, deux au plus) ;
 * - dans le texte de l'annonce : +3 par phrase qui le contient (cinq au plus), +10 s'il est dit dans les 700 premiers signes (l'annonce y dit d'abord ce qu'elle cherche) ;
 * - un léger avantage à l'ordre de l'IA (4 points au plus) pour départager.
 * Comparaison LEXICALE (mots entiers ramenés à une forme commune) : « tableaux de bord » ne dit pas « dashboards ».
 */
import type { OfferExtract } from "./types";
import { distinctive } from "./offer-noise";

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === "string" && !!s.trim()) : []);

const OPENING = 700;
const TEXT_MAX = 20_000;

export function importance(term: string, x: Partial<OfferExtract> | null | undefined, text: string | null | undefined, index = 0, total = 1): number {
  const t = distinctive(term);
  if (!t.length) return 0;
  const need = t.length >= 3 ? Math.ceil(t.length * 0.67) : t.length;
  const has = (s: string) => {
    const k = new Set(distinctive(s));
    return t.filter((w) => k.has(w)).length >= need;
  };
  const o = x ?? {};
  let score = 0;
  if (typeof o.title === "string" && o.title && has(o.title)) score += 40;
  score += Math.min(2, strings(o.must_have).filter(has).length) * 25;
  score += Math.min(3, strings(o.missions).filter(has).length) * 14;
  score += Math.min(2, strings(o.nice_to_have).filter(has).length) * 6;
  if (typeof text === "string" && text.trim()) {
    const body = text.slice(0, TEXT_MAX);
    score += Math.min(5, body.split(/[\n.;!?]+/).filter((p) => p.trim() && has(p)).length) * 3;
    if (has(body.slice(0, OPENING))) score += 10;
  }
  score += total > 1 ? ((total - index) / total) * 4 : 0;
  return score;
}

/** Les termes du plus important au moins important (à égalité : l'ordre d'origine). */
export function rankTerms(terms: string[], x: Partial<OfferExtract> | null | undefined, text?: string | null): string[] {
  const n = terms.length;
  return terms
    .map((term, i) => ({ term, i, s: importance(term, x, text, i, n) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((r) => r.term);
}
