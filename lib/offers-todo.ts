import { roleTitle, compatibleRoles, companyKey, knownCompany } from "./offer-dups";
import { norm } from "./offers-filter";
import { MAX_GAP_DAYS } from "./app-dups";
import { STATUSES } from "./types";

/**
 * Où se range chaque offre analysée dans « Offres & CV » (logique pure, testée dans tests/offers-todo.test.ts) :
 * - candidature « À postuler » → à traiter ici (le CV reste à faire) ;
 * - candidature envoyée, abandonnée, refusée… → c'est dans Suivi ;
 * - pas de candidature, offre venue de Recommandées et encore à trier → elle ne bouge pas : elle reste dans Recommandées, avec son score ;
 * - pas de candidature, offre écartée → n'apparaît plus ;
 * - pas de candidature, analyse faite à la main (lien ou texte collé) → à décider ici, il n'y a pas d'autre endroit.
 * `statusByOffer` : statut retenu de la candidature de chaque offre (voir pickApplication). `inRecommandees` : offres encore « À trier » dans Recommandées.
 */
export function partitionOffers<T extends { id: string; decision?: string | null }>(offers: T[], statusByOffer: Map<string, string>, inRecommandees: Set<string>) {
  const todo: T[] = [];
  let waiting = 0;
  for (const o of offers) {
    const st = statusByOffer.get(o.id);
    if (st) {
      if (st === "a_postuler") todo.push(o);
      continue;
    }
    if (o.decision === "rejected") continue;
    if (inRecommandees.has(o.id)) { waiting++; continue; }
    todo.push(o);
  }
  return { todo, waiting, elsewhere: offers.length - todo.length - waiting };
}

/** Une ligne de Suivi, avec de quoi la rapprocher d'une offre analysée qui ne lui est pas reliée. */
export type SuiviLine = { offer_id: string | null; status: string; url: string | null; title: string; company: string; location: string | null; applied_at: string | null; created_at: string };
type OfferKey = { id: string; url?: string | null; title?: string | null; company?: string | null; location?: string | null; created_at?: string | null };

const OPEN = ["postule", "entretien", "test", "relance", "offre"];
const rankOf = (status: string) => (OPEN.includes(status) ? 100 : 0) + STATUSES.findIndex((s) => s.id === status);
const locKey = (l: string | null | undefined) => norm(l ?? "").replace(/[^a-z0-9]/g, "");
const time = (iso: string | null | undefined) => (iso && Number.isFinite(Date.parse(iso)) ? Date.parse(iso) : null);

/**
 * Offres analysées qui ne sont reliées à aucune ligne par `offer_id` mais dont la candidature est DÉJÀ PARTIE dans Suivi (cause de l'anomalie du 11 décembre 2026 :
 * « des offres auxquelles j'ai déjà postulé reviennent dans Offres & CV avec leurs stats »). Une ligne ajoutée à la main dans Suivi, créée par un e-mail ou reliée à
 * une autre analyse de la même annonce n'a pas d'`offer_id` : l'offre analysée à côté passait pour « à décider ici ».
 * Rapprochement prudent, sans IA : même adresse (`normalize` : suivi et paramètres retirés), ou même intitulé (sans « H/F ») ET même entreprise CONNUE sans que rien
 * ne les sépare (deux villes différentes, ou plus de 90 jours entre l'analyse et la candidature : annonce republiée = autre candidature). Une entreprise « Non spécifié »
 * ne rapproche jamais deux lignes. Les lignes « À postuler » ne comptent pas (elles se traitent ici, et `offer-dups` signale les doublons).
 * `linked` : statut déjà connu par `offer_id` (ces offres ne sont pas retouchées). Renvoie le statut retenu de chaque offre rapprochée (la plus avancée des lignes).
 */
export function suiviStatusFor(offers: OfferKey[], lines: SuiviLine[], linked: Map<string, string>, normalize: (url: string) => string): Map<string, string> {
  const out = new Map<string, string>();
  const sent = lines.filter((l) => l.status !== "a_postuler");
  if (!sent.length) return out;
  const byUrl = new Map<string, SuiviLine[]>();
  const byTitle = new Map<string, SuiviLine[]>();
  for (const l of sent) {
    const u = l.url ? normalize(l.url).toLowerCase() : "";
    if (u) byUrl.set(u, [...(byUrl.get(u) ?? []), l]);
    const t = roleTitle(l.title ?? "", l.location).key;
    if (t && knownCompany(l.company ?? "")) byTitle.set(t, [...(byTitle.get(t) ?? []), l]);
  }
  for (const o of offers) {
    if (linked.has(o.id)) continue;
    const found = new Set<SuiviLine>();
    const u = o.url ? normalize(o.url).toLowerCase() : "";
    for (const l of (u && byUrl.get(u)) || []) found.add(l);
    const ro = roleTitle(o.title ?? "", o.location);
    const t = ro.key;
    if (t && knownCompany(o.company ?? "")) {
      for (const l of byTitle.get(t) ?? []) {
        if (companyKey(l.company) !== companyKey(o.company ?? "")) continue;
        if (!compatibleRoles(roleTitle(l.title ?? "", l.location), ro)) continue; // lieu ou contrat collé dans l'intitulé qui les oppose : deux offres
        const la = locKey(l.location), lb = locKey(o.location);
        if (la && lb && !la.includes(lb) && !lb.includes(la)) continue; // « Paris » et « Lyon » : deux postes
        const dl = time(l.applied_at) ?? time(l.created_at), dof = time(o.created_at);
        if (dl != null && dof != null && Math.abs(dl - dof) > MAX_GAP_DAYS * 864e5) continue; // annonce republiée
        found.add(l);
      }
    }
    if (!found.size) continue;
    out.set(o.id, [...found].reduce((best, l) => (rankOf(l.status) > rankOf(best) ? l.status : best), [...found][0].status));
  }
  return out;
}
