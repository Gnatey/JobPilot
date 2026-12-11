// Offres & CV : une offre analysée dont la candidature est déjà partie dans Suivi n'y revient pas,
// même quand la ligne de Suivi n'est pas reliée à l'offre (ligne ajoutée à la main, autre analyse de la même annonce).
import { partitionOffers, suiviStatusFor, type SuiviLine } from "../lib/offers-todo";
import { normalizeJobUrl } from "../lib/fetch-offer";
import { ok, done } from "./helpers";

const day = (d: string) => `${d}T10:00:00Z`;
const offers = [
  { id: "o-url", decision: null, url: "https://www.hellowork.com/fr-fr/emplois/111.html?utm_source=mail", title: "Data Analyst H/F", company: "Acme", location: "Paris", created_at: day("2026-12-01") },
  { id: "o-titre", decision: null, url: "https://fr.indeed.com/viewjob?jk=abc", title: "Chargé de projet IT (H/F)", company: "Storm Group", location: "Lyon", created_at: day("2026-12-02") },
  { id: "o-autre-lieu", decision: null, url: null, title: "Chargé de projet IT", company: "Storm Group", location: "Paris", created_at: day("2026-12-02") },
  { id: "o-ancienne", decision: null, url: null, title: "Data Engineer", company: "Zeta", location: "Lille", created_at: day("2026-12-05") },
  { id: "o-libre", decision: null, url: "https://example.com/jobs/9", title: "BI Developer", company: "Omega", location: "Nantes", created_at: day("2026-12-05") },
  { id: "o-relie", decision: "accepted", url: null, title: "Analyste BI", company: "Beta", location: null, created_at: day("2026-12-03") },
  { id: "o-sans-entreprise", decision: null, url: null, title: "Gestionnaire de données", company: "Non spécifié", location: null, created_at: day("2026-12-04") },
];
const lines: SuiviLine[] = [
  { offer_id: null, status: "postule", url: "https://www.hellowork.com/fr-fr/emplois/111.html", title: "Poste ?", company: "Entreprise ?", location: null, applied_at: "2026-12-02", created_at: day("2026-12-02") },
  { offer_id: null, status: "entretien", url: null, title: "Chargé de projet IT", company: "STORM GROUP", location: "Lyon 3e", applied_at: "2026-12-03", created_at: day("2026-12-03") },
  { offer_id: null, status: "refuse", url: null, title: "Data Engineer (H/F)", company: "Zeta", location: "Lille", applied_at: "2026-06-01", created_at: day("2026-06-01") }, // 6 mois avant : autre candidature
  { offer_id: "o-relie", status: "postule", url: null, title: "Analyste BI", company: "Beta", location: null, applied_at: "2026-12-04", created_at: day("2026-12-04") },
  { offer_id: null, status: "postule", url: null, title: "Gestionnaire de données", company: "Non spécifié", location: null, applied_at: "2026-12-04", created_at: day("2026-12-04") },
  { offer_id: null, status: "a_postuler", url: "https://example.com/jobs/9", title: "BI Developer", company: "Omega", location: "Nantes", applied_at: null, created_at: day("2026-12-05") },
];

// Avant : seul le lien par offer_id comptait
const linked = new Map([["o-relie", "postule"]]);
const before = partitionOffers(offers, linked, new Set());
ok("AVANT la correction, les offres déjà postulées mais non reliées revenaient à décider (cas rapporté)", before.todo.some((o) => o.id === "o-url") && before.todo.some((o) => o.id === "o-titre"));

const extra = suiviStatusFor(offers, lines, linked, normalizeJobUrl);
ok("même adresse (suivi et paramètres retirés) : déjà dans Suivi", extra.get("o-url") === "postule", String(extra.get("o-url")));
ok("même intitulé (sans H/F) et même entreprise (casse), lieu compatible : déjà dans Suivi", extra.get("o-titre") === "entretien", String(extra.get("o-titre")));
ok("même intitulé et entreprise mais autre ville : autre poste, reste à décider", !extra.has("o-autre-lieu"));
ok("candidature envoyée six mois avant : annonce republiée, reste à décider", !extra.has("o-ancienne"));
ok("une offre déjà reliée n'est pas retouchée", !extra.has("o-relie"));
ok("entreprise inconnue : jamais rapprochée par l'intitulé seul", !extra.has("o-sans-entreprise"));
ok("une ligne « À postuler » ne cache pas l'offre (elle se traite ici)", !extra.has("o-libre"));

const status = new Map([...linked, ...extra]);
const after = partitionOffers(offers, status, new Set());
const ids = after.todo.map((o) => o.id);
ok("après : seules les offres vraiment à traiter restent", JSON.stringify(ids) === JSON.stringify(["o-autre-lieu", "o-ancienne", "o-libre", "o-sans-entreprise"]), JSON.stringify(ids));
ok("les offres déjà dans Suivi sont comptées « ailleurs »", after.elsewhere === 3, String(after.elsewhere));

// Plusieurs lignes possibles : la plus avancée l'emporte, et une ligne refusée ne cache pas une offre sans rapport
const two = suiviStatusFor(
  [offers[1]],
  [lines[1], { ...lines[1], status: "refuse", created_at: day("2026-12-01"), applied_at: "2026-12-01" }],
  new Map(), normalizeJobUrl
);
ok("deux lignes pour la même annonce : la plus avancée est retenue", two.get("o-titre") === "entretien", String(two.get("o-titre")));
ok("rien en entrée : rien n'est inventé", suiviStatusFor([], [], new Map(), normalizeJobUrl).size === 0 && suiviStatusFor(offers, [], new Map(), normalizeJobUrl).size === 0);
done();
