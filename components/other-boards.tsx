"use client";
import { useState } from "react";
import { ExternalLink } from "lucide-react";
import type { SearchZone } from "@/lib/types";
import { SITES, searchWhere, sinceDays } from "@/lib/job-sites";

/**
 * Pages de recherche des sites d'emploi, préremplies avec ton poste et ta zone (aucun accès à leurs données : tu les ouvres toi-même).
 * Refonte de Recherche (16 décembre 2026) : tous les sites sont toujours là, plus de choix de sites à faire avant de pouvoir les ouvrir.
 */
export function OtherBoards({ roles, zone, days }: { roles: string[]; zone: SearchZone | null; days: string }) {
  const [role, setRole] = useState("");
  const q = roles.includes(role) ? role : roles[0] ?? "";
  const where = searchWhere(zone);
  const since = sinceDays(days);

  return (
    <section className="card p-5" aria-labelledby="other-boards">
      <h2 id="other-boards" className="heading">Sites d'emploi</h2>
      <p className="mt-0.5 text-sm text-muted">Chaque bouton ouvre la page de résultats du site avec ton poste et ta zone déjà remplis.</p>
      {roles.length > 1 && (
        <label className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="label">Poste à chercher</span>
          <select className="field !w-auto !py-1.5" value={q} onChange={(e) => setRole(e.target.value)}>{roles.map((r) => <option key={r}>{r}</option>)}</select>
        </label>
      )}
      {!q ? <p className="mt-3 text-sm text-muted">Choisis d'abord un poste ci-dessus.</p> : (
        <div className="mt-3 flex flex-wrap gap-2">
          {SITES.map((s) => (
            <a key={s.name} href={s.url(q, where, since)} target="_blank" rel="noreferrer" className="btn btn-sm"><ExternalLink size={14} /> {s.name}<span className="sr-only"> (s'ouvre dans un nouvel onglet)</span></a>
          ))}
        </div>
      )}
      <p className="mt-3 text-sm text-muted">
        Une annonce te plaît ? Copie son lien (ou son texte) dans « Analyser une offre » : l'app calcule ton score, puis prépare le CV et la lettre. Ton compte sur ces sites n'est jamais lu par JobPilot.
      </p>
    </section>
  );
}
