/**
 * Juger une annonce LUE EN ENTIER (11 décembre 2026, paquet 42 ; règle de Juliana : « 3 ans maximum donc 4+ à écarter », « vérification du contenu des offres »).
 * Les extraits de Jooble et d'Adzuna sont courts : « 5 ans d'expérience » ou « anglais courant » n'y sont souvent pas. Une fois la page lue (pendant la vérification des annonces),
 * on regarde le texte entier : années demandées au-delà de la limite de la personne, phrases de sa liste de phrases refusées.
 * Logique pure (aucune lecture réseau, aucune IA), testée par tests/text-verdict.test.ts. La route est app/api/recommendations/check.
 */
import { requiredYears } from "./quick-score";
import { refusedHit } from "./refused-phrases";

/**
 * Seul le début de la page est jugé : sans données structurées, le texte lu est celui de toute la page, et sa fin porte souvent des « offres similaires »
 * avec leurs propres années et leurs propres exigences, qui ne sont pas celles de CETTE annonce.
 */
export const JUDGE_CHARS = 6000;

export type TextVerdict = {
  kind: "years" | "phrase";
  /** Ce qui est rangé dans `reject_reason` : « fit_texte:… » (le filtre sur extrait ne le remet jamais à trier : voir `staysAsIs`). */
  stored: string;
  /** Une phrase pour la personne. */
  detail: string;
};

export function judgeText(i: { title: string; text: string | null | undefined; maxYears: number | null | undefined; phrases: unknown }): TextVerdict | null {
  if (!i.text) return null;
  const text = i.text.slice(0, JUDGE_CHARS);
  if (i.maxYears != null) {
    const years = requiredYears(text, i.title);
    if (years != null && years > i.maxYears) {
      const detail = `demande ${years} an${years > 1 ? "s" : ""} d'expérience (ta limite : ${i.maxYears})`;
      return { kind: "years", stored: `fit_texte:${detail}`, detail };
    }
  }
  const hit = refusedHit(`${i.title} ${text}`, i.phrases);
  if (hit) {
    const detail = `contient « ${hit} »`;
    return { kind: "phrase", stored: `fit_texte:${detail}`, detail };
  }
  return null;
}
