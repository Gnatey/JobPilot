/**
 * Les mots d'un intitulé de poste : ce qui est ignoré, ce qui ne dit rien du métier, les formes ramenées à une seule (logique pure, sans dépendance).
 * Sorti de `lib/fit.ts` le 30 novembre pour que les familles de métiers (`lib/role-family.ts`) et le filtre « adapté à mon profil » partagent les mêmes mots
 * sans s'importer l'un l'autre. `lib/fit.ts` les ré-exporte : les anciens imports (`import { GENERIC, titleTokens } from "./fit"`) marchent toujours.
 */

export const strip = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

export const STOP = new Set(["de", "du", "la", "le", "les", "des", "un", "une", "et", "en", "au", "aux", "pour", "the", "and", "of", "to", "for", "hf", "fh", "h", "f", "sur", "chez", "par", "dans", "avec"]);
/** Mots qui ne disent rien du métier : « chef de projet » ne rapproche pas deux métiers. */
export const GENERIC = new Set([
  "chef", "projet", "projets", "responsable", "charge", "chargee", "ingenieur", "ingenieure", "consultant", "consultante", "manager", "assistant", "assistante",
  "technicien", "technicienne", "developpeur", "developpeuse", "gestionnaire", "expert", "experte", "senior", "junior", "lead", "adjoint", "adjointe",
  "directeur", "directrice", "agent", "conseiller", "conseillere", "specialiste", "referent", "referente", "stagiaire", "stage", "alternance", "alternant",
  "alternante", "apprenti", "cdi", "cdd", "poste", "equipe", "service", "mission", "confirme", "confirmee", "debutant", "debutante", "france", "paris",
]);
/** Mots de sens voisin, ramenés à une seule forme. */
const CANON: Record<string, string> = {
  analyste: "analyst", analystes: "analyst", analysts: "analyst",
  donnees: "data", donnee: "data", datas: "data",
  decisionnel: "bi", decisionnelle: "bi", decisionnels: "bi",
  scientist: "scientist", scientifique: "scientist",
  ingenieure: "ingenieur", developpeuse: "developpeur", developer: "developpeur", engineer: "ingenieur",
  comptable: "comptable", comptables: "comptable",
  // Pluriels courants des intitulés informatiques : « bases de données » et « base de données » sont le même métier (11 novembre : « gestionnaire de base de données » contre « Administrateur de bases de données »)
  bases: "base", systemes: "systeme", reseaux: "reseau", applications: "application", logiciels: "logiciel", infrastructures: "infrastructure",
  // « Project manager » et « chef de projet » sont le même métier (30 novembre) ; « projets » au pluriel aussi
  project: "projet", projects: "projet", projets: "projet",
  // Le féminin dit le même poste (30 novembre : « Cheffe de projet », « Chargée de projet », « Assistante administrative », « Acheteuse »)
  cheffe: "chef", cheffes: "chef", chefs: "chef", chargee: "charge", chargees: "charge", charges: "charge", coordinatrice: "coordinateur", coordinateurs: "coordinateur",
  administrative: "administratif", administratifs: "administratif", administratives: "administratif", acheteuse: "acheteur", acheteurs: "acheteur", recruteuse: "recruteur", recruteurs: "recruteur",
  assistante: "assistant", assistantes: "assistant", assistants: "assistant", gestionnaires: "gestionnaire", responsables: "responsable",
};
const canon = (w: string) => CANON[w] ?? w;

/**
 * Expressions longues et leur sigle (11 novembre, Juliana : « consultant SI » ne sortait presque rien) : « SI » n'était reconnu que s'il était écrit tel quel,
 * donc « Consultant Système d'Information » était jugé sans rapport avec la recherche « consultant SI » et masqué comme « éloigné ».
 * Appliqué sur le texte déjà sans accents ni majuscules.
 */
const ACRONYMS: [RegExp, string][] = [
  [/(?<![a-z0-9])systemes?\s+d\W{0,2}\s*informations?(?![a-z0-9])/g, " si "],
  [/(?<![a-z0-9])business\s+intelligence(?![a-z0-9])/g, " bi "],
  [/(?<![a-z0-9])intelligence\s+artificielle(?![a-z0-9])/g, " ia "],
  [/(?<![a-z0-9])ressources?\s+humaines?(?![a-z0-9])/g, " rh "],
];

/** Mots du titre (2 lettres conservées : « BI », « IA »), sans mots vides, formes voisines unifiées, expressions longues ramenées à leur sigle. */
export function titleTokens(s: string): string[] {
  const t = ACRONYMS.reduce((acc, [re, short]) => acc.replace(re, short), strip(s));
  return t.split(/[^a-z0-9+#]+/).filter((w) => w.length >= 2 && !STOP.has(w)).map(canon);
}
/** Les mots qui disent le métier : ceux qui ne sont pas génériques. */
export const distinctive = (ws: string[]) => ws.filter((w) => !GENERIC.has(w));
