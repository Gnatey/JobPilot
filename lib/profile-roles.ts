import type { Profile } from "./types";
import { recentFirst } from "./cv-format";
import { titleKey } from "./offer-dups";
import { MAX_APPLIED_ROLES } from "./applied-roles";

/** Intitulés repris d'une expérience quand le profil n'a aucune cible : peu, pour ne pas chercher des métiers d'il y a dix ans. */
const FROM_EXPERIENCES = 3;
/** Postes cherchés quand rien n'est saisi (candidatures puis cibles) : le budget d'une préparation de journée en cherche 5 à coup sûr ; ce n'est PAS la limite de ce qu'on peut saisir (retirée le 16 décembre 2026). */
export const FALLBACK_ROLES = 5;
const MAX_LENGTH = 80;

const clean = (s: unknown) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, MAX_LENGTH) : "");

/**
 * Postes à chercher quand la personne n'en a saisi aucun dans Recherche (« je n'ai rien en tête »), 5 au plus (`FALLBACK_ROLES`) :
 * d'abord ceux auxquels elle a VRAIMENT postulé (`applied`, 3 au plus, `appliedRoles` : 12 décembre 2026, « regarder aussi les offres où chaque profil postule et
 * s'orienter vers ça »), puis les cibles de son profil dans l'ordre du profil ; un intitulé déjà pris (même intitulé comparable, `titleKey`) n'est pas répété.
 * Ni candidature ni cible (compte neuf) : les intitulés de ses expériences les plus récentes (la base : « Chargée de projet numérique », pas « … – SIRH »). Rien nulle part : liste vide.
 * Logique pure, sans IA ni réseau (`tests/search-no-role.test.ts`).
 */
export function profileRoles(p: Partial<Pick<Profile, "targets" | "experiences">> | null | undefined, applied: string[] = [], max = FALLBACK_ROLES): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (raw: unknown) => {
    const t = clean(raw);
    const key = titleKey(t);
    if (t && key && !seen.has(key)) { seen.add(key); out.push(t); }
  };
  for (const a of (Array.isArray(applied) ? applied : []).slice(0, MAX_APPLIED_ROLES)) add(a);
  for (const t of Array.isArray(p?.targets) ? p.targets : []) add(t?.title);
  if (out.length) return out.slice(0, max);
  const exps = (Array.isArray(p?.experiences) ? p.experiences : []).filter((e) => e && typeof e === "object");
  for (const i of recentFirst(exps, (e) => [e.start, e.end].filter(Boolean).join(" - "))) add(exps[i].role_base || exps[i].role);
  return out.slice(0, Math.min(max, FROM_EXPERIENCES));
}
