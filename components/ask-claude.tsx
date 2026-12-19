"use client";
import { createContext, useContext } from "react";

const Ctx = createContext(false);

/** Posé par le gabarit serveur de Recherche : vrai seulement pour le propriétaire ET quand le lancement est branché (deux variables dans Vercel). */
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
