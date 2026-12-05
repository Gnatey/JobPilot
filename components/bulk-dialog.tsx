"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { ReasonChips } from "@/components/reason-chips";

/**
 * Fenêtre de confirmation d'une action en lot (suppression dans Offres & CV, « Pas pour moi » dans Recommandées).
 * Même mécanique que la corbeille d'une ligne : la liste de raisons de « Je ne postule pas » (un clic = on agit avec cette raison, elle aide JobPilot à mieux trier),
 * ou le bouton sans raison. Échap et un clic à côté la ferment sans rien faire ; fermée pendant l'action : impossible (elle est en cours).
 * Pas de formulaire imbriqué : la raison « Autre » est déjà un formulaire.
 */
export function BulkDialog({
  open, title, children, confirmLabel, danger = false, busy = false, progress, onConfirm, onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  /** Texte du bouton sans raison (« Supprimer sans préciser », « Écarter sans préciser »). */
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  /** Avancement : « 3 / 12 ». */
  progress?: { step: number; total: number };
  /** `reason` absent : l'action sans raison. */
  onConfirm: (reason?: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  function close() {
    if (busy) return;
    onClose();
  }

  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => { e.preventDefault(); close(); }}
      onClick={(e) => { if (e.target === ref.current) close(); }}
      className="m-auto w-[min(92vw,32rem)] rounded-2xl border border-line bg-surface p-0 shadow-lift"
    >
      {open && (
        <div className="p-5">
          <h2 className="heading text-lg">{title}</h2>
          <div className="mt-2 text-sm text-muted">{children}</div>
          <p className="mt-4 text-sm font-semibold">Pourquoi ? <span className="font-normal text-muted">Facultatif : un clic agit pour toute la sélection, et ça aide JobPilot à mieux trier la suite.</span></p>
          <ReasonChips className="mt-2" disabled={busy} onPick={(reason) => onConfirm(reason)} />
          <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
            {busy && (
              <>
                <Loader2 size={16} className="animate-spin text-muted" aria-label="En cours" />
                {progress && <span className="text-sm text-muted" role="status">{progress.step} / {progress.total}</span>}
              </>
            )}
            <button type="button" className="btn btn-ghost" onClick={close} disabled={busy}>Annuler</button>
            <button type="button" className={danger ? "btn border-bad bg-bad text-on-solid" : "btn btn-primary"} onClick={() => onConfirm()} disabled={busy}>{confirmLabel}</button>
          </div>
        </div>
      )}
    </dialog>
  );
}
