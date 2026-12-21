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

/** Lance la routine de Claude pour N candidatures prêtes (stock, Recommandées, alertes e-mail, puis internet). N'appelle que notre route : jamais Anthropic depuis le navigateur. */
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

export type LinksLaunch = { kind: "launched"; url: string | null } | { kind: "nothing" } | { kind: "error"; error: string };

/**
 * « Plusieurs liens d'un coup » : UNE session de Claude analyse toutes les lignes « À analyser » (celles que la personne vient de ranger sans IA). Rien n'est lancé quand il n'y en a
 * aucune (la route le dit). N'appelle que notre route.
 */
export async function launchLinks(): Promise<LinksLaunch> {
  const r = (await fetch("/api/claude/run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode: "links" }),
  })
    .then((x) => x.json())
    .catch(() => ({ error: "Connexion interrompue, réessaie." }))) as { ok?: boolean; launched?: boolean; session_url?: string | null; error?: string };
  if (r.error || !r.ok) return { kind: "error", error: r.error ?? "Le lancement n'a pas abouti." };
  if (!r.launched) return { kind: "nothing" };
  return { kind: "launched", url: r.session_url ?? null };
}

export type PieceLaunch = { ok: true; url: string | null } | { ok: false; error: string };

/**
 * Un bouton de la page d'une offre (CV, lettre, message, préparation d'entretien, refaire l'analyse) ou de « Analyser une offre » : Claude rédige UNE pièce ou UNE analyse
 * avec le connecteur, à la place de l'IA gratuite.
 * Rien n'est instantané : une session démarre (quelques minutes) ; l'écran suit l'avancement (`fetchProgress`) et se met à jour tout seul. N'appelle que notre route.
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

/**
 * Où en est la demande faite à Claude pour cette offre ? Un regard (lecture seule) : combien de documents de chaque genre, l'empreinte de l'analyse.
 * Null quand la réponse n'a pas pu être lue (réseau, session) : l'attente continue, rien n'est conclu d'un regard raté.
 */
export async function fetchProgress(offre: string): Promise<import("@/lib/claude-wait").Progress | null> {
  const r = (await fetch(`/api/claude/progress?offre=${encodeURIComponent(offre)}`, { cache: "no-store" })
    .then((x) => (x.ok ? x.json() : null))
    .catch(() => null)) as import("@/lib/claude-wait").Progress | null;
  return r && r.docs && typeof r.stamp === "string" ? r : null;
}

/** La ligne « À analyser » est-elle devenue une offre ? Rend l'identifiant de l'offre quand c'est fait, sinon null. */
export async function fetchLineOffer(ligne: string): Promise<string | null> {
  const r = (await fetch(`/api/claude/progress?ligne=${encodeURIComponent(ligne)}`, { cache: "no-store" })
    .then((x) => (x.ok ? x.json() : null))
    .catch(() => null)) as { offer_id?: string | null } | null;
  return r?.offer_id ?? null;
}
