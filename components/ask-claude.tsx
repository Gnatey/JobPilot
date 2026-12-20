"use client";
import { createContext, useContext } from "react";

const Ctx = createContext(false);

/** Posé par le gabarit serveur de Recherche, l'accueil et la page d'une offre : vrai seulement pour le propriétaire ET quand le lancement est branché (deux variables dans Vercel). */
export function AskClaudeProvider({ available, children }: { available: boolean; children: React.ReactNode }) {
  return <Ctx.Provider value={available}>{children}</Ctx.Provider>;
}

/** « Préparer ma journée » lance Claude (au lieu de la préparation habituelle) quand c'est vrai : le propriétaire seulement. Tout autre compte reçoit toujours faux. */
export function useClaudeLaunch(): boolean {
  return useContext(Ctx);
}

export type Launch = { ok: true; n: number; url: string | null } | { ok: false; error: string };

/** Lance la routine de Claude pour N candidatures prêtes (stock d'abord, puis Recommandées et recherche). N'appelle que notre route : jamais Anthropic depuis le navigateur. */
export async function launchClaude(n: number): Promise<Launch> {
  const r = (await fetch("/api/claude/run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ n }),
  })
    .then((x) => x.json())
    .catch(() => ({ error: "Connexion interrompue, réessaie." }))) as { ok?: boolean; n?: number; session_url?: string | null; error?: string };
  if (r.error || !r.ok) return { ok: false, error: r.error ?? "Le lancement n'a pas abouti." };
  return { ok: true, n: r.n ?? n, url: r.session_url ?? null };
}

export type SyncCounts = { stock: number; toSort: number; lines: number };
export type SyncLaunch =
  | { kind: "launched"; url: string | null; stockEmpty: boolean; counts: SyncCounts }
  | { kind: "nothing"; counts: SyncCounts }
  | { kind: "error"; error: string };

/**
 * « Tout synchroniser » : lance Claude sur le STOCK seulement (aucune recherche sur internet). La route regarde d'abord s'il y a quelque chose à faire :
 * rien (stock vide, rien à trier, aucune ligne « À postuler ») = rien n'est lancé, c'est à la synchro habituelle de prendre le relais.
 */
export async function launchSync(): Promise<SyncLaunch> {
  const r = (await fetch("/api/claude/run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode: "sync" }),
  })
    .then((x) => x.json())
    .catch(() => ({ error: "Connexion interrompue, réessaie." }))) as { ok?: boolean; launched?: boolean; stock_empty?: boolean; counts?: SyncCounts; session_url?: string | null; error?: string };
  if (r.error || !r.ok) return { kind: "error", error: r.error ?? "Le lancement n'a pas abouti." };
  const counts = r.counts ?? { stock: 0, toSort: 0, lines: 0 };
  if (!r.launched) return { kind: "nothing", counts };
  return { kind: "launched", url: r.session_url ?? null, stockEmpty: Boolean(r.stock_empty), counts };
}

export type PieceLaunch = { ok: true; url: string | null } | { ok: false; error: string };

/**
 * Un bouton de la page d'une offre (CV, lettre, message, préparation d'entretien, refaire l'analyse) ou de « Analyser une offre » : Claude rédige UNE pièce ou UNE analyse
 * avec le connecteur, à la place de l'IA gratuite.
 * Rien n'est instantané : une session démarre (quelques minutes), la pièce arrive sur l'offre et un e-mail le dit. N'appelle que notre route.
 */
export async function launchPiece(type: "cv" | "lettre" | "message" | "preparation" | "analyse", target: { offre: string } | { ligne: string } | { reco: string }): Promise<PieceLaunch> {
  const r = (await fetch("/api/claude/run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode: "piece", type, ...target }),
  })
    .then((x) => x.json())
    .catch(() => ({ error: "Connexion interrompue, réessaie." }))) as { ok?: boolean; session_url?: string | null; error?: string };
  if (r.error || !r.ok) return { ok: false, error: r.error ?? "Le lancement n'a pas abouti." };
  return { ok: true, url: r.session_url ?? null };
}
