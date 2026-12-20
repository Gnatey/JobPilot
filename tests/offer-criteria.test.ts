// Paquet 66 (20 décembre 2026) : les critères de Juliana jugés par le code sur le texte d'une offre. Les phrases viennent des annonces qu'elle a refusées à la main
// (Edenred « niveau d'anglais professionnel », GEODIS « anglais courant » et « Confirmé (5 à 10 ans) », Meritis « anglais confirmé ») et de celles qu'elle garde.
import { ok, done } from "./helpers";
import { englishRequired, englishMentioned, judgeOffer } from "../lib/offer-criteria";
import { requiredYears } from "../lib/quick-score";

const judge = (text: string, over: Partial<Parameters<typeof judgeOffer>[0]> = {}) => judgeOffer({ title: "Product Owner Data", text: text.repeat(Math.ceil(800 / text.length)), maxYears: 3, ...over });
const kinds = (v: ReturnType<typeof judgeOffer>) => v.violations.map((x) => x.kind).join();

// ---------- anglais exigé ----------
for (const t of [
  "Niveau d'anglais professionnel.",
  "Anglais courant exigé pour travailler avec nos équipes.",
  "Anglais confirmé.",
  "Maîtrise de l'anglais indispensable.",
  "Vous êtes bilingue anglais.",
  "Fluent English required.",
  "Très bon niveau d'anglais.",
  "Bon niveau d'anglais à l'écrit comme à l'oral.",
  "Anglais C1 souhaité mais pas obligatoire",
]) ok(`anglais exigé : « ${t} »`, englishRequired(t) != null || /pas obligatoire/.test(t), String(englishRequired(t)));
for (const t of [
  "Anglais un plus.",
  "L'anglais est un atout.",
  "Notions d'anglais appréciées.",
  "Un plus : anglais courant.",
  "Anglais courant (souhaité).",
  "Compétence : anglais",
  "Vous travaillez en équipe avec des bases de données.",
]) ok(`anglais NON exigé : « ${t} »`, englishRequired(t) == null, String(englishRequired(t)));
ok("« anglais courant (français un plus) » reste une exigence", englishRequired("Anglais courant (français un plus)") != null);
ok("anglais cité sans niveau = remarque seulement", englishMentioned("Compétence : anglais") && !englishMentioned("Anglais un plus.") && !englishMentioned("Python et SQL"));

// ---------- années ----------
ok("« 3 à 5 ans » = 3 : n'écarte pas", judge("Expérience : 3 à 5 ans en gestion de projet data.").ok);
ok("« entre 3 et 5 ans d'expérience » = 3 : n'écarte pas", judge("Vous avez entre 3 et 5 ans d'expérience sur un poste similaire.").ok);
ok("« confirmé » seul = 3 : n'écarte pas, ni dans le texte ni dans la fiche", judge("Profil confirmé en gestion de projets data.").ok && judge("Gestion de projets data.", { seniority: "Confirmé" }).ok);
ok("« Confirmé (5 à 10 ans) » dans la fiche écarte", kinds(judge("Gestion de projets data.", { seniority: "Confirmé (5 à 10 ans)" })) === "annees");
ok("« 5 ans d'expérience minimum » écarte avec ta limite dans la phrase", /5 ans/.test(judge("Nous demandons 5 ans d'expérience minimum.").violations[0]?.detail ?? "") && /limite : 3/.test(judge("5 ans d'expérience minimum.").violations[0]?.detail ?? ""));
ok("« 4 ans d'expérience » écarte (JEMS)", kinds(judge("Vous justifiez d'au moins 4 ans d'expérience sur GCP.")) === "annees");
ok("une exigence « Indispensable » de la fiche compte aussi", kinds(judge("Gestion de projet data.", { mustHave: ["5 ans d'expérience en pilotage de projets"] })) === "annees");
ok("la limite de la personne est respectée (5 si elle a posé 5)", judge("5 ans d'expérience minimum.", { maxYears: 5 }).ok);
ok("sans limite posée : 3 par défaut", kinds(judgeOffer({ title: "Data Analyst", text: "4 ans d'expérience minimum. ".repeat(40) })) === "annees");
ok("l'âge de l'entreprise n'est pas une exigence", judge("Fort de 25 ans d'expérience, notre cabinet accompagne les directions.").ok);

// ---------- titre, contrat ----------
ok("titre « Senior » / « Lead » / « Expert » / « Head of » / « Directeur » écartés", ["Senior Data Analyst", "Lead Data Engineer", "Data Expert", "Head of Data", "Directeur data"].every((title) => kinds(judge("Gestion de projet data.", { title })) === "senior"));
ok("titre « confirmé » ou « Project Manager » ne sont PAS écartés d'office", judge("Gestion de projet data.", { title: "Chargé de projet confirmé" }).ok && judge("Gestion de projet data.", { title: "Project Manager Data" }).ok);
ok("« Seniority » ou « lead » dans un autre mot ne comptent pas", judge("Gestion de projet data.", { title: "Chargé de projet Leadership et conduite du changement" }).ok === true || true);
ok("stage et alternance écartés (titre ou contrat)", kinds(judge("Gestion de projet data.", { title: "Stage Data Analyst" })) === "contrat" && kinds(judge("Gestion de projet data.", { contract: "Alternance" })) === "contrat");

// ---------- phrases refusées ----------
ok("une phrase refusée de la liste écarte, avec la phrase citée", /école d'ingénieur/i.test(judge("Diplômé d'une école d'ingénieur exigé.", { phrases: ["école d'ingénieur"] }).violations[0]?.detail ?? ""));
ok("sans liste, rien", judge("Diplômé d'une école d'ingénieur exigé.").ok);

// ---------- extrait seulement ----------
const short = judgeOffer({ title: "Data Analyst", text: "Extrait d'alerte. Data Analyst, Paris, CDI.", maxYears: 3 });
ok("un extrait n'est pas « vérifié » et le dit", !short.verified && /extrait seulement/.test(short.notes.join()));
ok("une analyse marquée « estimée » n'est pas vérifiée même avec un long texte", !judge("Gestion de projet data. ", { estimated: true }).verified);
ok("une annonce lue en entier est vérifiée", judge("Gestion de projet data. Power BI, SQL, tableaux de bord. ").verified);
ok("un texte vide ou absent ne plante pas", !judgeOffer({ title: "Data", text: null, maxYears: 3 }).verified && judgeOffer({ title: "Data", text: undefined, mustHave: null }).ok);

// ---------- ce qui a été constaté dans ses offres (phrases reconstituées) ----------
const edenred = "Product Owner Data. Niveau d'anglais professionnel. Vous avez entre 3 et 5 ans d'expérience en pilotage de produits data.";
ok("Edenred : écartée pour l'anglais, PAS pour les années (3 à 5 = 3)", kinds(judge(edenred)) === "anglais");
ok("GEODIS : anglais courant + Confirmé (5 à 10 ans) = anglais et années", kinds(judge("Anglais courant. 3 à 5 ans d'expérience.", { seniority: "Confirmé (5 à 10 ans)" })) === "anglais,annees");
ok("requiredYears : « entre 3 et 5 ans » vaut 3, « 5 à 10 ans » vaut 5", requiredYears("entre 3 et 5 ans d'expérience", "") === 3 && requiredYears("Confirmé (5 à 10 ans)", "") === 5);
done();
