/**
 * LA prochaine chose à faire pour une candidature de Suivi, en un seul bouton (refonte du 30 novembre 2026 : « l'appli est pour les flemmards »).
 * Logique pure, testée par tests/next-step.test.ts ; ne lit rien, n'écrit rien. Mêmes règles que le reste de l'app, jamais une règle de plus :
 * - « À postuler » : marquer envoyée ;
 * - relance due (`followupDue`, seulement APRÈS un entretien ou une épreuve, jamais pour un simple contact) : rédiger la relance ;
 * - entretien ou épreuve à venir : préparer (la page de l'offre, ou le dossier si la ligne n'a pas d'offre analysée) ;
 * - entretien ou épreuve SANS date : fixer la date (sans elle, aucune relance ne peut être proposée) ;
 * - tout le reste (Postulé, Relancé, Offre, lignes closes) : aucun bouton, il n'y a rien à faire de plus.
 */
import { followupDue, isFollowupStatus } from "./followup";
import { dateOf, today as todayOf } from "./format";
import { canonicalStatus, type Application } from "./types";

export type NextStep = { kind: "send" | "followup" | "prepare" | "date"; label: string; href?: string };

type A = Pick<Application, "id" | "status" | "offer_id" | "interview_at" | "interview_kind" | "next_action_at" | "last_email_at">;

export function nextStep(a: A, t: string = todayOf()): NextStep | null {
  const status = canonicalStatus(a.status);
  if (status === "a_postuler") return { kind: "send", label: "Envoyée" };
  if (followupDue(a, t)) return { kind: "followup", label: "Rédiger la relance" };
  if (!isFollowupStatus(status)) return null;
  const dossier = `/suivi/${a.id}`;
  if (!a.interview_at) return { kind: "date", label: "Fixer la date", href: dossier };
  if (dateOf(a.interview_at) >= t && a.interview_kind !== "contact") {
    return { kind: "prepare", label: status === "test" ? "Préparer l'épreuve" : "Préparer l'entretien", href: a.offer_id ? `/offres/${a.offer_id}#prep` : dossier };
  }
  return null;
}
