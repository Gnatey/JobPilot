"use client";
import Link from "next/link";
import { UserRound } from "lucide-react";

/**
 * Case « Photo » d'un CV, à droite de la feuille quand l'écran est assez large, sinon au-dessus (voir `components/document-view.tsx`).
 * Éteinte par défaut : un CV généré n'a jamais de photo tant qu'on ne l'ajoute pas. N'apparaît pas à l'impression (`no-print`).
 * Aucun texte à lire (demande de Juliana, 5 décembre) : un titre, la vignette et l'interrupteur ; les mots restent pour les lecteurs d'écran (`aria-label`).
 */
export function PhotoToggle({ photo, on, onChange }: { photo: string | null; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <section aria-labelledby="photo-title" className="no-print mb-4 w-fit rounded-2xl border border-line bg-surface p-4 min-[1380px]:sticky min-[1380px]:top-4 min-[1380px]:order-last min-[1380px]:mb-0">
      <h2 id="photo-title" className="heading text-base">Photo</h2>
      {photo ? (
        <div className="mt-3 flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo} alt="" className={`h-16 w-12 shrink-0 rounded object-cover transition-opacity ${on ? "" : "opacity-40"}`} />
          <button type="button" role="switch" aria-checked={on} aria-label="Photo sur ce CV" onClick={() => onChange(!on)}
            className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${on ? "bg-marigold" : "bg-line"}`}>
            <span aria-hidden className={`absolute left-0.5 top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform ${on ? "translate-x-5" : ""}`} />
          </button>
        </div>
      ) : (
        // Sans photo au profil : un cadre vide qui mène au Profil (le nom du lien est lu par les lecteurs d'écran et affiché au survol).
        <Link href="/profil" aria-label="Ajouter une photo dans ton profil" title="Ajouter une photo dans ton profil"
          className="mt-3 grid h-16 w-12 place-items-center rounded border border-dashed border-line text-muted transition-colors hover:text-ink">
          <UserRound size={22} aria-hidden />
        </Link>
      )}
    </section>
  );
}
