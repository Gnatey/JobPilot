/**
 * « Préparer ma journée » : la boucle qui complète la liste jusqu'au nombre demandé (11 décembre 2026, paquet 42 ; règle de Juliana : « si 14 offres demandées et que 11 trouvées,
 * continuer la recherche et prendre les 3 autres sur le net en regardant les mots sélectionnés et ceux qui s'y apparentent »).
 * Un tour : la liste du jour cherche (`callDay`), puis les offres ajoutées passent par la vérification des annonces (`check`) : disparues, au-delà de la limite d'années,
 * phrase refusée → écartées. S'il manque encore des offres, tour suivant : seulement ce qui manque, avec la page suivante des sites.
 * S'arrête quand le nombre est atteint, quand les sites n'ont plus rien, qu'une vérification est interrompue, au bout de `MAX_ROUNDS` tours ou du temps accordé.
 * Logique pure (les appels sont injectés), testée par tests/day-loop.test.ts. L'écran est app/recherche/page.tsx ; le Gmail est lu AVANT, une seule fois (il est fini : ce que les alertes
 * ont rapporté est déjà dans la réserve).
 */
import type { DayResult } from "./day";
import type { CheckResult } from "./offer-check";
import { addResults, emptyTally, type ApplyTally } from "./check-apply";
import { MAX_PAGE } from "./sources/types";

export const MAX_ROUNDS = MAX_PAGE;
/** Temps accordé à l'ensemble des tours : un tour dure jusqu'à une minute, la personne attend devant l'écran. */
export const LOOP_BUDGET_MS = 4 * 60_000;

export type DayReply = DayResult & { error?: string };
export type DayCall = (o: { page: number; refill: boolean; more: boolean; round: number }) => Promise<DayReply>;
export type DayCheck = (ids: string[], round: number) => Promise<{ results: CheckResult[]; stopped: string | null }>;

export type LoopEnd = "full" | "exhausted" | "resumed" | "interrupted" | "rounds" | "time" | "single" | "error";
export type LoopResult = {
  /** La dernière réponse de la liste du jour (null si le premier appel a échoué). */
  last: DayReply | null;
  /** Offres de la liste encore à trancher, après la vérification des annonces. */
  left: number;
  tally: ApplyTally;
  rounds: number;
  end: LoopEnd;
  /** Pourquoi la vérification a été interrompue (session expirée, trop de vérifications…). */
  stopped: string | null;
  error: string | null;
};

export async function prepareLoop(o: {
  quota: number;
  /** « Voir d'autres offres du même type » : un seul tour, sans complément. */
  more: boolean;
  callDay: DayCall;
  check: DayCheck;
  maxRounds?: number;
  budgetMs?: number;
  now?: () => number;
}): Promise<LoopResult> {
  const now = o.now ?? Date.now;
  const started = now();
  const maxRounds = o.maxRounds ?? MAX_ROUNDS;
  let tally = emptyTally();
  let last: DayReply | null = null;
  let left = 0;
  let page = 1;
  let stopped: string | null = null;
  let rounds = 0;
  let end: LoopEnd = "rounds";
  let error: string | null = null;

  for (let round = 1; round <= maxRounds; round++) {
    const r = await o.callDay({ page, refill: round > 1, more: o.more && round === 1, round });
    if (r.error) { error = r.error; end = "error"; break; }
    rounds = round;
    last = r;
    if (r.web?.searched) page++; // la page suivante n'est demandée que si celle-ci a vraiment été cherchée
    if (r.resumed) { left = r.left; end = "resumed"; break; } // liste déjà prête : rien à vérifier ni à compléter
    let hidden = 0;
    if (r.addedIds?.length) {
      const c = await o.check(r.addedIds, round);
      tally = addResults(tally, c.results);
      hidden = c.results.filter((x) => x.hid).length;
      if (c.stopped) stopped = c.stopped;
    }
    left = Math.max(0, r.left - hidden);
    if (o.more) { end = "single"; break; }
    if (left >= o.quota) { end = "full"; break; }
    if (stopped) { end = "interrupted"; break; }
    if (r.exhausted) { end = "exhausted"; break; }
    if (now() - started >= (o.budgetMs ?? LOOP_BUDGET_MS)) { end = "time"; break; }
    end = "rounds";
  }
  return { last, left, tally, rounds, end, stopped, error };
}

/** Pourquoi la liste n'est pas pleine, en une phrase (vide quand elle l'est). */
export function shortfallNote(r: Pick<LoopResult, "end" | "left" | "stopped" | "tally">, quota: number, why?: string | null): string {
  if (r.left >= quota || r.end === "single" || r.end === "resumed" || r.end === "error") return "";
  const n = `${r.left} offre${r.left > 1 ? "s" : ""} sur ${quota}`;
  const have = r.tally.checked ? `Après vérification des annonces, il reste ${n}.` : `Il y a ${n}.`;
  const reasons = why?.trim() ? ` ${why.trim()}` : ""; // ce que les sites ont renvoyé et ce qui a été écarté, dit par la liste du jour
  if (r.end === "exhausted") return `${have} Les sites n'ont plus rien de plus pour ces critères.${reasons}`;
  if (r.end === "interrupted") return `${have} ${r.stopped ?? "La vérification a été interrompue."}`;
  if (r.end === "time") return `${have} J'ai arrêté de chercher au bout de quelques minutes : relance « Préparer ma journée » pour continuer.`;
  return `${have} J'ai lu ${MAX_ROUNDS} pages de chaque site au plus (limite des sources gratuites) : relance plus tard, ou élargis la période, la zone ou les postes.${reasons}`;
}
