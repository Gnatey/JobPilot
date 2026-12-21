/**
 * Le VIVIER : Recommandées › À trier tenue autour de 100 offres « au chaud », SANS analyse ni score (21 décembre 2026, paquet 72 ; Juliana : « il ne doit pas faire le score direct… c'est
 * lorsque je demande mes 10 offres qu'il me propose les plus pertinentes ; JobPilot le faisait déjà : récupérer les offres, les mettre dans Recommandées, puis l'analyse arrivait après »,
 * et « si le stock tombe à 50, il part en chercher d'autres »).
 * Logique pure (aucun réseau, aucune base, aucune IA), testée par tests/pool.test.ts ; la partie qui lit et écrit est lib/pool-db.ts.
 *
 * Trois règles, toutes voulues par elle :
 *  1. le vivier se remplit par le CODE de l'appli (sources Adzuna / Jooble, alertes e-mail), jamais par des jetons de Claude ;
 *  2. une offre n'en sort d'office que sur une PREUVE ÉCRITE (annonce retirée, années au-delà de la limite, anglais exigé, stage, niveau senior, phrase refusée) : une annonce
 *     illisible ou lue en extrait reste « au chaud » (RÈGLE N° 2 du 20 décembre) ;
 *  3. rien n'est analysé ici : l'analyse (score, pièces) n'a lieu qu'au clic sur « Préparer ma journée », pour les N offres retenues.
 */
import type { Verdict } from "./offer-check";
import type { ApplyEffect } from "./check-apply";
import { applyEffect } from "./check-apply";
import { judgeOffer, violationsText } from "./offer-criteria";

/** Sous ce nombre d'offres au chaud, on va en chercher d'autres. */
export const POOL_MIN = 50;
/** Le vivier est rempli jusqu'à ce nombre. */
export const POOL_TARGET = 100;
/** Offres dont la page est lue par passage (une requête chacune, six à la fois) : le reste attend l'analyse, qui relit de toute façon la page. */
export const POOL_VERIFY_MAX = 60;
/** Pages de résultats lues par les sources, au plus, pendant la tâche de nuit (quota gratuit d'Adzuna et de Jooble) et au lancement de Claude. */
export const POOL_PAGES_NIGHT = 3;
export const POOL_PAGES_LAUNCH = 1;

/** Combien d'offres manquent : 0 tant que le vivier a au moins `POOL_MIN` offres, sinon ce qu'il faut pour atteindre `POOL_TARGET`. */
export function poolNeed(count: number): number {
  const n = Number.isFinite(count) ? Math.max(0, Math.round(count)) : 0;
  return n >= POOL_MIN ? 0 : POOL_TARGET - n;
}

export type PoolRead = {
  /** Annonce lue (verdict de `verdictOf`) et son texte. */
  verdict: Verdict;
  status: string;
  title: string;
  text: string | null | undefined;
  contract?: string | null;
  maxYears: number | null | undefined;
  phrases: unknown;
};

/**
 * Ce que devient une offre du vivier dont on vient de lire la page, ou null (elle reste au chaud).
 *  - annonce retirée (preuve 404 / 410 / phrase de retrait) : Écartées, « Offre plus disponible » ;
 *  - annonce lue qui viole un critère (années, anglais exigé, titre senior / lead / expert, stage, alternance, phrase refusée) : Masquées, avec le pourquoi affiché ;
 *  - annonce illisible (site qui bloque, page vide) : JAMAIS touchée.
 * Seules les offres « À trier » (`new`) bougent : une offre déjà analysée ou tranchée n'est pas écartée toute seule.
 */
export function poolEffect(i: PoolRead): ApplyEffect | null {
  if (i.status !== "new") return null;
  if (i.verdict === "gone") return applyEffect({ status: i.status, verdict: "gone", judged: null });
  if (i.verdict !== "online" || !i.text) return null;
  const v = judgeOffer({ title: i.title, text: i.text, contract: i.contract, maxYears: i.maxYears, phrases: i.phrases });
  if (v.ok) return null;
  const why = violationsText(v);
  return { status: "filtered", reject_reason: `fit_texte:${why}`, hid: v.violations.some((x) => x.kind === "annees") ? "years" : "phrase", why };
}

export type PoolReport = {
  /** Offres au chaud avant et après ce passage. */
  before: number;
  after: number;
  /** Nouvelles offres rangées (alertes e-mail et sites). */
  added: number;
  /** Venant des alertes e-mail / des sites. */
  fromAlerts: number;
  fromSites: number;
  /** Pages lues pour vérifier les annonces, et ce qui en est sorti. */
  verified: number;
  gone: number;
  broke: number;
  /** Rien n'a été fait, et pourquoi (assez d'offres, aucune source, aucun poste…). */
  skipped?: string;
  /** Ce qui a empêché d'aller plus loin (IA saturée, quota d'une source, temps), en une phrase. */
  note?: string;
};

export const emptyReport = (): PoolReport => ({ before: 0, after: 0, added: 0, fromAlerts: 0, fromSites: 0, verified: 0, gone: 0, broke: 0 });

/** Attend la fin de `task` ou `ms` millisecondes, le premier des deux, sans jamais échouer ni retenir la minuterie. `task` continue ensuite de son côté. */
export function waitAtMost(task: Promise<unknown>, ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    task.then(() => undefined, () => undefined).then(() => { clearTimeout(timer); resolve(); });
  });
}
