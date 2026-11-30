/** Le cap de l'accueil (lib/cap.ts) : la priorité ne change pas (entretien, relance, envoi, tri, rien) et la carte a de quoi agir sur place. */
import { readFileSync } from "node:fs";
import { pickCap, CAP_RECOS, type CapReco } from "../lib/cap";
import { addDays } from "../lib/format";
import type { Application } from "../lib/types";
import { ok, done } from "./helpers";

const app = (o: Partial<Application>): Application => ({ id: "a", offer_id: null, company: "Acme", title: "Data Analyst", url: null, location: null, contract: null, status: "a_postuler", channel: null, cv_variant: null, score: null, applied_at: null, next_action_at: null, contact: null, salary: null, notes: null, last_email_at: null, created_at: "", updated_at: "", ...o });
const reco = (n: number): CapReco => ({ id: `r${n}`, title: `Offre ${n}`, company: "X", location: "Paris", source: "WTTJ", url: null, score: 80 - n, matched: ["sql"], ai: false });
const base = { upcoming: [], due: [], toSend: [], recos: [], toSort: 0, hasCv: () => false, cvLink: (a: Application, h: boolean) => `/cv/${a.id}/${h}` };
const soon = new Date(Date.now() + 2 * 864e5).toISOString();

const iv = app({ id: "iv", company: "Crédit du Nord", status: "entretien", interview_at: soon, offer_id: "o9" });
const rel = app({ id: "re", company: "Hexagone", status: "entretien", interview_at: new Date(Date.now() - 16 * 864e5).toISOString(), contact: "rh@x.fr" });
const snd = app({ id: "sn", company: "Verte" });
const recos = Array.from({ length: 9 }, (_, n) => reco(n));

let r = pickCap({ ...base, upcoming: [iv], due: [rel], toSend: [snd], recos, toSort: 9 });
ok("un entretien à venir passe avant tout", r.cap.kind === "interview" && r.cap.id === "iv" && /Entretien chez Crédit du Nord dans 2 j/.test(r.cap.headline) && r.cap.kind === "interview" && r.cap.href === "/offres/o9#prep");
ok("le talon de l'entretien : J-2, la date et l'heure en clair", r.cap.kind === "interview" && r.cap.stub.big === "J-2" && r.cap.stub.small === "entretien" && !!r.cap.whenText);
ok("« Ensuite » dit le reste, dans l'ordre", r.rest.join(" | ") === "1 relance | 1 candidature à envoyer | 9 offres à trier");
r = pickCap({ ...base, due: [rel, app({ id: "r2" })], toSend: [snd], recos, toSort: 9 });
ok("sans entretien : la relance d'abord, avec le nombre des autres", r.cap.kind === "relance" && r.cap.id === "re" && r.cap.others === 1 && /2 entretiens sans nouvelles : des relances sont prêtes/.test(r.cap.headline));
ok("le talon de la relance compte les jours depuis l'entretien (J+16)", r.cap.kind === "relance" && r.cap.stub.big === "J+16");
ok("la relance porte le contact et l'ancienneté de l'entretien", r.cap.kind === "relance" && r.cap.contact === "rh@x.fr" && /sem\./.test(r.cap.since));
r = pickCap({ ...base, toSend: [snd, app({ id: "s2" })], recos, toSort: 9, hasCv: (a) => a.id === "sn" });
ok("puis l'envoi : CV prêt = « n'attend que son envoi », avec le lien du CV", r.cap.kind === "send" && r.cap.hasCv && /n'attend que son envoi/.test(r.cap.headline) && r.cap.href === "/cv/sn/true" && r.cap.others === 1);
ok("talon du CV prêt", r.cap.kind === "send" && r.cap.stub.big === "Prêt");
r = pickCap({ ...base, toSend: [snd] });
ok("sans CV : « Prépare le CV » et le lien qui le crée", r.cap.kind === "send" && r.cap.stub.big === "À faire" && !r.cap.hasCv && /Prépare le CV pour Verte/.test(r.cap.headline) && r.cap.href === "/cv/sn/false");
r = pickCap({ ...base, recos, toSort: 40 });
ok(`puis le tri : ${CAP_RECOS} offres dans la carte, le total exact dans le titre`, r.cap.kind === "triage" && r.cap.recos.length === CAP_RECOS && r.cap.total === 40 && /40 nouvelles offres attendent ton avis/.test(r.cap.headline) && r.rest.length === 0);
r = pickCap({ ...base, recos: [reco(1)], toSort: 1 });
ok("une seule offre : singulier", r.cap.kind === "triage" && /1 nouvelle offre attend/.test(r.cap.headline));
r = pickCap(base);
ok("sinon rien d'urgent", r.cap.kind === "empty" && /Rien d'urgent/.test(r.cap.headline));
r = pickCap({ ...base, upcoming: [app({ id: "x", company: "Sans Date", status: "test", interview_at: null })] });
ok("un test sans date : « Prépare ton entretien »", r.cap.kind === "interview" && r.cap.test && /Prépare ton entretien chez Sans Date/.test(r.cap.headline) && r.cap.href === "/suivi/x");
ok("addDays sert encore (la date du jour est celle du fuseau de l'appli)", typeof addDays(1) === "string");

const page = readFileSync("app/page.tsx", "utf8");
ok("l'accueil passe par pickCap et la carte, sans recalculer la priorité", /pickCap\(/.test(page) && /<CapCard cap=\{cap\}/.test(page) && !/const cap: Cap =/.test(page));
done();
