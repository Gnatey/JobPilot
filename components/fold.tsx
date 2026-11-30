"use client";
import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";

/**
 * Une liste repliable de l'accueil : fermée au départ (l'accueil dit une chose à faire, le reste est à un clic), son état est retenu sur cet appareil.
 * Le contenu est rendu par le serveur et seulement masqué : rien à recharger en l'ouvrant.
 */
export function Fold({ id, title, count, children, hint }: { id: string; title: string; count?: number; children: React.ReactNode; hint?: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try { if (localStorage.getItem(`jp:fold:${id}`) === "1") setOpen(true); } catch { /* stockage refusé : la liste reste fermée */ }
  }, [id]);
  const toggle = () => {
    const next = !open;
    setOpen(next);
    try { localStorage.setItem(`jp:fold:${id}`, next ? "1" : "0"); } catch { /* idem */ }
  };
  return (
    <section id={id} className="mb-3 rounded-2xl border border-line bg-surface">
      <h2>
        <button type="button" onClick={toggle} aria-expanded={open} aria-controls={`${id}-liste`} className="flex w-full items-center gap-3 rounded-2xl px-4 py-3.5 text-left">
          <span className="heading text-[1.1rem]">{title}</span>
          {count != null && <span className="tag !bg-ink !text-paper tabular-nums">{count}</span>}
          {hint && <span className="hidden truncate text-sm font-normal text-muted sm:inline">{hint}</span>}
          <ChevronDown size={18} aria-hidden className={`ml-auto shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
      </h2>
      <div id={`${id}-liste`} hidden={!open} className="px-3 pb-3">{children}</div>
    </section>
  );
}
