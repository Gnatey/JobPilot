import type { Profile } from "./types";
import { recentFirst } from "./cv-format";
import { MAX_ROLES } from "./job-families";

/** Intitulés repris d'une expérience quand le profil n'a aucune cible : peu, pour ne pas chercher des métiers d'il y a dix ans. */
const FROM_EXPERIENCES = 3;
const MAX_LENGTH = 80;

const clean = (s: unknown) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, MAX_LENGTH) : "");

/**
 * Postes à chercher quand la personne n'en a saisi aucun dans Recherche (« je n'ai rien en tête ») : les cibles de son profil, dans l'ordre du profil
 * (5 au plus, comme une recherche saisie). Un profil sans cible (compte neuf) reprend les intitulés de ses expériences les plus récentes
 * (la base de l'intitulé : « Chargée de projet numérique », pas « Chargée de projet numérique – SIRH »). Aucun poste nulle part : liste vide.
 * Logique pure, sans IA ni réseau (`tests/search-no-role.test.ts`).
 */
export function profileRoles(p: Partial<Pick<Profile, "targets" | "experiences">> | null | undefined, max = MAX_ROLES): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (raw: unknown) => {
    const t = clean(raw);
    const key = t.toLowerCase();
    if (t && !seen.has(key)) { seen.add(key); out.push(t); }
  };
  for (const t of Array.isArray(p?.targets) ? p.targets : []) add(t?.title);
  if (out.length) return out.slice(0, max);
  const exps = (Array.isArray(p?.experiences) ? p.experiences : []).filter((e) => e && typeof e === "object");
  for (const i of recentFirst(exps, (e) => [e.start, e.end].filter(Boolean).join(" - "))) add(exps[i].role_base || exps[i].role);
  return out.slice(0, Math.min(max, FROM_EXPERIENCES));
}
