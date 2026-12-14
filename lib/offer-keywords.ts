/**
 * Les mots-clés d'une offre, nettoyés et classés : seulement ce qui décrit le POSTE (outils, méthodes, savoir-faire, domaine demandé), les plus importants d'abord.
 * Logique pure (aucune IA), testée par tests/offer-keywords.test.ts.
 *
 * Écarte (voir `notASkill`, `isOfferNoise`) : le nom de l'entreprise ou d'une partie de son nom, un lieu ou un campus, une disponibilité (« disponible immédiatement »),
 * un contrat, une durée, un salaire, un diplôme, un avantage. Classe par `importance`. Appelé par `extractOffer` (nouvelles offres), `forPrompt` (CV, lettre, analyse :
 * les anciennes offres en profitent aussi) et la page de l'offre (les anciennes analyses aussi).
 */
import type { OfferExtract } from "./types";
import { notASkill, sameTerm } from "./offer-gaps";
import { rankTerms } from "./offer-importance";

const MAX_TERM = 90;

/** Les mots-clés utiles d'une liste venue d'une IA : doublons, vides et mots qui ne sont pas des compétences retirés, puis du plus important au moins important. */
export function cleanKeywords(list: unknown, x: Partial<OfferExtract> | null | undefined, text?: string | null, max = 25): string[] {
  const kept: string[] = [];
  for (const raw of Array.isArray(list) ? list : []) {
    if (typeof raw !== "string") continue;
    const t = raw.replace(/\s+/g, " ").trim().slice(0, MAX_TERM);
    if (t.length < 2 || notASkill(t, x) || kept.some((k) => sameTerm(k, t))) continue;
    kept.push(t);
  }
  return rankTerms(kept, x, text).slice(0, max);
}

export type KeywordState = { term: string; have: boolean };

/** « Mots-clés de l'offre » : ceux que le profil couvre (`matched`) et ceux qu'il ne couvre pas (`missing`), mêlés et classés par importance, sans les mots qui ne sont pas des compétences. */
export function keywordStatus(matched: unknown, missing: unknown, x: Partial<OfferExtract> | null | undefined, text?: string | null, max = 30): KeywordState[] {
  const state = new Map<string, boolean>();
  const terms: string[] = [];
  const add = (list: unknown, have: boolean) => {
    for (const raw of Array.isArray(list) ? list : []) {
      if (typeof raw !== "string") continue;
      const t = raw.replace(/\s+/g, " ").trim().slice(0, MAX_TERM);
      if (t.length < 2 || notASkill(t, x) || terms.some((k) => sameTerm(k, t))) continue;
      terms.push(t);
      state.set(t, have);
    }
  };
  add(matched, true);
  add(missing, false);
  return rankTerms(terms, x, text).slice(0, max).map((term) => ({ term, have: state.get(term) === true }));
}
