"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Printer } from "lucide-react";
import { MasterCvSheet } from "./master-cv-sheet";
import { PhotoToggle } from "./photo-toggle";
import { masterCounts, masterFileName, type MasterDoc } from "@/lib/master-pdf";

/**
 * Page « CV maître en PDF » : la feuille complète et le bouton qui ouvre l'impression du navigateur (« Enregistrer au format PDF »), comme pour
 * un CV généré. `auto` (adresse `?pdf=1`, celle du bouton de la page Profil) ouvre l'impression tout seul une fois la feuille affichée ; le bouton
 * reste là si le navigateur l'a bloquée (iPhone). Rien ne part sur le réseau : le document est déjà dans la page.
 * `photo` : la photo du profil (null : aucune). La même case « Photo » que sur un CV (à droite de la feuille à partir de 1380 px) ; elle est COCHÉE d'office
 * quand une photo existe (ce document se donne à lire, il n'est pas lu par un logiciel de tri : demande de Juliana, 6 décembre « le cv maître doit accepter la photo »).
 */
export function MasterCvView({ doc, auto, photo }: { doc: MasterDoc; auto: boolean; photo: string | null }) {
  const [withTargets, setWithTargets] = useState(false);
  const [withPhoto, setWithPhoto] = useState(!!photo);
  const fileName = useMemo(() => masterFileName({ name: doc.name }), [doc.name]);

  // Le nom du fichier PDF proposé vient du titre de la page : il reste réglé tant que la page est affichée (l'impression de l'iPhone est asynchrone)
  useEffect(() => {
    const before = document.title;
    document.title = fileName;
    return () => { if (document.title === fileName) document.title = before; };
  }, [fileName]);

  function print() {
    document.title = fileName;
    window.print();
  }

  useEffect(() => {
    if (!auto) return;
    let off = false;
    const t = setTimeout(async () => {
      // La photo (adresse de données) est décodée avant d'imprimer : sinon la première page pourrait sortir sans elle
      await Promise.all(Array.from(document.images).map((img) => img.decode().catch(() => undefined)));
      if (off) return;
      window.history.replaceState(null, "", window.location.pathname); // un rechargement ne rouvre pas l'impression
      print();
    }, 400);
    return () => { off = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto]);

  return (
    <>
      <div className="no-print mb-5">
        <Link href="/profil" className="btn btn-ghost hit mb-3 -ml-2"><ArrowLeft size={16} /> Profil maître</Link>
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn btn-primary" onClick={print}><Printer size={16} /> Télécharger en PDF</button>
          {doc.targets.length > 0 && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={withTargets} onChange={(e) => setWithTargets(e.target.checked)} /> Avec mes profils visés
            </label>
          )}
          <p className="text-sm text-muted">{masterCounts(doc)}</p>
        </div>
      </div>
      <div className="min-[1380px]:flex min-[1380px]:items-start min-[1380px]:justify-center min-[1380px]:gap-6">
        <PhotoToggle photo={photo} on={withPhoto} onChange={setWithPhoto} />
        <div id="sheet" className="print-sheet mx-auto max-w-[210mm] rounded-sm bg-white p-[10mm] text-black shadow-[0_2px_24px_-8px_rgba(27,35,64,.35)] min-[1380px]:mx-0 min-[1380px]:w-[210mm] min-[1380px]:shrink-0 md:p-[13mm]">
          <MasterCvSheet doc={doc} withTargets={withTargets} photo={withPhoto ? photo : null} />
        </div>
      </div>
    </>
  );
}
