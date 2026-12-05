/**
 * Suppression en masse dans Offres & CV (5 décembre 2026 ; Juliana : « ajoute la suppression en masse dans recommandations et dans offres & cv »).
 * Logique pure (tests/bulk-delete.test.ts), lue aussi par l'écran : aucun import venant du serveur.
 *
 * Aucune règle de suppression nouvelle côté serveur : chaque ligne part par les MÊMES routes que la corbeille d'une ligne
 * (DELETE /api/offers/:id pour une offre analysée, DELETE /api/applications/:id pour une ligne « À analyser »), donc avec les mêmes protections :
 * une candidature déjà envoyée n'est jamais supprimée (409, comptée « gardée »), et la raison (facultative) écarte la recommandation d'origine.
 * Les lignes partent une par une (jamais en rafale) : une panne s'arrête proprement et ce qui n'est pas parti reste coché.
 */

export type BulkRow = { key: string; kind: "offer" | "app"; title: string; cv: number };

/** Les lignes cochées qui existent toujours, dans l'ordre de la liste. */
export function pickRows<T extends { key: string }>(ids: Iterable<string>, items: T[]): T[] {
  const want = new Set(ids);
  return items.filter((it) => want.has(it.key));
}

export type DeleteSummary = { apps: number; offers: number; cv: number; offersWithCv: number };

export function deleteSummary(rows: Pick<BulkRow, "kind" | "cv">[]): DeleteSummary {
  let apps = 0, offers = 0, cv = 0, offersWithCv = 0;
  for (const r of rows) {
    if (r.kind === "app") apps++;
    else {
      offers++;
      if (r.cv > 0) { offersWithCv++; cv += r.cv; }
    }
  }
  return { apps, offers, cv, offersWithCv };
}

const s = (n: number) => (n > 1 ? "s" : "");

/** Ce que la fenêtre de confirmation annonce : chaque sorte de ligne, et ce qui disparaît avec une offre analysée (analyse, CV, ligne de Suivi). */
export function deleteBody(rows: Pick<BulkRow, "kind" | "cv">[]): string {
  const d = deleteSummary(rows);
  const parts: string[] = [];
  if (d.apps) parts.push(`${d.apps} ligne${s(d.apps)} « À analyser » (seule la ligne est supprimée)`);
  if (d.offers) {
    parts.push(
      `${d.offers} offre${s(d.offers)} analysée${s(d.offers)} : l'analyse, les documents (CV, lettres) et la ligne « À postuler » de Suivi partent avec ${d.offers > 1 ? "elles" : "elle"}`
      + (d.cv ? `, soit ${d.cv} CV ou lettre${s(d.cv)} générés pour ${d.offersWithCv} offre${s(d.offersWithCv)}` : ""),
    );
  }
  return `${parts.join(" ; ")}. Cette action est définitive. Une candidature déjà envoyée n'est jamais supprimée ici.`;
}

export const deleteUrl = (r: Pick<BulkRow, "kind" | "key">) => (r.kind === "offer" ? `/api/offers/${r.key}` : `/api/applications/${r.key}`);

export type BulkResult = {
  /** Identifiants partis (une ligne déjà absente compte aussi : le but est atteint). */
  deleted: string[];
  /** Refusées parce qu'une candidature est déjà partie (409) : elles se gèrent dans Suivi. */
  kept: number;
  failed: number;
  /** Session expirée : le reste n'a pas été tenté. */
  signedOut: boolean;
};

export type Send = (url: string, body: { reason?: string }) => Promise<{ status: number } | null>;

/**
 * Supprime les lignes une par une. `send` est la requête DELETE (injectée pour les tests) ; `onStep(n)` annonce la n-ième ligne traitée.
 * 401 : on s'arrête (la session a expiré), les lignes restantes sont comptées en échec. Toute autre erreur n'arrête pas les suivantes.
 */
export async function runDeletion(rows: BulkRow[], reason: string | undefined, send: Send, onStep?: (n: number) => void): Promise<BulkResult> {
  const out: BulkResult = { deleted: [], kept: 0, failed: 0, signedOut: false };
  for (let i = 0; i < rows.length; i++) {
    onStep?.(i + 1);
    const res = await send(deleteUrl(rows[i]), reason ? { reason } : {});
    if (res && (res.status >= 200 && res.status < 300 || res.status === 404)) out.deleted.push(rows[i].key);
    else if (res?.status === 409) out.kept++;
    else if (res?.status === 401) { out.signedOut = true; out.failed += rows.length - i; break; }
    else out.failed++;
  }
  return out;
}

/** Le message de fin : ce qui est parti, ce qui est gardé (candidature envoyée), ce qui a échoué. */
export function deletionMessage(r: BulkResult): string {
  const n = r.deleted.length;
  const bits: string[] = [];
  if (n) bits.push(`${n} ligne${s(n)} supprimée${s(n)}`);
  if (r.kept) bits.push(`${r.kept} gardée${s(r.kept)} : candidature déjà envoyée, à gérer dans Suivi`);
  if (r.signedOut) bits.push("session expirée : reconnecte-toi puis recommence, ce qui reste est resté coché");
  else if (r.failed) bits.push(`${r.failed} n'${r.failed > 1 ? "ont" : "a"} pas pu l'être : réessaie dans un moment, ${r.failed > 1 ? "elles restent cochées" : "elle reste cochée"}`);
  if (!bits.length) return "Rien n'a été supprimé.";
  return `${bits.join(" ; ")}.`;
}

/** Découpe une liste en paquets (les requêtes `.in("id", …)` de la base n'aiment pas des centaines d'identifiants d'un coup). */
export function chunk<T>(list: readonly T[], size: number): T[][] {
  const n = Math.max(1, Math.floor(size));
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
}
