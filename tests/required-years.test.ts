// Années d'expérience demandées par une annonce (`requiredYears`) : une offre n'est écartée comme « trop exigeante » que sur une vraie exigence.
// 5 décembre 2026 : « équipe de 10+ personnes », « expert(e) SQL », « rattaché au Directeur », « Fort de 25 ans d'expérience » écartaient des offres sans le dire.
import { quickScore, requiredYears } from "../lib/quick-score";
import { filterOffersWithReport } from "../lib/sources";
import type { JobOffer, SearchCriteria } from "../lib/sources/types";
import { EMPTY_PROFILE } from "../lib/empty-profile";
import { ok, done } from "./helpers";

const y = (text: string, title = "Data Analyst") => requiredYears(text, title);

// --- Faux positifs d'avant : plus rien
ok("« équipe de 10+ personnes » n'est pas 10 ans", y("Vous rejoignez une équipe de 10+ personnes, ambiance sympa") === null);
ok("« 2+ projets de migration » n'est pas 2 ans", y("Vous avez mené 2+ projets de migration") === null);
ok("« 5+ dashboards » n'est pas 5 ans", y("Vous avez livré 5+ dashboards Power BI") === null);
ok("« rattaché au Directeur des SI » n'est pas senior", y("Poste rattaché au Directeur des Systèmes d'Information") === null);
ok("« vous êtes expert(e) SQL » n'est pas senior", y("Vous êtes expert(e) SQL et Power BI, vous aimez les données") === null);
ok("« accompagné par un lead » n'est pas senior", y("Vous serez accompagné par un lead data et un team lead BI") === null);
ok("« collaborateurs seniors » n'est pas senior", y("Vous travaillez avec des consultants seniors") === null);
ok("« Fort de 25 ans d'expérience, notre cabinet » n'est pas 25 ans demandés", y("Fort de 25 ans d'expérience, notre cabinet accompagne ses clients") === null);
ok("« depuis plus de 30 ans d'expérience » : l'entreprise", y("Notre groupe, depuis plus de 12 ans d'expérience du conseil, recrute") === null);
ok("un nombre au-dessus de 15 est l'âge de l'entreprise", y("30 ans d'expérience dans le conseil data") === null);
ok("« confirmé » dans un message sans rapport n'est pas un niveau", y("Votre candidature sera confirmée par e-mail") === null);

// --- Vraies exigences : toujours lues
ok("« 5 ans d'expérience minimum » = 5", y("5 ans d'expérience minimum") === 5);
ok("« 3 à 5 ans d'expérience » = 3 (le minimum)", y("Analytics Engineer. 3 à 5 ans d'expérience en data") === 3);
ok("« 3 ans minimum » = 3", y("Expérience de 3 ans minimum en data engineering") === 3);
ok("« minimum 4 ans » = 4", y("Minimum 4 ans sur un poste similaire") === 4);
ok("« 2+ ans d'expérience » = 2", y("2+ ans d'expérience souhaités") === 2);
ok("« 5+ years » = 5", y("5+ years of experience in BI") === 5);
ok("« 6 ans et plus » = 6", y("Profil 6 ans et plus") === 6);
ok("« 4 an(s) » = 4", y("Expérience : 4 an(s)") === 4);
ok("« plus de 5 ans d'expérience » reste une exigence (« plus de » seul n'est pas l'entreprise)", y("Justifier de plus de 5 ans d'expérience") === 5);
ok("« 2+ projets » puis « 4 ans d'expérience » : la vraie exigence", y("2+ projets de migration menés, 4 ans d'expérience") === 4);
ok("« débutant accepté » = 0", y("Débutant accepté") === 0);
ok("« 0-2 ans » = 0", y("Poste ouvert aux profils 0-2 ans") === 0);

// --- Séniorité : dans le titre
ok("« Senior » dans le titre = 5", requiredYears("Rejoignez-nous", "Senior Data Analyst") === 5);
ok("« Lead Data » dans le titre = 5", requiredYears("", "Lead Data Engineer") === 5);
ok("« Directeur de projet » dans le titre = 5", requiredYears("", "Directeur de projet SI") === 5);
ok("« Head of Data » dans le titre = 5", requiredYears("", "Head of Data") === 5);
ok("« Expert Power BI » dans le titre = 5", requiredYears("", "Expert Power BI") === 5);
ok("« Consultant confirmé » dans le titre = 3", requiredYears("", "Consultant BI confirmé") === 3);
ok("« profil senior » dans le texte = 5", y("Nous cherchons un profil senior pour piloter l'équipe") === 5);
ok("« niveau confirmé » dans le texte = 3", y("Vous avez un niveau confirmé en SQL") === 3);
ok("« expertise » (le nom) n'est pas « expert »", requiredYears("", "Expertise data") === null);

// --- Les deux filtres qui s'en servent
const profile = { ...EMPTY_PROFILE, preferences: { ...EMPTY_PROFILE.preferences, max_years: 3 } };
const pre = (text: string) => quickScore(profile, "Data Analyst", text);
ok("pré-score : « expert(e) SQL » n'est plus « trop senior »", pre("Vous êtes expert(e) SQL").senior === false);
ok("pré-score : 5 ans demandés pour un plafond de 3 = trop senior", pre("5 ans d'expérience minimum").senior === true);
ok("pré-score : le titre « Senior » compte", quickScore(profile, "Senior Data Analyst", "Rejoignez-nous").senior === true);

const offer = (title: string, description: string): JobOffer => ({
  key: "az:" + title, id: title, source: "Adzuna", title, company: "X", location: "Paris", description, url: "https://example.com/" + encodeURIComponent(title),
  date: new Date().toISOString(), contract: "CDI", experience: "", salary: "", years: null,
});
const crit = { keywords: "data analyst", departments: [], contracts: ["CDI"], experience: "", publishedWithin: "31", maxYears: 3 } as SearchCriteria;
const list = [
  offer("Data Analyst A", "Équipe de 10+ personnes. Vous êtes expert(e) SQL."),
  offer("Data Analyst B", "Poste rattaché au Directeur des SI. Fort de 25 ans d'expérience, notre cabinet recrute."),
  offer("Data Analyst C", "5 ans d'expérience minimum en BI."),
  offer("Senior Data Analyst D", "Rejoignez-nous."),
];
const r = filterOffersWithReport(list, crit);
ok("recherche : A et B restent, C (5 ans) et D (Senior) partent", r.kept.map((o) => o.title).join("|") === "Data Analyst A|Data Analyst B" && r.dropped.years === 2, JSON.stringify([r.kept.map((o) => o.title), r.dropped]));

done();
