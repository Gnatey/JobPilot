import { cleanOfferTitle, isSeniorTitle } from "./cv-title";
import { titleKey } from "./offer-dups";
import { isNeverSent } from "./types";

/** Postes tirés des candidatures au plus (le reste de la recherche vient des cibles du profil). */
export const MAX_APPLIED_ROLES = 3;

export type AppliedRow = { title?: string | null; status?: string | null; applied_at?: string | null; updated_at?: string | null; created_at?: string | null };

/** Étapes qui disent qu'un échange a eu lieu : un intitulé qui y mène compte plus qu'un simple envoi. */
const ADVANCED = new Set(["entretien", "test", "relance", "offre"]);
const PLACEHOLDER = new Set(["poste ?", "annonce à analyser"]);
/** Contrats que la recherche écarte de toute façon quand ils ne sont pas cochés : inutile de les chercher. */
const NOT_SEARCHED = /(?<![\p{L}\d])(alternan\p{L}*|apprenti\p{L}*|stage|stagiaire|intern(?:ship)?)(?![\p{L}\d])/iu;

const stamp = (r: AppliedRow) => Date.parse(r.applied_at || r.updated_at || r.created_at || "") || 0;

/**
 * Les postes auxquels la personne a VRAIMENT postulé (12 décembre 2026 : « regarder aussi les offres où chaque profil postule et s'orienter vers ça »).
 * Une candidature compte quand elle est partie (tout sauf « À postuler » ; une offre abandonnée ou disparue sans envoi n'en est pas une, `isNeverSent`).
 * Les intitulés sont nettoyés comme ceux des CV (`cleanOfferTitle` : sans « H/F », lieu ou nom de site), regroupés par intitulé comparable (`titleKey`) ; classés par
 * nombre de candidatures, un intitulé qui a mené à un échange (entretien, test, relance, offre) valant deux de plus, puis par date. Ne sont jamais proposés : un intitulé
 * de niveau senior (le profil est junior), un stage ou une alternance, un repère de ligne (« Annonce à analyser », « Poste ? »).
 * Logique pure, sans IA ni réseau (`tests/search-no-role.test.ts`).
 */
export function appliedRoles(rows: AppliedRow[] | null | undefined, max = MAX_APPLIED_ROLES): string[] {
  const groups = new Map<string, { title: string; score: number; last: number }>();
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || typeof r !== "object" || typeof r.title !== "string") continue;
    const status = String(r.status ?? "");
    if (!status || status === "a_postuler" || isNeverSent({ status, applied_at: r.applied_at })) continue;
    if (PLACEHOLDER.has(r.title.trim().toLowerCase())) continue;
    const title = cleanOfferTitle(r.title);
    if (!title || isSeniorTitle(title) || NOT_SEARCHED.test(title)) continue;
    const key = titleKey(title);
    if (!key) continue;
    const at = stamp(r);
    const g = groups.get(key) ?? { title, score: 0, last: -1 };
    g.score += 1 + (ADVANCED.has(status) ? 2 : 0);
    if (at >= g.last) { g.last = at; g.title = title; } // l'écriture la plus récente de l'intitulé
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => b.score - a.score || b.last - a.last || a.title.localeCompare(b.title)).slice(0, Math.max(0, max)).map((g) => g.title);
}
