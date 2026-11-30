import { stemsOf } from "./cv-guard";
import { normText } from "./profile-fix";
import type { Experience, Profile } from "./types";

/**
 * Intitulés de poste à PRÉCISION VARIABLE (30 novembre, Juliana : « changer les intitulés pour rendre mon CV plus crédible », idée venue du CV maître).
 *
 * Une expérience peut porter, en plus de `role` (l'intitulé par défaut, tel qu'il s'écrit aujourd'hui) :
 *   - `role_base` : la partie FIXE de l'intitulé (« Chargée de projet numérique ») ;
 *   - `role_precisions` : la liste AUTORISÉE de précisions (« SIRH », « AMOA & recette »…), écrites par la personne ;
 *   - `role_officiel` : l'intitulé du contrat, à titre de mémoire (jamais proposé à l'IA, mais jamais signalé comme faute s'il est écrit).
 * Sur un CV, l'intitulé s'écrit « base – précision » ; l'IA choisit la précision dans la liste selon l'offre, la base ne change jamais.
 * Sans `role_base` ni précision, l'expérience garde son intitulé unique, mot pour mot (comportement d'avant).
 *
 * Logique pure, sans IA ni réseau (`tests/cv-roles.test.ts`). `enforceFacts` (lib/cv-facts.ts) s'en sert pour remettre tout titre qui n'est pas autorisé.
 */

/** Séparateur écrit sur le CV entre la base et la précision. */
export const ROLE_SEP = " – ";

const MAX_PRECISIONS = 12;
const MAX_LEN = 90;

type RoleFields = Pick<Experience, "role" | "role_base" | "role_precisions" | "role_officiel">;

const clean = (s: unknown): string => (typeof s === "string" ? s.trim().replace(/\s+/g, " ") : "");

/** La base fixe, ou "" quand l'expérience n'en a pas (un nombre ou un objet saisi par erreur dans le JSON est ignoré). */
export const baseOf = (p: RoleFields): string => clean(p.role_base).slice(0, MAX_LEN);

/** Les précisions autorisées : texte seul, sans doublon (accents et casse ignorés), bornées. Sans base, aucune. */
export function precisionsOf(p: RoleFields): string[] {
  if (!baseOf(p) || !Array.isArray(p.role_precisions)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of p.role_precisions) {
    const x = clean(raw).slice(0, MAX_LEN);
    const k = normText(x);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(x);
    if (out.length >= MAX_PRECISIONS) break;
  }
  return out;
}

/** « base – précision » */
export const joinRole = (base: string, precision: string): string => `${base}${ROLE_SEP}${precision}`;

/**
 * Les intitulés que l'IA peut écrire pour cette expérience : celui du profil d'abord (le défaut), puis « base – précision » pour chaque précision de la liste.
 * Sans doublon : une précision qui redonne le défaut ne compte qu'une fois.
 */
export function roleChoices(p: RoleFields): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (s: string) => { const k = normText(s); if (k && !seen.has(k)) { seen.add(k); out.push(s); } };
  add(clean(p.role));
  const base = baseOf(p);
  for (const x of precisionsOf(p)) add(joinRole(base, x));
  return out;
}

/** Vrai quand il y a vraiment un choix à faire (au moins deux intitulés possibles). */
export const hasRoleChoice = (p: RoleFields): boolean => roleChoices(p).length > 1;

/**
 * L'intitulé autorisé que `written` désigne, écrit comme le profil l'écrit (même séparateur, même casse), ou null s'il n'est pas autorisé.
 * Tirets, accents, majuscules et ponctuation ne comptent pas : « Chargée de projet numérique - sirh » = « Chargée de projet numérique – SIRH ».
 * L'intitulé officiel est reconnu aussi (il est vrai), mais n'est jamais proposé.
 */
export function matchRole(p: RoleFields, written: string): string | null {
  const k = normText(written);
  if (!k) return null;
  const hit = roleChoices(p).find((c) => normText(c) === k);
  if (hit) return hit;
  const official = clean(p.role_officiel);
  return official && normText(official) === k ? official : null;
}

/**
 * Parmi les intitulés possibles, le plus proche de ce que l'offre dit (mots de la précision en commun avec l'offre ; la base, la même partout, ne compte pas).
 * À égalité, ou sans mot en commun : celui du profil. Sert à remettre une expérience que l'IA avait oubliée.
 */
export function bestRole(p: RoleFields, offerStems: ReadonlySet<string>): string {
  const choices = roleChoices(p);
  if (choices.length < 2) return choices[0] ?? clean(p.role);
  const baseStems = stemsOf(baseOf(p));
  const score = (c: string) => [...stemsOf(c)].filter((x) => !baseStems.has(x) && offerStems.has(x)).length;
  let best = choices[0];
  let top = score(best);
  for (const c of choices.slice(1)) { const s = score(c); if (s > top) { best = c; top = s; } }
  return best;
}

/**
 * Le bloc de consigne ajouté au prompt du CV : pour chaque expérience qui a un choix, la liste des intitulés permis.
 * Vide quand aucune expérience n'en a (le prompt reste alors exactement celui d'avant).
 */
export function roleChoicesPrompt(profile: Pick<Profile, "experiences">): string {
  const lines = (profile.experiences ?? [])
    .filter((p) => p?.company?.trim() && hasRoleChoice(p))
    .map((p) => {
      const choices = roleChoices(p);
      const period = [p.start, p.end].filter(Boolean).join(" - ");
      return `- ${p.company.trim()}${period ? ` (${period})` : ""} : ${choices.map((c) => `« ${c} »`).join(" / ")} ; par défaut ${`« ${choices[0]} »`}`;
    });
  if (!lines.length) return "";
  return `TITRES À PRÉCISION VARIABLE, exception à la règle « intitulés de poste mot pour mot » (ces expériences seulement) : pour chacune, écris le champ role avec l'UN des intitulés listés, mot pour mot, jamais un autre. La base (avant le tiret) ne change JAMAIS : ne la remplace pas par un autre titre (Cheffe de projet, Product Owner, Data Analyst…). Choisis la précision qui sert le mieux l'offre ET que les puces gardées pour ce poste montrent vraiment : une précision qui annoncerait ce que les puces ne disent pas est interdite. Dans le doute, prends l'intitulé par défaut.\n${lines.join("\n")}`;
}
