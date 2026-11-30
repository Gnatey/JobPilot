"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

const KEY = "jp:advice-tried";
const today = () => new Date().toISOString().slice(0, 10);

/**
 * Refait le conseil de la semaine tout seul à l'ouverture de Bilan quand le serveur le juge dû (lib/weekly-advice.ts). Une seule tentative par jour et par appareil :
 * un échec (IA saturée, limite du jour) ne se rejoue pas à chaque visite et ne dépense rien de plus. Silencieux en cas d'échec : le bouton « Analyser mes résultats » reste là.
 */
export function AutoAdvice({ due }: { due: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!due) return;
    try { if (localStorage.getItem(KEY) === today()) return; } catch { return; } // pas de stockage : on ne retente pas à chaque affichage
    try { localStorage.setItem(KEY, today()); } catch { return; }
    let alive = true;
    setBusy(true);
    fetch("/api/insights", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ auto: true }) })
      .then((r) => r.json())
      .then((j) => { if (alive && j?.ok && !j.skipped) router.refresh(); })
      .catch(() => { /* silencieux */ })
      .finally(() => { if (alive) setBusy(false); });
    return () => { alive = false; };
  }, [due, router]);
  if (!busy) return null;
  return <p className="mb-3 flex items-center gap-2 text-sm text-muted" role="status"><Loader2 size={15} className="animate-spin" aria-hidden /> Je refais le conseil de la semaine…</p>;
}
