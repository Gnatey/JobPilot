/**
 * Ce que la préparation de la journée fait de la vérification des annonces (11 décembre 2026, paquet 42) : les offres reçues passent par « Vérifier les annonces »
 * AVANT d'arriver dans Recommandées (règle de Juliana : écarter celles qui ne sont plus disponibles, lire le contenu quand c'est possible).
 * Le bouton manuel de Recommandées, lui, n'écarte rien tout seul : cette logique ne s'applique que si l'écran le demande (`apply: true`).
 * Logique pure (lue aussi par l'écran), testée par tests/check-apply.test.ts.
 */
import type { CheckResult, Verdict } from "./offer-check";
import type { TextVerdict } from "./text-verdict";
import { GONE_REASON } from "./analyze-skips";

export type Hid = "gone" | "years" | "phrase";
export type ApplyEffect = { status: "rejected" | "filtered"; reject_reason: string; hid: Hid; why: string };

/**
 * L'effet sur une offre vérifiée, ou null (rien n'est changé).
 * - Annonce disparue (preuve) : Écartées, raison « Offre plus disponible » (neutre : aucun goût appris), comme « Écarter les N cochées » du bouton manuel.
 * - Annonce lue qui demande plus d'années que la limite, ou qui contient une phrase refusée : Masquées, raison « fit_texte:… » avec le pourquoi affiché.
 * - Une offre déjà analysée n'est JAMAIS écartée toute seule : elle a coûté de l'IA et la personne la tranche. Une annonce illisible reste telle quelle (on ne juge pas sans preuve).
 */
export function applyEffect(i: { status: string; verdict: Verdict; judged: TextVerdict | null }): ApplyEffect | null {
  if (i.status !== "new") return null;
  if (i.verdict === "gone") return { status: "rejected", reject_reason: GONE_REASON, hid: "gone", why: "annonce plus disponible" };
  if (i.verdict === "online" && i.judged) return { status: "filtered", reject_reason: i.judged.stored, hid: i.judged.kind === "years" ? "years" : "phrase", why: i.judged.detail };
  return null;
}

export type ApplyTally = { checked: number; gone: number; years: number; phrase: number; online: number; unclear: number };
export const emptyTally = (): ApplyTally => ({ checked: 0, gone: 0, years: 0, phrase: 0, online: 0, unclear: 0 });

/** Compte les résultats d'une vérification avec effet (les écartées, les encore en ligne, celles qu'on n'a pas pu lire). */
export function addResults(t: ApplyTally, results: Pick<CheckResult, "verdict" | "hid">[]): ApplyTally {
  const n = { ...t };
  for (const r of results) {
    n.checked++;
    if (r.hid === "gone") n.gone++;
    else if (r.hid === "years") n.years++;
    else if (r.hid === "phrase") n.phrase++;
    else if (r.verdict === "online") n.online++;
    else n.unclear++;
  }
  return n;
}

export const hiddenCount = (t: ApplyTally): number => t.gone + t.years + t.phrase;

/** La phrase de bilan affichée après la préparation (vide quand rien n'a été vérifié). */
export function applyNote(t: ApplyTally, maxYears: number | null): string {
  if (!t.checked) return "";
  const s = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
  const cut: string[] = [];
  if (t.gone) cut.push(s(t.gone, "annonce plus disponible", "annonces plus disponibles"));
  if (t.years) cut.push(`${s(t.years, "offre", "offres")} au-delà de ${maxYears ?? "ta limite de"} ans d'expérience`);
  if (t.phrase) cut.push(`${s(t.phrase, "offre", "offres")} avec une phrase que tu refuses`);
  const out = [`Annonces vérifiées : ${t.checked}.`];
  if (cut.length) out.push(`Écartées : ${cut.join(", ")} (visibles dans Écartées et Masquées).`);
  if (t.unclear) out.push(`${s(t.unclear, "annonce impossible", "annonces impossibles")} à vérifier (site qui refuse la lecture automatique) : gardée${t.unclear > 1 ? "s" : ""} telle${t.unclear > 1 ? "s" : ""} quelle${t.unclear > 1 ? "s" : ""}.`);
  return out.join(" ");
}
