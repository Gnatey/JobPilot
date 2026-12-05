"use client";
import Link from "next/link";
import { ImageOff, UserRound } from "lucide-react";

/**
 * Case « Photo » d'un CV, à droite de la feuille quand l'écran est assez large, sinon au-dessus (voir `components/document-view.tsx`).
 * Éteinte par défaut : un CV généré n'a jamais de photo tant qu'on ne l'ajoute pas. N'apparaît pas à l'impression (`no-print`).
 */
export function PhotoToggle({ photo, on, onChange }: { photo: string | null; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <section aria-labelledby="photo-title" className="no-print mb-4 rounded-2xl border border-line bg-surface p-4 min-[1380px]:sticky min-[1380px]:top-4 min-[1380px]:order-last min-[1380px]:mb-0 min-[1380px]:w-56 min-[1380px]:shrink-0">
      <h2 id="photo-title" className="heading text-base">Photo</h2>
      {photo ? (
        <>
          <div className="mt-3 flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo} alt="" className={`h-16 w-12 shrink-0 rounded object-cover transition-opacity ${on ? "" : "opacity-40"}`} />
            <button type="button" role="switch" aria-checked={on} aria-labelledby="photo-switch-label" onClick={() => onChange(!on)}
              className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${on ? "bg-marigold" : "bg-line"}`}>
              <span aria-hidden className={`absolute left-0.5 top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform ${on ? "translate-x-5" : ""}`} />
            </button>
          </div>
          <p id="photo-switch-label" className="mt-2 text-sm font-semibold">{on ? "Photo sur ce CV" : "Pas de photo sur ce CV"}</p>
        </>
      ) : (
        <div className="mt-3 flex items-start gap-2 text-sm text-muted">
          <ImageOff size={18} className="mt-0.5 shrink-0" aria-hidden />
          <p>Aucune photo dans ton profil. <Link href="/profil" className="underline underline-offset-2">Ajoute-la dans Profil › Identité</Link>, puis reviens la mettre ici.</p>
        </div>
      )}
      <p className="mt-3 flex items-start gap-1.5 text-xs text-muted">
        <UserRound size={14} className="mt-0.5 shrink-0" aria-hidden />
        <span>Facultative en France. Au Canada, aux États-Unis et au Royaume-Uni, on n'en met pas. Un logiciel de tri (ATS) ignore l'image : le texte du CV ne change pas.</span>
      </p>
    </section>
  );
}
