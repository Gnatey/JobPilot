/**
 * Le conseil de la semaine se refait tout seul (refonte du 30 novembre 2026 ; Juliana : « Automatique chaque semaine »).
 * Logique pure, testée par tests/weekly-advice.test.ts : DIT QUAND le conseil est dû ; ne lit rien, ne dépense rien.
 *
 * Règle : au plus UNE action d'IA par semaine et par personne, et seulement si quelque chose a changé depuis le dernier conseil.
 * - il faut au moins `MIN_SENT` candidatures envoyées (en dessous, l'IA n'a que du bruit à lire : « un seul retour change tous les pourcentages ») ;
 * - sans conseil encore : il est dû dès que le minimum est atteint ;
 * - avec un conseil : dû après `ADVICE_EVERY_DAYS` jours ET si le nombre de candidatures envoyées a bougé depuis (rien de neuf = rien à relire).
 * Le déclencheur est l'ouverture de Bilan (components/auto-advice.tsx), pas la tâche du matin : celle-ci lit la base avec la clé de service, sans la
 * sécurité par ligne, et `computeStats` n'y est pas filtré par personne (mélanger les comptes serait pire que ne rien faire).
 */
export const ADVICE_EVERY_DAYS = 7;
export const MIN_SENT = 10;

const DAY_MS = 864e5;

export type AdviceState = {
  /** Date du dernier conseil (insights.created_at), ou null s'il n'y en a pas. */
  lastAt: string | null;
  /** Candidatures envoyées au moment de ce conseil (`content.sample`), ou null si inconnu. */
  lastSample: number | null;
  /** Candidatures envoyées aujourd'hui. */
  sent: number;
  now?: Date;
};

export function adviceDue({ lastAt, lastSample, sent, now = new Date() }: AdviceState): boolean {
  if (sent < MIN_SENT) return false;
  if (!lastAt) return true;
  const last = new Date(lastAt).getTime();
  if (!Number.isFinite(last)) return true; // date illisible : mieux vaut refaire le conseil qu'afficher un vieux texte sans date
  if (now.getTime() - last < ADVICE_EVERY_DAYS * DAY_MS) return false;
  return lastSample == null || sent !== lastSample;
}

/** Ce que l'écran dit quand il n'y a pas encore de conseil. */
export function noAdviceText(sent: number): string {
  return sent >= MIN_SENT
    ? "Je prépare ton premier conseil : il se refait ensuite tout seul chaque semaine."
    : `Le conseil de la semaine se prépare tout seul dès ${MIN_SENT} candidatures envoyées (tu en as ${sent}). Avant, un seul retour change tous les pourcentages : il serait trompeur.`;
}
