"use client";
import { useState } from "react";
import { ExternalLink, Check } from "lucide-react";
import { ALERT_SITES, alertLink, isMade, type AlertSite, type AlertSuggestion, type AlertsMade } from "@/lib/alerts";

const KIND_LABEL: Record<AlertSuggestion["kind"], string> = { applied: "D'après tes candidatures", target: "Cible de ton profil", search: "Ta recherche du moment" };

/**
 * Recherche › Alertes. JobPilot ne crée rien sur Indeed ni LinkedIn : chaque alerte proposée ouvre la page de recherche du site, déjà remplie, la personne
 * y active l'alerte e-mail elle-même, puis coche « Créée » ici (retenu dans son compte). Les alertes font arriver les offres jusqu'à son Gmail, où
 * « Préparer ma journée » les lit. Les postes et le lieu se modifient à l'écran sans rien changer à la recherche ni au profil.
 */
export function SearchAlerts({ suggestions, made, where, onToggle }: {
  suggestions: AlertSuggestion[];
  made: AlertsMade;
  /** Lieu repris de la recherche (première ville ou premier département), modifiable sur chaque alerte. */
  where: string;
  onToggle: (key: string, site: AlertSite, on: boolean) => void | Promise<void>;
}) {
  // Postes et lieux modifiés à l'écran seulement : la clé de l'alerte reste celle du poste proposé
  const [whatEdit, setWhatEdit] = useState<Record<string, string>>({});
  const [whereEdit, setWhereEdit] = useState<Record<string, string>>({});

  return (
    <section aria-labelledby="alerts-title">
      <h2 id="alerts-title" className="heading text-xl">Alertes proposées</h2>
      <p className="mt-1 max-w-[65ch] text-sm text-muted">
        Tu crées l'alerte toi-même sur le site : JobPilot ne touche pas à ton compte. Une alerte par poste, pour recevoir les offres par e-mail dès leur publication ;
        « Préparer ma journée » les lit ensuite dans ton Gmail.
        {where ? ` Lieu repris de ta recherche : ${where}.` : " Aucune zone choisie : les alertes porteront sur la France entière."}
      </p>

      {!suggestions.length ? (
        <p className="mt-4 rounded-xl bg-surface p-4 text-sm">
          Aucune alerte à proposer pour l'instant : ajoute un poste dans « Chercher », ou une cible dans ton profil.
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {suggestions.map((s) => {
            const what = whatEdit[s.key] ?? s.what;
            const place = whereEdit[s.key] ?? where;
            const done = ALERT_SITES.some((site) => isMade(made, s.key, site));
            return (
              <li key={s.key} className="card p-4 md:p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="tag">{KIND_LABEL[s.kind]}</span>
                  {done && <span className="tag tag-good"><Check size={12} aria-hidden /> Créée quelque part</span>}
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="label">Quoi</span>
                    <input className="field mt-1" value={what} maxLength={80} onChange={(e) => setWhatEdit((m) => ({ ...m, [s.key]: e.target.value }))} />
                  </label>
                  <label className="block">
                    <span className="label">Où</span>
                    <input className="field mt-1" value={place} maxLength={80} placeholder="France entière" onChange={(e) => setWhereEdit((m) => ({ ...m, [s.key]: e.target.value }))} />
                  </label>
                </div>
                <ul className="mt-3 divide-y divide-line">
                  {ALERT_SITES.map((site) => {
                    const on = isMade(made, s.key, site);
                    const href = alertLink(site, what, place);
                    return (
                      <li key={site} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                        <span className="w-24 font-semibold">{site}</span>
                        {href ? (
                          <a href={href} target="_blank" rel="noreferrer" className="btn btn-sm">
                            <ExternalLink size={14} aria-hidden /> Ouvrir<span className="sr-only"> {site} avec « {what} » (s'ouvre dans un nouvel onglet)</span>
                          </a>
                        ) : <span className="text-sm text-muted">Écris un poste pour ouvrir le site.</span>}
                        <button type="button" aria-pressed={on} onClick={() => onToggle(s.key, site, !on)} className={`chip ml-auto ${on ? "" : "!text-muted"}`}>
                          {on && <Check size={14} aria-hidden />}Créée<span className="sr-only"> sur {site}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-4 max-w-[65ch] text-sm text-muted">
        Sur la page qui s'ouvre, cherche le bouton qui propose de recevoir les nouvelles offres par e-mail (une alerte), active-le, puis reviens cocher « Créée ».
        Les années demandées, tes phrases refusées et les annonces disparues sont contrôlées par JobPilot sur les offres qu'il retient : inutile de tout régler sur le site.
      </p>
    </section>
  );
}
