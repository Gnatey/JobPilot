"use client";
import { Trash2 } from "lucide-react";
import { experiencesRecentFirst } from "@/lib/cv-format";
import type { CvDoc } from "@/lib/types";

/**
 * « Expériences de ce CV » : retirer une expérience ENTIÈRE de CE CV (l'éditeur du CV ne retire que des puces). Le profil n'est pas touché :
 * « Autre version » la reprend si l'offre la demande. Ouverte d'office quand le CV est trop long pour une page.
 */
export function CvExperiences({ cv, open, onRemove }: { cv: CvDoc; open: boolean; onRemove: (i: number) => void }) {
  const rows = experiencesRecentFirst(cv);
  if (rows.length < 2) return null;
  return (
    <details className="mt-3 rounded-xl bg-surface p-3 text-sm" open={open || undefined}>
      <summary className="cursor-pointer font-semibold">Expériences de ce CV ({rows.length})</summary>
      <ul className="mt-2 space-y-1">
        {rows.map(({ x, i }) => (
          <li key={i} className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate">
              <span className="font-medium">{x.company}</span>
              <span className="text-muted"> · {x.role} · {x.dates} · {x.bullets.length} puce{x.bullets.length > 1 ? "s" : ""}</span>
            </span>
            <button type="button" className="btn btn-sm btn-ghost hit shrink-0" onClick={() => onRemove(i)} aria-label={`Retirer l'expérience ${x.company} de ce CV`}>
              <Trash2 size={14} aria-hidden /> Retirer
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
