import { siteByName } from "./job-sites";
import { titleKey } from "./offer-dups";

/**
 * Alertes à créer soi-même sur les sites d'emploi (16 décembre 2026, Juliana : « une partie qui nous proposerait des alertes à créer »).
 * JobPilot ne touche JAMAIS au compte de la personne sur Indeed ou LinkedIn : il propose une alerte par poste (postes auxquels elle a postulé, puis cibles
 * du profil, puis postes saisis dans Recherche), ouvre la page de recherche du site déjà remplie, et retient « Créée » (par alerte et par site) dans
 * `preferences.alerts_made`. Sans IA, sans quota, sans migration. Logique pure : `tests/alerts.test.ts`.
 */
export const ALERT_SITES = ["Indeed", "LinkedIn"] as const;
export type AlertSite = (typeof ALERT_SITES)[number];
/** Alertes créées : clé de l'alerte → sites où la personne dit l'avoir créée. */
export type AlertsMade = Record<string, AlertSite[]>;
export type AlertKind = "applied" | "target" | "search";
export type AlertSuggestion = { key: string; what: string; kind: AlertKind };

/** Alertes proposées au plus (un poste par alerte : une alerte « groupée » avec OU n'est pas vérifiée sur les sites). */
export const MAX_ALERTS = 8;
const MAX_KEYS = 60;
const MAX_KEY = 80;
const MAX_WHAT = 80;

const slug = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const clean = (s: unknown) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, MAX_WHAT) : "");

/** Clé stable d'une alerte : le poste proposé, sans accents ni casse (un poste modifié à l'écran garde la clé de la proposition). */
export const alertKey = (what: string): string => slug(clean(what)).slice(0, MAX_KEY);

/**
 * Les alertes proposées, dans l'ordre : postes auxquels la personne a postulé (`applied`), cibles de son profil (`targets`), puis postes saisis dans Recherche (`typed`).
 * Un même poste (`titleKey` : « H/F », casse et accents ne comptent pas) n'est proposé qu'une fois ; vide et clés vides écartés ; `MAX_ALERTS` au plus.
 */
export function alertSuggestions(input: { applied?: string[]; targets?: string[]; typed?: string[] }): AlertSuggestion[] {
  const out: AlertSuggestion[] = [];
  const seen = new Set<string>();
  const add = (raw: unknown, kind: AlertKind) => {
    const what = clean(raw);
    const key = alertKey(what);
    const same = titleKey(what);
    if (!what || !key || !same || seen.has(same) || out.some((o) => o.key === key) || out.length >= MAX_ALERTS) return;
    seen.add(same);
    out.push({ key, what, kind });
  };
  for (const x of Array.isArray(input.applied) ? input.applied : []) add(x, "applied");
  for (const x of Array.isArray(input.targets) ? input.targets : []) add(x, "target");
  for (const x of Array.isArray(input.typed) ? input.typed : []) add(x, "search");
  return out;
}

/** Lecture sûre de `preferences.alerts_made` : clés courtes, sites connus, sans doublon, 60 alertes au plus. */
export function sanitizeMade(raw: unknown): AlertsMade {
  const out: AlertsMade = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (Object.keys(out).length >= MAX_KEYS) break;
    if (!k || k.length > MAX_KEY || !Array.isArray(v)) continue;
    const sites = ALERT_SITES.filter((s) => v.includes(s));
    if (sites.length) out[k] = sites;
  }
  return out;
}

export const isMade = (made: AlertsMade, key: string, site: AlertSite): boolean => !!made[key]?.includes(site);

/** Coche ou décoche « Créée » pour une alerte et un site ; une alerte sans aucun site disparaît de la liste. Ne modifie pas l'objet reçu. */
export function toggleMade(made: AlertsMade, key: string, site: AlertSite, on: boolean): AlertsMade {
  const base = sanitizeMade(made);
  const current = new Set(base[key] ?? []);
  if (on) current.add(site); else current.delete(site);
  const sites = ALERT_SITES.filter((s) => current.has(s));
  const next = { ...base };
  if (sites.length) next[key] = sites; else delete next[key];
  return sanitizeMade(next);
}

/** Alertes proposées dont AUCUN site n'est marqué « Créée » : le nombre de la pastille de l'onglet Alertes. */
export function pendingCount(suggestions: AlertSuggestion[], made: AlertsMade): number {
  return suggestions.filter((s) => !made[s.key]?.length).length;
}

/** Page de recherche du site, préremplie (sans date : une alerte porte sur les offres à venir). Vide si le site est inconnu ou le poste vide. */
export function alertLink(site: AlertSite, what: string, where: string): string {
  const w = clean(what);
  if (!w) return "";
  return siteByName(site)?.url(w, clean(where), "") ?? "";
}
