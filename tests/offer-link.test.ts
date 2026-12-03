// Remplacer le lien d'une offre à la main (lib/offer-link.ts, lib/offer-link-db.ts, route /link, source « link » de la réanalyse) : sans réseau ni IA.
import { readFileSync } from "node:fs";
import { ok, done } from "./helpers";
import { fakeSupabase } from "./fake-supabase";
import { readOfferLink, sameLink } from "../lib/offer-link";
import { saveLink } from "../lib/offer-link-db";

const read = (p: string) => readFileSync(p, "utf8"); // les tests tournent depuis la racine du dépôt
const url = (raw: unknown) => { const r = readOfferLink(raw); return r.ok ? r.url : null; };
const err = (raw: unknown) => { const r = readOfferLink(raw); return r.ok ? "" : r.error; };

/* ---------- Lecture du lien collé ---------- */
ok("lien : une adresse https est gardée", url("https://www.entreprise.fr/emploi/chef-de-projet-12") === "https://www.entreprise.fr/emploi/chef-de-projet-12");
ok("lien : sans « https:// », il est ajouté", url("www.entreprise.fr/emploi/12") === "https://www.entreprise.fr/emploi/12" && url("entreprise.fr/carrieres") === "https://entreprise.fr/carrieres");
ok("lien : chevrons, guillemets, espaces et point final d'un copier-coller sont retirés", url("  <https://www.entreprise.fr/emploi/12>.  ") === "https://www.entreprise.fr/emploi/12" && url("« https://entreprise.fr/emploi/12 »") === "https://entreprise.fr/emploi/12");
ok("lien : les paramètres de suivi sont retirés", url("https://www.entreprise.fr/emploi/12?utm_source=newsletter&utm_medium=email&poste=7") === "https://www.entreprise.fr/emploi/12?poste=7");
ok("lien : une annonce LinkedIn prend son adresse canonique", url("https://www.linkedin.com/jobs/view/4012345678/?trackingId=abc&refId=xyz") === "https://www.linkedin.com/jobs/view/4012345678/");
ok("lien : vide ou pas du texte → demande de coller le lien", err("   ") !== "" && err(null) !== "" && err(42) !== "" && err(undefined) !== "");
ok("lien : deux adresses collées ensemble sont refusées", /Une seule adresse/.test(err("https://a.fr/x https://b.fr/y")));
ok("lien : javascript:, data:, mailto: et ftp: sont refusés", ["javascript:alert(1)", "data:text/html,<b>x</b>", "mailto:rh@entreprise.fr", "ftp://entreprise.fr/emploi"].every((v) => err(v) !== ""));
ok("lien : des identifiants dans l'adresse sont refusés", /identifiant/.test(err("https://marie:secret@entreprise.fr/emploi")));
ok("lien : un nom de site sans point est refusé", /incomplet/.test(err("https://intranet/emploi")) && err("https://localhost/emploi") !== "");
ok("lien : un lien de connexion d'e-mail (jeton) n'est jamais gardé", /jeton de connexion/.test(err("https://mon-site.fr/magic-authentication?magic-token=abc123&next-page=/annonce?id=9")));
ok("lien : coupé à 2 000 signes", (url("https://entreprise.fr/emploi?q=" + "a".repeat(3000)) ?? "").length <= 2000);
ok("lien : deux écritures de la même page sont reconnues", sameLink("https://entreprise.fr/emploi/12/", "https://entreprise.fr/emploi/12?utm_source=x") && !sameLink("https://entreprise.fr/emploi/12", "https://entreprise.fr/emploi/13") && !sameLink(null, "https://entreprise.fr/emploi/12"));

/* ---------- Base (fausse base) ---------- */
const OLD = "https://fr.indeed.com/viewjob?jk=abc123";
const NEW = "https://www.entreprise.fr/emploi/chef-de-projet-12";
const seed = () => ({
  offers: [{ id: "o1", user_id: "u", url: OLD, title: "Chef de projet IT" }, { id: "o2", user_id: "u", url: "https://autre.fr/emploi/1", title: "Autre" }],
  applications: [
    { id: "a1", offer_id: "o1", url: OLD }, // la ligne reprenait le lien de l'offre
    { id: "a2", offer_id: "o1", url: null }, // ligne sans lien
    { id: "a3", offer_id: "o2", url: "https://autre.fr/emploi/1" }, // une autre offre : intacte
  ],
  recommendations: [
    { id: "r1", offer_id: "o1", url: OLD }, // la recommandation d'où vient l'offre
    { id: "r2", offer_id: "o2", url: "https://autre.fr/emploi/1" },
    { id: "r3", offer_id: null, url: OLD }, // une recommandation sans offre liée n'est pas touchée
  ],
});
{
  const { sb, tables } = fakeSupabase(seed());
  const r = await saveLink(sb, "o1", `  ${NEW}?utm_source=mail `);
  ok("base : l'offre prend la nouvelle adresse (nettoyée)", tables.offers[0].url === NEW && r.url === NEW && r.changed === true);
  ok("base : ses lignes d'Offres & CV / Suivi la prennent aussi, même sans lien avant", tables.applications[0].url === NEW && tables.applications[1].url === NEW);
  ok("base : sa recommandation d'origine la prend", tables.recommendations[0].url === NEW);
  ok("base : une autre offre, ses lignes et sa recommandation ne bougent pas", tables.offers[1].url === "https://autre.fr/emploi/1" && tables.applications[2].url === "https://autre.fr/emploi/1" && tables.recommendations[1].url === "https://autre.fr/emploi/1");
  ok("base : une recommandation sans offre liée n'est pas touchée", tables.recommendations[2].url === OLD);
  ok("base : le compte des lignes mises à jour est donné (2 lignes + 1 recommandation)", r.lines === 3);
  const again = await saveLink(sb, "o1", NEW);
  ok("base : rejouable, rien de plus n'est écrit", again.changed === false && again.lines === 0 && again.url === NEW);
}
{
  // Un échec en cours de route (lignes pas à jour alors que l'offre l'est) se rattrape en enregistrant de nouveau
  const s = seed();
  s.offers[0].url = NEW;
  const { sb, tables } = fakeSupabase(s);
  const r = await saveLink(sb, "o1", NEW);
  ok("base : offre déjà à jour, les lignes en retard sont rattrapées", r.changed === false && tables.applications[0].url === NEW && tables.recommendations[0].url === NEW && r.lines === 3);
}
{
  const { sb, tables } = fakeSupabase(seed());
  let code = 0;
  try { await saveLink(sb, "inconnue", NEW); } catch (e) { code = (e as { status?: number }).status ?? -1; }
  ok("base : une offre inconnue répond 404", code === 404);
  code = 0;
  let msg = "";
  try { await saveLink(sb, "o1", "javascript:alert(1)"); } catch (e) { code = (e as { status?: number }).status ?? -1; msg = (e as Error).message; }
  ok("base : un lien refusé répond 400 avec la raison, sans rien écrire", code === 400 && msg.length > 10 && tables.offers[0].url === OLD && tables.applications[0].url === OLD);
}

/* ---------- Câblage (lecture du source) ---------- */
const route = read("app/api/offers/[id]/link/route.ts");
ok("route : POST /link passe par saveLink avec l'adresse du corps", /export async function POST/.test(route) && /saveLink\(supabase, id, body\.url\)/.test(route) && /requireUser\(\)/.test(route));
ok("route /link : aucun appel d'IA ni de lecture du site", !/spendAi|extractOffer|analyzeOffer|readOffer/.test(route));
const rea = read("app/api/offers/[id]/reanalyze/route.ts");
const linkAt = rea.indexOf("if (fromLink)");
const spendAt = rea.indexOf("await spendAi(supabase, user, AI_COST.offer);", rea.indexOf("try {"));
ok("réanalyse : la source « link » lit la page de l'offre", /body\.source === "link"/.test(rea) && linkAt > 0 && /readOfferWithReader\(offer\.url\)/.test(rea.slice(linkAt)));
ok("réanalyse : la page est lue AVANT de dépenser une analyse (page illisible = rien dépensé)", linkAt > 0 && spendAt > linkAt);
ok("réanalyse : une page illisible dit de coller le texte, une page retirée répond 410", /unreadableMessage\(offer\.url\)/.test(rea) && /HttpError\(410, goneMessage/.test(rea.slice(linkAt)));
ok("réanalyse : le texte du corps est ignoré avec la source « link » (on lit la page)", /!fromFiche && !fromLink/.test(rea));
const fiche = read("components/offer-fiche.tsx");
ok("écran : champ « Lien de l'annonce », enregistrement par la route /link", /Lien de l'annonce/.test(fiche) && /\/link`/.test(fiche) && /Enregistrer le lien/.test(fiche));
ok("écran : « Lire l'annonce à ce lien » appelle la réanalyse avec la source « link »", /Lire l'annonce à ce lien/.test(fiche) && /source: "link"/.test(fiche));
ok("écran : Entrée dans le champ du lien n'enregistre pas la fiche", /e\.key === "Enter"[\s\S]{0,80}preventDefault/.test(fiche));
const act = read("components/offer-actions.tsx");
ok("écran : le lien de l'offre est passé au panneau", /<OfferFiche[^>]*url=\{props\.reanalyseUrl\}/.test(act));

done();
