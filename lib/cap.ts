/**
 * Le « cap » de l'accueil : la seule chose à faire en premier, avec de quoi la faire SUR PLACE (refonte du 30 novembre 2026).
 * Priorité inchangée : entretien à préparer, puis relance après entretien, puis candidature à envoyer, puis offres à trier, sinon rien d'urgent.
 * Logique pure (tests/cap.test.ts) : la page serveur la calcule, `components/cap-card.tsx` l'affiche et agit.
 */
import { ago, dateOf, dayDiff, fmtDateTime, plural, today, until } from "./format";
import type { Application } from "./types";

export type CapReco = { id: string; title: string | null; company: string | null; location: string | null; source: string | null; url: string | null; score: number; matched: string[]; ai?: boolean };

/** Le talon du billet : un grand repère (« J-2 », « J+16 », « Prêt ») et sa légende. */
export type Stub = { big: string; small: string };

export type CapData =
  | { kind: "interview"; headline: string; id: string; company: string; title: string; test: boolean; whenText: string | null; stub: Stub; href: string; others: number }
  | { kind: "relance"; headline: string; id: string; company: string; title: string; test: boolean; contact: string | null; since: string; stub: Stub; others: number }
  | { kind: "send"; headline: string; id: string; company: string; title: string; hasCv: boolean; stub: Stub; href: string; others: number }
  | { kind: "triage"; headline: string; recos: CapReco[]; total: number }
  | { kind: "empty"; headline: string };

export type CapInput = {
  upcoming: Application[];            // entretiens et épreuves à venir (ou sans date), le plus proche d'abord
  due: Application[];                 // relances dues, la plus ancienne d'abord
  toSend: Application[];              // candidatures « À postuler »
  recos: CapReco[];                   // offres à trier, la meilleure d'abord
  toSort: number;                     // nombre total d'offres à trier (peut dépasser la liste chargée)
  hasCv: (a: Application) => boolean;
  cvLink: (a: Application, hasCv: boolean) => string;
};

/** Offres montrées une à une dans la carte (les autres restent dans « À trier ») */
export const CAP_RECOS = 5;

/** « J-2 » avant la date, « Auj. » le jour même, « J+3 » après. */
export const dayMark = (days: number) => (days > 0 ? `J-${days}` : days === 0 ? "Auj." : `J+${-days}`);

export function pickCap(i: CapInput): { cap: CapData; rest: string[] } {
  const iv = i.upcoming[0];
  const first = i.due[0];
  const send = i.toSend[0];
  let cap: CapData;
  if (iv) {
    cap = {
      kind: "interview", id: iv.id, company: iv.company, title: iv.title, test: iv.status === "test", whenText: iv.interview_at ? fmtDateTime(iv.interview_at) : null, others: i.upcoming.length - 1,
      stub: { big: iv.interview_at ? dayMark(dayDiff(today(), dateOf(iv.interview_at))) : "À fixer", small: iv.status === "test" ? "épreuve" : "entretien" },
      headline: iv.interview_at ? `${iv.status === "test" ? "Test" : "Entretien"} chez ${iv.company} ${until(dateOf(iv.interview_at))}.` : `Prépare ton entretien chez ${iv.company}.`,
      href: iv.offer_id ? `/offres/${iv.offer_id}#prep` : `/suivi/${iv.id}`,
    };
  } else if (first) {
    cap = {
      kind: "relance", id: first.id, company: first.company, title: first.title, test: first.status === "test", contact: first.contact, others: i.due.length - 1,
      since: first.interview_at ? ago(dateOf(first.interview_at)) : "",
      stub: { big: first.interview_at ? dayMark(dayDiff(today(), dateOf(first.interview_at))) : "—", small: "sans nouvelles" },
      headline: `${plural(i.due.length, "entretien sans nouvelles", "entretiens sans nouvelles")} : ${i.due.length > 1 ? "des relances sont prêtes à partir" : "une relance est prête à partir"}.`,
    };
  } else if (send) {
    const has = i.hasCv(send);
    cap = {
      kind: "send", id: send.id, company: send.company, title: send.title, hasCv: has, href: i.cvLink(send, has), others: i.toSend.length - 1, stub: { big: has ? "Prêt" : "À faire", small: "le CV" },
      headline: has ? `Ta candidature chez ${send.company} n'attend que son envoi.` : `Prépare le CV pour ${send.company}.`,
    };
  } else if (i.toSort > 0 && i.recos.length > 0) {
    cap = { kind: "triage", total: i.toSort, recos: i.recos.slice(0, CAP_RECOS), headline: `${plural(i.toSort, "nouvelle offre attend", "nouvelles offres attendent")} ton avis.` };
  } else {
    cap = { kind: "empty", headline: "Rien d'urgent. Colle une offre ou lance une recherche." };
  }
  const rest = [
    iv && i.due.length ? plural(i.due.length, "relance", "relances") : null,
    (iv || i.due.length) && i.toSend.length ? `${plural(i.toSend.length, "candidature", "candidatures")} à envoyer` : null,
    (iv || i.due.length || i.toSend.length) && i.toSort ? `${plural(i.toSort, "offre", "offres")} à trier` : null,
  ].filter(Boolean) as string[];
  return { cap, rest };
}
