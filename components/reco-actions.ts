"use client";
import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { rejectLabelInline } from "@/lib/types";
import { useFeedback } from "@/components/ui/feedback";
import { refreshBadges } from "@/components/nav";
import { chunk } from "@/lib/bulk-delete";

/** Identifiants par requête de tri en lot. */
export const BULK_CHUNK = 100;

type R = { id: string; title?: string | null };
export type Decision = "accept" | "reject" | "restore";

async function call(id: string, decision: Decision, reason?: string, toSuivi?: boolean) {
  try {
    const res = await fetch(`/api/recommendations/${id}/decide`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision, reason, to_suivi: toSuivi || undefined }) });
    const j = await res.json().catch(() => ({}));
    return res.ok && !j.error ? j : { error: j.error ?? "L'action a échoué, réessaie." };
  } catch {
    return { error: "Connexion interrompue, réessaie." };
  }
}

/**
 * « Je candidate » / « Pas pour moi » avec retour immédiat, annulation en un clic et compteurs à jour.
 * onUndo permet à l'écran de remettre l'offre dans sa liste.
 * toSuivi (plus utilisé depuis la suppression du Tri rapide) : un « non » range en plus l'offre dans Suivi, en Abandonné ; « Annuler » l'en retire.
 */
export function useRecoDecision(onUndo?: (id: string) => void, opts: { toSuivi?: boolean } = {}) {
  const toSuivi = opts.toSuivi ?? false;
  const { toast } = useFeedback();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);

  const decide = useCallback(async (r: R, decision: Decision, reason?: string) => {
    setBusy(r.id);
    const res = await call(r.id, decision, reason, toSuivi);
    setBusy(null);
    if (res.error) { toast(res.error, { tone: "err" }); return null; }
    refreshBadges();
    if (decision === "restore") { toast("Remise dans les offres à trier", { tone: "info" }); return res; }
    const name = r.title ? ` : ${r.title}` : "";
    toast(
      decision === "accept" ? `Ajoutée à Offres & CV${name}` : `${toSuivi ? "Abandonnée" : "Écartée"}${reason ? ` (${rejectLabelInline(reason)})` : ""}${name}`,
      { action: { label: "Annuler", run: async () => { const u = await call(r.id, "restore"); if (u.error) toast(u.error, { tone: "err" }); else { onUndo?.(r.id); refreshBadges(); router.refresh(); } } } }
    );
    return res;
  }, [toast, router, onUndo, toSuivi]);

  return { decide, busy };
}

/**
 * Écarte ou restaure plusieurs offres d'un coup (« keep » : remet des offres masquées dans la liste à trier).
 * Les identifiants partent par paquets de 100 : la route fait `.in("id", …)` côté base, et des centaines d'identifiants dans une seule adresse
 * peuvent être refusés. `done` : les identifiants réellement traités (en cas d'échec au milieu, l'écran met à jour ceux-là et seulement ceux-là).
 */
export async function bulkDecision(ids: string[], decision: "reject" | "restore" | "keep", reason?: string) {
  const done: string[] = [];
  for (const part of chunk(ids, BULK_CHUNK)) {
    let error: string | null = null;
    try {
      const res = await fetch("/api/recommendations/bulk", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: part, decision, reason }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || j.error) error = (j.error as string) ?? "L'action a échoué.";
    } catch {
      error = "Connexion interrompue, réessaie.";
    }
    if (error) return { ok: false as const, error, done };
    done.push(...part);
  }
  return { ok: true as const, done };
}
