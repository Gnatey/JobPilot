/**
 * « Tout synchroniser » pour le propriétaire dont la routine de Claude est branchée : le bouton lance Claude en mode « synchro » (`DEMANDE_SYNCHRO`) :
 * le STOCK seulement (jamais de recherche sur internet), le tri, les pièces et la mise à jour du Suivi. Logique pure, testée par `tests/sync-work.test.ts`.
 *
 * Une session de Claude consomme l'abonnement Claude de la personne : on regarde donc AVANT de la lancer s'il y a quelque chose à faire.
 *  - stock vide ET rien à trier ET aucune ligne « À postuler » : rien à faire pour Claude, la synchro habituelle (Gmail, Suivi) s'exécute et on dit où chercher (Recherche) ;
 *  - stock vide mais des lignes existent : Claude est lancé (vérifier les annonces, rédiger les pièces, mettre le Suivi à jour) ET on dit que le stock est vide.
 */

export type SyncWork = {
  /** Offres analysées, sans décision et sans ligne de Suivi (Offres & CV › « À décider ») : ce que Claude peut proposer sans chercher. */
  stock: number;
  /** Recommandées › À trier : offres reçues, pas encore lues ni triées. */
  toSort: number;
  /** Lignes « À postuler » (à vérifier, à analyser ou à compléter de leurs pièces). */
  lines: number;
};

/** Rien à proposer : ni stock, ni offre à trier dans Recommandées (c'est ce qui dit « va dans Recherche »). */
export function stockIsEmpty(w: SyncWork): boolean {
  return w.stock + w.toSort === 0;
}

/** Rien à faire du tout : pas la peine de lancer une session de Claude. */
export function nothingToDo(w: SyncWork): boolean {
  return stockIsEmpty(w) && w.lines === 0;
}

/** Le stock d'offres, sans les offres qui ont déjà une ligne de Suivi (comme l'outil `lister_offres_en_stock` du connecteur). */
export function countStock(offerIds: string[], linkedOfferIds: Array<string | null | undefined>): number {
  const linked = new Set(linkedOfferIds.filter((x): x is string => typeof x === "string" && x !== ""));
  return offerIds.filter((id) => !linked.has(id)).length;
}

export const EMPTY_STOCK_HINT = "Ton stock d'offres est vide : pour en avoir d'autres, va dans Recherche et clique sur « Préparer ma journée ».";

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** Ce que la personne lit juste après le lancement (Claude travaille plusieurs minutes, le bilan arrive par e-mail). */
export function launchedMessage(w: SyncWork): string {
  const what = stockIsEmpty(w)
    ? "il vérifie tes lignes « À postuler », rédige les pièces qui manquent et met ton Suivi à jour"
    : `il trie ${plural(w.stock + w.toSort, "offre", "offres")} (stock et Recommandées), vérifie les annonces, rédige les pièces et met ton Suivi à jour`;
  return `Claude est lancé : ${what}. Le bilan arrive par e-mail ; les candidatures prêtes sont dans Offres & CV.${stockIsEmpty(w) ? ` ${EMPTY_STOCK_HINT}` : ""}`;
}
