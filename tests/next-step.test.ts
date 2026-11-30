/** Le bouton « prochaine étape » des cartes de Suivi (lib/next-step.ts) : une seule chose à faire, jamais une règle de plus que celles de l'app. */
import { readFileSync } from "node:fs";
import { nextStep } from "../lib/next-step";
import { followupDue } from "../lib/followup";
import { addDays } from "../lib/format";
import { ok, done } from "./helpers";

const T = "2026-11-30";
const at = (d: number) => `${addDays(d, T)}T10:00:00Z`;
const a = (o: Record<string, unknown>) => ({ id: "x1", status: "postule", offer_id: null, interview_at: null, interview_kind: null, next_action_at: null, last_email_at: null, ...o }) as Parameters<typeof nextStep>[0];

ok("« À postuler » : marquer envoyée", nextStep(a({ status: "a_postuler" }), T)?.kind === "send");
ok("Postulé, Relancé, Offre : rien à faire de plus (aucun bouton)", ["postule", "relance", "offre"].every((s) => nextStep(a({ status: s }), T) === null));
ok("lignes closes (Refusé, Abandonné, plus disponible) : aucun bouton", ["refuse", "abandonne", "expiree"].every((s) => nextStep(a({ status: s }), T) === null));

const late = a({ status: "entretien", interview_at: at(-16), interview_kind: "entretien" });
ok("entretien passé depuis 16 jours, sans nouvelles : rédiger la relance (la règle de l'app dit « dû »)", followupDue(late, T) && nextStep(late, T)?.kind === "followup");
const recent = a({ status: "entretien", interview_at: at(-5), interview_kind: "entretien" });
ok("entretien passé depuis 5 jours : pas encore de relance, et plus rien à préparer", !followupDue(recent, T) && nextStep(recent, T) === null);
ok("un simple contact passé ne lance JAMAIS de relance (règle de Juliana)", nextStep(a({ status: "entretien", interview_at: at(-30), interview_kind: "contact" }), T) === null);
ok("elle a répondu après l'entretien (e-mail reçu) : pas de relance", nextStep(a({ status: "entretien", interview_at: at(-16), interview_kind: "entretien", last_email_at: at(-3) }), T) === null);

const soon = a({ status: "entretien", interview_at: at(2), interview_kind: "entretien", offer_id: "o9" });
ok("entretien à venir avec offre analysée : préparer, sur la page de l'offre", JSON.stringify(nextStep(soon, T)) === JSON.stringify({ kind: "prepare", label: "Préparer l'entretien", href: "/offres/o9#prep" }));
ok("entretien à venir sans offre analysée : préparer, dans le dossier de la ligne", nextStep(a({ status: "entretien", interview_at: at(2), interview_kind: "entretien" }), T)?.href === "/suivi/x1");
ok("épreuve à venir : « Préparer l'épreuve »", nextStep(a({ status: "test", interview_at: at(1), interview_kind: "entretien" }), T)?.label === "Préparer l'épreuve");
ok("un contact téléphonique à venir ne se « prépare » pas comme un entretien", nextStep(a({ status: "entretien", interview_at: at(1), interview_kind: "contact" }), T) === null);
ok("entretien aujourd'hui : encore à préparer", nextStep(a({ status: "entretien", interview_at: at(0), interview_kind: "entretien" }), T)?.kind === "prepare");
ok("entretien ou épreuve SANS date : fixer la date (sans elle aucune relance ne peut venir)", nextStep(a({ status: "entretien" }), T)?.kind === "date" && nextStep(a({ status: "test" }), T)?.href === "/suivi/x1");

// ---------- Écran ----------
{
  const src = readFileSync("components/suivi-board.tsx", "utf8");
  ok("la liste et le tableau utilisent le MÊME bouton (NextStep), plus de règles dispersées", (src.match(/<NextStep /g) ?? []).length >= 2 && /nextStep\(/.test(src));
  ok("une carte du tableau n'imbrique pas un bouton dans un bouton (la carte est un bloc, son titre est le bouton)", !/<button key=\{a\.id\} draggable/.test(src) && /<div key=\{a\.id\} draggable/.test(src));
  ok("le glisser-déposer des cartes est conservé", /onDragStart=\{\(\) => setDragId\(a\.id\)\}/.test(src) && /onDrop=/.test(src));
}

done();
