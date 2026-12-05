"use client";
import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { SearchCheck, Sparkles, Trash2, X } from "lucide-react";
import { AnalyzeAll, type AnalyzeHandle } from "@/components/analyze-all";
import { BulkDialog } from "@/components/bulk-dialog";
import { CheckAds, type CheckHandle, type CheckLine } from "@/components/check-ads";
import { OfferDups } from "@/components/offer-dups";
import { OffersList, type Selection } from "@/components/offers-list";
import { useFeedback } from "@/components/ui/feedback";
import { refreshBadges } from "@/components/nav";
import { deleteBody, deletionMessage, pickRows, runDeletion, type BulkRow } from "@/lib/bulk-delete";
import type { ListItem } from "@/lib/offers-filter";
import { checkedLabel, pruneSelection, setMany, toggleId } from "@/lib/selection";

/**
 * Offres & CV côté navigateur : « Tout analyser », « Vérifier les annonces » et la liste, reliés par la sélection.
 * On coche des lignes dans la liste, et une barre collée en bas propose, pour les lignes « À analyser » cochées, « Analyser la sélection »
 * (2 actions IA par offre) ou « Vérifier les liens » (sans IA), et, pour toutes les lignes cochées, « Supprimer » (suppression en masse :
 * mêmes routes et mêmes protections que la corbeille d'une ligne, voir lib/bulk-delete.ts). Seul le choix des lignes change pour l'analyse :
 * la file, les arrêts et le bilan sont ceux de « Tout analyser ».
 */
export function OffersWorkspace({ items, lines, offerLines = [] }: { items: ListItem[]; lines: CheckLine[]; offerLines?: CheckLine[] }) {
  const router = useRouter();
  const { toast } = useFeedback();
  const analyze = useRef<AnalyzeHandle>(null);
  const check = useRef<CheckHandle>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [running, setRunning] = useState<"analyze" | "check" | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [delBusy, setDelBusy] = useState(false);
  const [step, setStep] = useState(0);
  // Une ligne analysée ou supprimée entre-temps quitte la sélection toute seule
  const ids = useMemo(() => pruneSelection(picked, items.map((it) => it.key)), [picked, items]);
  const selection: Selection = {
    ids: useMemo(() => new Set(ids), [ids]),
    toggle: (id) => setPicked((s) => toggleId(s, id)),
    setMany: (list, on) => setPicked((s) => setMany(s, list, on)),
  };
  // « Vérifier les annonces » porte sur les lignes « À analyser » ET sur les offres déjà analysées (une annonce peut disparaître après son analyse)
  const checkLines = useMemo(() => [...lines, ...offerLines], [lines, offerLines]);
  const dupItems = useMemo(() => items.map((it) => ({ ...it, company: it.company ?? "" })), [items]);
  const scrollUp = () => window.scrollTo({ top: 0, behavior: "smooth" });

  // Parmi les lignes cochées : celles qu'on peut analyser, celles dont on peut vérifier le lien, et celles qu'on peut supprimer (toutes)
  const lineIds = useMemo(() => new Set(lines.map((l) => l.id)), [lines]);
  const checkIds = useMemo(() => new Set(checkLines.map((l) => l.id)), [checkLines]);
  const analyzable = ids.filter((id) => lineIds.has(id));
  const checkable = ids.filter((id) => checkIds.has(id));
  const rowsOf = useMemo<BulkRow[]>(() => items.map((it) => ({ key: it.key, kind: it.kind, title: it.title, cv: it.cv })), [items]);
  const toDelete = useMemo(() => pickRows(ids, rowsOf), [ids, rowsOf]);
  const part = (n: number) => (n === ids.length ? "" : ` (${n})`);

  async function removeChecked(reason?: string) {
    const rows = toDelete;
    if (!rows.length) return;
    setDelBusy(true);
    setStep(0);
    const res = await runDeletion(
      rows, reason,
      (url, body) => fetch(url, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => ({ status: r.status })).catch(() => null),
      setStep,
    );
    setDelBusy(false);
    setDeleting(false);
    // Ce qui est parti quitte la sélection ; ce qui a échoué ou est gardé (candidature envoyée) reste coché
    setPicked((s) => { const next = new Set(s); for (const k of res.deleted) next.delete(k); return next; });
    if (res.deleted.length) { refreshBadges(); router.refresh(); }
    toast(deletionMessage(res), { tone: res.failed ? "err" : "info", ms: res.kept || res.failed ? 9000 : undefined });
  }

  return (
    <>
      {lines.length > 0 && <AnalyzeAll count={lines.length} ref={analyze} locked={running === "check"} onBusy={(b) => setRunning(b ? "analyze" : null)} />}
      {checkLines.length > 0 && (
        <CheckAds lines={checkLines} ref={check} locked={running === "analyze"} onBusy={(b) => setRunning(b ? "check" : null)} onAnalyze={(ids) => { scrollUp(); analyze.current?.start(ids); }} />
      )}
      <OfferDups items={dupItems} />
      <OffersList items={items} selection={items.length > 0 ? selection : undefined} />
      {ids.length > 0 && (
        <div
          className="no-print sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface p-3 shadow-lift md:bottom-4"
          role="region" aria-label="Lignes cochées"
        >
          <p className="min-w-0 flex-1 basis-32 text-sm font-semibold">{checkedLabel(ids.length)}</p>
          {analyzable.length > 0 && (
            <button type="button" className="btn btn-primary btn-sm" disabled={running !== null || delBusy} onClick={() => { scrollUp(); analyze.current?.start(analyzable); }}>
              <Sparkles size={15} aria-hidden /> Analyser la sélection{part(analyzable.length)}
            </button>
          )}
          {checkable.length > 0 && (
            <button type="button" className="btn btn-sm" disabled={running !== null || delBusy} onClick={() => { scrollUp(); check.current?.start(checkable); }}>
              <SearchCheck size={15} aria-hidden /> Vérifier les liens{part(checkable.length)}
            </button>
          )}
          <button type="button" className="btn btn-sm border-bad text-bad" disabled={running !== null || delBusy} onClick={() => setDeleting(true)}>
            <Trash2 size={15} aria-hidden /> Supprimer
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPicked(new Set())} aria-label="Tout décocher" disabled={delBusy}><X size={15} aria-hidden /> Décocher</button>
        </div>
      )}
      <BulkDialog
        open={deleting && toDelete.length > 0}
        title={`Supprimer ${toDelete.length} ligne${toDelete.length > 1 ? "s" : ""} ?`}
        confirmLabel="Supprimer sans préciser"
        danger
        busy={delBusy}
        progress={{ step, total: toDelete.length }}
        onConfirm={(reason) => void removeChecked(reason)}
        onClose={() => setDeleting(false)}
      >
        {deleteBody(toDelete)}
      </BulkDialog>
    </>
  );
}
