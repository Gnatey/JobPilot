/**
 * L'attente d'une demande faite à Claude, vue de l'écran : même déroulé que l'IA gratuite (un bandeau « en cours », puis la page est à jour toute seule), sans
 * carte « c'est lancé », sans lien de session, sans mention d'e-mail. Logique pure (écran et route), testée par tests/claude-wait.test.ts.
 *
 * Une session de Claude met plusieurs minutes : l'écran interroge la route `GET /api/claude/progress` toutes les quelques secondes et compare avec ce qu'il y avait
 * AVANT le lancement : un document de plus du genre demandé (CV, lettre, message, préparation) ou une analyse dont l'empreinte a changé.
 */
export type DocKind = "cv" | "lettre" | "message" | "prep";
export type WaitKind = DocKind | "analyse";
export type Progress = { docs: Record<DocKind, number>; stamp: string };

/** Pause entre deux regards, et durée au-delà de laquelle on cesse d'attendre (la demande peut avoir échoué : on le dit sans l'affirmer). */
export const WAIT_STEP_MS = 4000;
export const WAIT_MAX_MS = 15 * 60 * 1000;

const DOC_KINDS: DocKind[] = ["cv", "lettre", "message", "prep"];

/** Empreinte courte de l'analyse d'une offre (et de son score) : change dès qu'une analyse refaite est rangée. */
export function analysisStamp(analysis: unknown, score: unknown): string {
  const s = `${JSON.stringify(analysis ?? null)}|${String(score ?? "")}`;
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `${h.toString(36)}:${s.length}`;
}

/** Combien de documents de chaque genre (les autres genres, « relance » par exemple, ne comptent pas). */
export function countDocs(docs: { kind: string }[]): Record<DocKind, number> {
  const out: Record<DocKind, number> = { cv: 0, lettre: 0, message: 0, prep: 0 };
  for (const d of docs) if ((DOC_KINDS as string[]).includes(d.kind)) out[d.kind as DocKind] += 1;
  return out;
}

/** Ce que Claude a rendu depuis le lancement : un document de plus du genre demandé, ou une analyse changée. */
export function isDone(kind: WaitKind, base: Progress, now: Progress): boolean {
  if (kind === "analyse") return now.stamp !== base.stamp;
  return now.docs[kind] > base.docs[kind];
}

export function waitExpired(startedAt: number, now: number): boolean {
  return now - startedAt >= WAIT_MAX_MS;
}

/** Le bandeau pendant l'attente : une ligne, comme celui de l'IA gratuite, sans promesse de durée. */
export const WAIT_TEXT: Record<WaitKind, string> = {
  cv: "Rédaction du CV…",
  lettre: "Rédaction de la LM…",
  message: "Rédaction du message…",
  prep: "Préparation de l'entretien…",
  analyse: "Nouvelle analyse de l'offre…",
};

/** La phrase quand c'est prêt (la page vient d'être rafraîchie). */
export const DONE_TEXT: Record<WaitKind, string> = {
  cv: "Ton CV est prêt.",
  lettre: "Ta LM est prête.",
  message: "Ton message est prêt.",
  prep: "Ta préparation d'entretien est prête.",
  analyse: "Analyse refaite.",
};

/** Ce que l'écran garde dans l'onglet pour reprendre l'attente après un changement de page (une demande en cours n'est pas perdue de vue). */
export type PendingWait = { offerId: string; kind: WaitKind; since: number; base: Progress };

const KINDS: WaitKind[] = ["cv", "lettre", "message", "prep", "analyse"];

/** Relit ce qui a été gardé ; tout ce qui est abîmé, d'une autre offre ou trop ancien est ignoré. */
export function readPending(raw: string | null, offerId: string, now: number): PendingWait | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<PendingWait>;
    if (!v || v.offerId !== offerId || !KINDS.includes(v.kind as WaitKind)) return null;
    if (typeof v.since !== "number" || waitExpired(v.since, now) || v.since > now + 60_000) return null;
    const b = v.base;
    if (!b || typeof b.stamp !== "string" || !b.docs) return null;
    const docs = {} as Record<DocKind, number>;
    for (const k of DOC_KINDS) {
      const n = (b.docs as Record<string, unknown>)[k];
      if (typeof n !== "number" || !Number.isFinite(n) || n < 0) return null;
      docs[k] = n;
    }
    return { offerId, kind: v.kind as WaitKind, since: v.since, base: { docs, stamp: b.stamp } };
  } catch {
    return null;
  }
}
