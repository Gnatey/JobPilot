// Ligne de Suivi venue d'une annonce collée : poste, entreprise, lieu et contrat lus par l'IA sont recopiés sur la ligne (2 décembre 2026).
// Cas de Juliana : « Annonce à analyser » / « Entreprise ? » avec 84 % après l'analyse.
import { readFileSync } from "node:fs";
import { fakeSupabase } from "./fake-supabase";
import { fillPatch, fillLineFromOffer, healLines } from "../lib/line-fill-db";
import { linePatch } from "../lib/offer-fiche";
import { UNTITLED } from "../lib/offer-keep";
import { ok, done } from "./helpers";

const read = (f: string) => readFileSync(f, "utf8");
const U = "user-1";
const offer = { title: "Chargé de projet data", company: "RBEP", location: "Paris", contract: "CDI" };

// ---------- logique pure
ok("le repère « Annonce à analyser » du code et celui de la fiche sont le même texte", linePatch({}, { title: "X" }, { title: UNTITLED }).title === "X");
{
  const p = fillPatch({ title: UNTITLED, company: "Entreprise ?", location: "", contract: null }, offer);
  ok("les repères et le vide sont remplacés par la fiche", p.title === offer.title && p.company === "RBEP" && p.location === "Paris" && p.contract === "CDI", JSON.stringify(p));
}
{
  const p = fillPatch({ title: "Mon intitulé à moi", company: "Entreprise ?", location: "Lyon", contract: "CDD" }, offer);
  ok("ce que la personne a écrit sur la ligne reste (poste, lieu, contrat)", p.title === undefined && p.location === undefined && p.contract === undefined && p.company === "RBEP", JSON.stringify(p));
}
ok("une entreprise inconnue (« Non spécifié ») n'est pas recopiée sur « Entreprise ? »", fillPatch({ title: "A", company: "Entreprise ?" }, { ...offer, company: "Non spécifié" }).company === undefined);
ok("une offre qui n'a rien de plus que la ligne ne change rien", Object.keys(fillPatch({ title: "Chargé de projet data", company: "RBEP", location: "Paris", contract: "CDI" }, offer)).length === 0);
ok("un poste d'offre qui est lui-même le repère n'est pas recopié", fillPatch({ title: "Poste ?", company: "RBEP" }, { ...offer, title: UNTITLED }).title === undefined);

// ---------- à l'analyse
{
  const db = fakeSupabase({
    offers: [{ id: "o1", ...offer }],
    applications: [{ id: "a1", user_id: U, offer_id: null, title: UNTITLED, company: "Entreprise ?", location: null, contract: null, score: null }],
  });
  const changed = await fillLineFromOffer(db.sb, "a1", "o1");
  const a = db.tables.applications[0];
  ok("fillLineFromOffer : la ligne prend poste, entreprise, lieu, contrat", a.title === offer.title && a.company === "RBEP" && a.location === "Paris" && a.contract === "CDI" && changed.length === 4, JSON.stringify(a));
  ok("fillLineFromOffer : une 2e fois, rien à changer", (await fillLineFromOffer(db.sb, "a1", "o1")).length === 0);
  ok("fillLineFromOffer : ligne ou offre introuvable = rien, sans erreur", (await fillLineFromOffer(db.sb, "zz", "o1")).length === 0 && (await fillLineFromOffer(db.sb, "a1", "zz")).length === 0);
}

// ---------- réparation des lignes déjà dans ce cas
{
  const db = fakeSupabase({
    offers: [{ id: "o1", ...offer }, { id: "o2", title: "Product Owner", company: "Non spécifié", location: "Lyon", contract: null }],
    applications: [
      { id: "a1", user_id: U, offer_id: "o1", title: UNTITLED, company: "Entreprise ?", location: null, contract: null, score: 84 },
      { id: "a2", user_id: U, offer_id: "o2", title: UNTITLED, company: "Entreprise ?", location: null, contract: null, score: 78 },
      { id: "a3", user_id: U, offer_id: null, title: UNTITLED, company: "Entreprise ?", location: null, contract: null, score: 85 }, // jamais analysée : rien à recopier
      { id: "a4", user_id: U, offer_id: "o1", title: "Mon titre", company: "Acme", location: "Nice", contract: "CDI", score: 70 }, // déjà renseignée : intacte
      { id: "a5", user_id: "autre", offer_id: "o1", title: UNTITLED, company: "Entreprise ?", location: null, contract: null, score: 60 }, // quelqu'un d'autre
    ],
  });
  const n = await healLines(db.sb, U);
  const by = (id: string) => db.tables.applications.find((r) => r.id === id)!;
  ok("healLines : les lignes analysées prennent le poste et l'entreprise de leur offre", by("a1").title === offer.title && by("a1").company === "RBEP" && n === 2, `n=${n} ${JSON.stringify(by("a1"))}`);
  ok("healLines : entreprise inconnue = seul le poste est réparé", by("a2").title === "Product Owner" && by("a2").company === "Entreprise ?");
  ok("healLines : une ligne sans offre analysée n'est pas touchée", by("a3").title === UNTITLED && by("a3").company === "Entreprise ?");
  ok("healLines : une ligne déjà renseignée est intacte", by("a4").title === "Mon titre" && by("a4").company === "Acme" && by("a4").location === "Nice");
  ok("healLines : les lignes d'une autre personne ne sont jamais touchées", by("a5").title === UNTITLED && by("a5").company === "Entreprise ?");
  ok("healLines : le score n'est pas modifié", by("a1").score === 84 && by("a2").score === 78);
  ok("healLines : un 2e passage ne change plus rien (hors a2, entreprise toujours inconnue)", (await healLines(db.sb, U)) === 0);
}

// ---------- câblage
ok("l'analyse d'une ligne (app_id) recopie poste et entreprise sur la ligne", /fillLineFromOffer\(supabase, body\.app_id, offerId\)/.test(read("app/api/offers/analyze/route.ts")));
ok("Suivi, la tâche du matin et « Tout synchroniser » réparent les lignes restées en repère",
  /healLines\(supabase, user\.id\)/.test(read("app/suivi/page.tsx")) && /healLines\(admin, user_id\)/.test(read("app/api/cron/daily/route.ts")) && /healLines\(supabase, user\.id\)/.test(read("app/api/gmail/sync/route.ts")));

done();
