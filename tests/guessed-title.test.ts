// Poste deviné d'après l'adresse (17 décembre 2026) : un site de carrières sert toutes ses offres sur la même page « …/carrieres-offre?ref=… » ; la ligne de Suivi prenait
// « Carrieres offre » comme poste, ne le remplaçait JAMAIS après l'analyse (ce n'était ni vide ni un repère), et « Voir les doublons » regroupait six offres distinctes.
// Cas de Juliana : six lignes « Carrieres offre » / INGENIANCE à 71, 82, 66, 55, 66 et 77 %, alors que leurs CV avaient les bons postes.
import { readFileSync } from "node:fs";
import { fakeSupabase } from "./fake-supabase";
import { fillPatch, fillLineFromOffer, healLines } from "../lib/line-fill-db";
import { UNTITLED, looksGuessed, planKeep, titleFromUrl } from "../lib/offer-keep";
import { findAppDuplicates, type DupLine } from "../lib/app-dups";
import { findDuplicates, isGenericTitle, roleTitle, type DupItem } from "../lib/offer-dups";
import { ok, done } from "./helpers";

const read = (f: string) => readFileSync(f, "utf8");
const U = "user-1";
const url = (n: number | string) => `https://www.exemple-esn.fr/carrieres-offre?ref=${n}`;

// ---------- le titre n'est plus deviné quand l'adresse ne dit que la page
ok("« carrieres-offre » n'est pas un poste", titleFromUrl(url(12)) === "");
ok("« offre-emploi » non plus", titleFromUrl("https://exemple.fr/offre-emploi/") === "");
ok("« careers / job-offer » non plus", titleFromUrl("https://exemple.fr/careers/job-offer") === "");
ok("un vrai poste dans l'adresse est toujours deviné", titleFromUrl("https://www.welcometothejungle.com/fr/companies/hublo/jobs/junior-data-engineer_paris") === "Junior data engineer paris");
ok("un poste précédé d'un mot de page reste deviné", titleFromUrl("https://exemple.fr/carrieres/business-analyst-confirme") === "Business analyst confirme");
{
  const r = planKeep({ url: url(12) });
  ok("« Garder » avec cette adresse : le repère « Annonce à analyser », pas un titre deviné", r.ok && r.plan.title === UNTITLED && !r.plan.titleGuessed, JSON.stringify(r));
}

// ---------- reconnaître un titre deviné
ok("« Carrieres offre » est le titre qu'on avait deviné d'après cette adresse", looksGuessed("Carrieres offre", url(12)));
ok("la casse ne compte pas", looksGuessed("carrieres OFFRE", url(12)));
ok("un autre titre n'est pas un titre deviné", !looksGuessed("Business Analyst", url(12)));
ok("sans adresse ou sans titre : non", !looksGuessed("Carrieres offre", null) && !looksGuessed("", url(12)) && !looksGuessed(null, url(12)));
ok("un numéro dans l'adresse ne devine rien", !looksGuessed("82945204", "https://www.hellowork.com/fr-fr/emplois/82945204.html"));

// ---------- intitulés génériques
ok("« Offre d'emploi », « Poste ? », « Annonce à analyser » sont génériques", isGenericTitle("Offre d'emploi") && isGenericTitle("Poste ?") && isGenericTitle(UNTITLED) && isGenericTitle("Carrieres offre"));
ok("un vrai intitulé ne l'est pas", !isGenericTitle("Data Analyst") && !isGenericTitle("Chargé de recrutement") && !isGenericTitle("Responsable des offres de financement") && !isGenericTitle(""));
ok("un intitulé générique n'a pas de clé de rapprochement", roleTitle("Carrieres offre").key === "" && roleTitle("Offre d'emploi").key === "" && roleTitle("Data Analyst").key !== "");

// ---------- la ligne reprend le poste de l'offre
const offer = { title: "Business Analyst", company: "INGENIANCE", location: "Paris", contract: "CDI" };
{
  const p = fillPatch({ title: "Carrieres offre", company: "INGENIANCE", location: "Paris", contract: "CDI", url: url(1) }, offer);
  ok("un poste deviné est remplacé par celui de l'offre", p.title === "Business Analyst", JSON.stringify(p));
}
ok("un poste écrit par la personne reste", fillPatch({ title: "Mon intitulé", company: "INGENIANCE", url: url(1) }, offer).title === undefined);
ok("sans adresse sur la ligne, « Carrieres offre » reste (rien ne prouve que c'est une devinette)", fillPatch({ title: "Carrieres offre", company: "INGENIANCE" }, offer).title === undefined);
ok("si l'offre a le même titre, rien à écrire", fillPatch({ title: "Business Analyst", company: "INGENIANCE", url: "https://exemple.fr/business-analyst" }, offer).title === undefined);
ok("une offre sans poste ne vide pas la ligne", fillPatch({ title: "Carrieres offre", url: url(1) }, { ...offer, title: "" }).title === undefined);

{
  const db = fakeSupabase({
    offers: [{ id: "o1", ...offer }],
    applications: [{ id: "a1", user_id: U, offer_id: null, title: "Carrieres offre", company: "INGENIANCE", location: null, contract: null, url: url(1), score: null }],
  });
  const changed = await fillLineFromOffer(db.sb, "a1", "o1");
  ok("à l'analyse, la ligne prend le poste de l'offre", db.tables.applications[0].title === "Business Analyst" && changed.includes("title"), JSON.stringify(db.tables.applications[0]));
}

// ---------- réparation des six lignes déjà analysées
{
  const titles = ["Business Analyst", "Chef de projet SI", "Data Analyst", "Consultant BI", "Product Owner", "Analytics Engineer"];
  const offers = titles.map((t, i) => ({ id: `o${i + 1}`, title: t, company: "INGENIANCE", location: "Paris", contract: "CDI" }));
  const lines = titles.map((_, i) => ({
    id: `a${i + 1}`, user_id: U, offer_id: `o${i + 1}`, title: "Carrieres offre", company: "INGENIANCE", location: null, contract: null,
    url: url(i + 1), score: [71, 82, 66, 55, 66, 77][i], status: "postule", created_at: `2026-12-1${i}T10:00:00Z`,
  }));
  const db = fakeSupabase({
    offers,
    applications: [
      ...lines,
      { id: "b1", user_id: U, offer_id: "o1", title: "Mon titre à moi", company: "INGENIANCE", location: null, contract: null, url: url(9), score: 60, status: "postule", created_at: "2026-12-16T10:00:00Z" },
      { id: "c1", user_id: "autre", offer_id: "o1", title: "Carrieres offre", company: "INGENIANCE", location: null, contract: null, url: url(1), score: 60, status: "postule", created_at: "2026-12-16T11:00:00Z" },
      { id: "d1", user_id: U, offer_id: null, title: "Carrieres offre", company: "INGENIANCE", location: null, contract: null, url: url(8), score: null, status: "a_postuler", created_at: "2026-12-16T12:00:00Z" },
    ],
  });
  const n = await healLines(db.sb, U);
  const by = (id: string) => db.tables.applications.find((r) => r.id === id)!;
  ok("healLines : les six lignes prennent chacune le poste de leur offre", n === 6 && titles.every((t, i) => by(`a${i + 1}`).title === t), `n=${n} ${db.tables.applications.map((r) => r.title).join(" | ")}`);
  ok("healLines : les scores et statuts ne bougent pas", by("a1").score === 71 && by("a6").score === 77 && by("a3").status === "postule");
  ok("healLines : un titre écrit par la personne reste", by("b1").title === "Mon titre à moi");
  ok("healLines : les lignes d'une autre personne ne sont jamais touchées", by("c1").title === "Carrieres offre");
  ok("healLines : une ligne sans offre analysée n'est pas touchée", by("d1").title === "Carrieres offre");
  ok("healLines : un 2e passage ne change plus rien", (await healLines(db.sb, U)) === 0);
}

// ---------- « Voir les doublons » : six offres distinctes ne sont pas un groupe
const line = (i: number, o: Partial<DupLine> = {}): DupLine => ({
  id: `a${i}`, offer_id: `o${i}`, title: "Carrieres offre", company: "INGENIANCE", location: null, status: "postule", score: 70, applied_at: "2026-12-16T09:00:00Z",
  contact: null, salary: null, notes: null, last_email_at: null, created_at: `2026-12-16T0${i}:00:00Z`, ...o,
});
ok("Suivi : six lignes « Carrieres offre » d'offres distinctes ne sont pas des doublons", findAppDuplicates([1, 2, 3, 4, 5, 6].map((i) => line(i))).length === 0);
ok("Suivi : la même offre analysée reste un doublon, quel que soit le titre", findAppDuplicates([line(1, { offer_id: "same" }), line(2, { offer_id: "same" })]).length === 1);
ok("Suivi : deux vrais intitulés identiques chez la même entreprise le restent", findAppDuplicates([line(1, { title: "Business Analyst" }), line(2, { title: "Business Analyst" })]).length === 1);

const item = (i: number, title: string): DupItem => ({ key: `k${i}`, kind: "offer", title, href: `/offres/${i}`, ad: null, score: 70, at: `2026-12-1${i}T00:00:00Z`, cv: 0, company: "INGENIANCE" });
ok("Offres & CV : des lignes « Carrieres offre » ne sont pas des doublons", findDuplicates([1, 2, 3].map((i) => item(i, "Carrieres offre"))).length === 0);
ok("Offres & CV : de vrais intitulés identiques le restent", findDuplicates([item(1, "Business Analyst"), item(2, "Business Analyst")]).length === 1);

// ---------- clic droit « Ouvrir dans un nouvel onglet » : de vrais liens
{
  const board = read("components/suivi-board.tsx");
  ok("Suivi : la carte du tableau est un lien vers le dossier", /<Link key=\{a\.id\} href=\{`\/suivi\/\$\{a\.id\}`\} prefetch=\{false\} draggable/.test(board));
  ok("Suivi : la ligne de la liste est un lien vers le dossier", /<Link href=\{`\/suivi\/\$\{a\.id\}`\} prefetch=\{false\} className="min-w-0 flex-1 basis-48 text-left">/.test(board));
  ok("Suivi : plus d'ouverture par un bouton et router.push", !/openApp/.test(board) && !/onClick=\{onOpen\}/.test(board));
  ok("Suivi : les liens ne préchargent pas chaque dossier (comme l'ancien clic : une page à la demande)", (board.match(/prefetch=\{false\}/g) ?? []).length === 2);
  ok("Suivi : déposer une carte n'ouvre pas son adresse (Firefox) : preventDefault au dépôt", /onDrop=\{\(e\) => \{ e\.preventDefault\(\);/.test(board));
  ok("le calendrier et les doublons ouvrent aussi par un lien", /<Link href=\{`\/suivi\/\$\{e\.app\.id\}`\} prefetch=\{false\}/.test(read("components/suivi-calendar.tsx")) && /<Link href=\{`\/suivi\/\$\{l\.id\}`\} prefetch=\{false\}/.test(read("components/suivi-dups.tsx")));
}

done();
