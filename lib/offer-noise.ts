/**
 * Ce qui n'est PAS un mot-clé de poste dans une offre : le nom de l'entreprise (même une partie : « Crédit Agricole » pour « Crédit Agricole CIB »),
 * un lieu ou un campus (« SQY Park », « La Défense »), une disponibilité (« disponible immédiatement »), un avantage, une phrase de présentation de
 * l'entreprise (« banque de financement »). Logique pure (aucune IA, aucun réseau), testée par tests/offer-keywords.test.ts.
 *
 * Retour de Juliana (14 décembre 2026, offre Crédit Agricole CIB) : « savoir faire la diff entre mots clés pour le poste et mots pas importants comme
 * le nom de l'entreprise, la localisation, disponible immédiatement… ça arrive que des mots pas importants pour le CV et le recrutement soient pris en compte ».
 *
 * Comparaison LEXICALE (mots entiers, sans accents ni majuscules, pluriel retiré) : aucun jugement de sens. Un mot isolé du nom de l'entreprise reste
 * un mot-clé (« Recruitment » pour « LHH Recruitment Solutions ») : seuls les groupes de deux mots ou plus, ou un mot accompagné de « Groupe », sont écartés.
 */
import type { OfferExtract } from "./types";
import { STOP } from "./title-words";

export const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/**
 * Concepts écrits de plusieurs façons, ramenés à UN mot pour la comparaison avec le profil : « intelligence artificielle » = « IA », « business intelligence » = « BI »,
 * « IA générative » = « GenAI ». Sans cela, « IA générative » était jugée connue parce que le profil contient « IA » (JobPilot) et « générer » (cinq lettres communes) :
 * le mot-clé le plus important de l'offre Crédit Agricole CIB n'était jamais proposé (14 décembre 2026).
 */
export function normConcepts(s: string): string {
  return fold(s)
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\bintelligences? artificielles?\b|\bartificial intelligence\b/g, "ia")
    .replace(/\bbusiness intelligence\b/g, "bi")
    .replace(/\bressources humaines\b/g, "rh")
    .replace(/\bgenerati(?:ve|f)s?\b|\bgen ai\b/g, "genai")
    .replace(/\b(?:ia|ai) genai\b|\bgenai (?:ia|ai)\b/g, "genai")
    .trim();
}

/** Forme comparable d'un mot : pluriel retiré, cinq lettres au plus (« nomenclatures » = « nomenclature », « bases » = « base »). */
export const key = (w: string) => {
  const s = w.length > 4 && /[sx]$/.test(w) ? w.slice(0, -1) : w;
  return s.length <= 4 ? s : s.slice(0, 5);
};

/** Mots d'une exigence qui ne disent rien de la compétence demandée (« bonne maîtrise de… », « première expérience »). */
export const GENERIC_ASK = new Set([
  "maitrise", "maitriser", "connaissance", "connaissances", "bonne", "bon", "bonnes", "avancee", "avance", "avancees", "solide", "solides", "experience", "experiences",
  "premiere", "premier", "capacite", "aptitude", "sens", "esprit", "niveau", "minimum", "annee", "annees", "atout", "apprecie", "appreciee", "souhaite", "souhaitee",
  "requis", "requise", "necessaire", "notion", "notions", "familiarite", "comprehension", "autonomie", "rigueur", "domaine", "environnement", "equipe", "equipes",
  "poste", "mission", "missions", "profil", "plus", "tres", "bien", "une", "etre", "avoir", "faire", "gerer", "assurer", "realiser", "participer", "veiller",
  // « intérêt pour l'IA générative » demande l'IA générative, pas « l'intérêt »
  "interet", "interesse", "interessee", "appetence", "gout", "curiosite", "passion", "passionne", "passionnee", "motive", "motivee",
]);

/** Mots distinctifs d'un terme (sans mots vides ni mots génériques, concepts ramenés à un mot), sous leur forme comparable. */
export function distinctive(term: string): string[] {
  return [...new Set(normConcepts(term).split(" ").filter((w) => w.length >= 2 && !STOP.has(w) && !GENERIC_ASK.has(w)).map(key))];
}

const FILLER = new Set(["de", "du", "la", "le", "les", "des", "un", "une", "et", "en", "au", "aux", "pour", "sur", "d", "l", "a", "the", "and", "of", "chez", "par", "dans"]);
/** Mots d'un texte, sans accents, sans mots vides, concepts ramenés à un mot. */
const core = (s: string) => normConcepts(s).split(" ").filter((w) => w && !FILLER.has(w));
const all = (s: string) => normConcepts(s).split(" ").filter(Boolean);

/** Mots qui disent « le groupe, l'entreprise » sans nommer rien d'autre. */
const CORP = new Set(["groupe", "groupes", "group", "societe", "entreprise", "filiale", "filiales", "holding", "france", "international", "sa", "sas", "sarl", "company"]);

/**
 * Disponibilité, démarche de candidature, avantages, mentions légales : jamais une compétence. Formes PRÉCISES seulement : « haute disponibilité » (infra),
 * « permis de construire » (urbanisme), « gestion des candidatures » (RH) ou « inclusion financière » restent des mots-clés.
 */
const HR_NOISE = new RegExp(
  [
    "\\bdisponibles?\\b", "\\bimmediat\\w*", "\\bdes que possible\\b", "\\basap\\b", "^demarrage$", "\\bdemarrage (?:immediat|rapide|souhaite|asap)\\b", "\\bprise de poste\\b",
    "\\bpreavis\\b", "\\ba pourvoir\\b", "\\burgent\\b", "\\bpostul\\w+", "^candidatures?$", "\\bcandidature spontanee\\b", "\\b(?:envoyer|deposer|votre|notre) candidature\\b",
    "\\brejoi\\w+", "^mutuelle(?: sante)?$", "\\b(?:tickets?|titres?) restaurant\\b", "\\brtt\\b", "\\binteressement\\b", "\\b13(?:e|eme)? mois\\b", "\\btreizieme mois\\b",
    "^avantages?$", "\\bavantages (?:sociaux|salaries|en nature)\\b", "\\bnavigo\\b", "\\bmobilite (?:geographique|nationale|internationale)\\b", "\\bdeplacements? (?:a prevoir|frequents?|occasionnels?|reguliers?)\\b",
    "^deplacements?$", "\\bpermis (?:b|de conduire)\\b", "\\bsituation de handicap\\b", "\\bpolitique handicap\\b", "\\bpersonnes handicapees\\b", "\\btravailleurs? handicapes?\\b",
    "^(?:diversite|inclusion)(?: et (?:diversite|inclusion))?$", "\\begalite des chances\\b", "\\bposte ouvert\\b", "\\bh f\\b", "\\bf h\\b",
  ].join("|"),
);
/** Un mot qui désigne un site ou un bâtiment : « SQY Park », « Campus », « quartier d'affaires ». */
const PLACE_WORDS = new Set(["park", "campus", "quartier", "immeuble", "batiment", "avenue", "boulevard", "rue", "implantation", "implantations", "siege"]);
/** Phrases de présentation de l'entreprise, jamais un savoir-faire (sauf si l'annonce les demande dans l'intitulé, les missions ou les exigences). */
const DESCRIPTOR = /\bbanque de (?:financement|detail|reseau|investissement|financement et d investissement)\b|\bbanque d investissement\b|\bgroupe bancaire\b|\bgrand groupe\b|\bleaders? (?:mondial|europeen|francais)\w*|\bpionniers?\b|\bacteur (?:majeur|de reference)\b|\bimplantations?\b/;

/** Villes, régions et sites d'affaires les plus courants (comparés mot pour mot, avec leurs petits mots : « la defense »). */
const PLACES = new Set(
  [
    "paris", "lyon", "marseille", "toulouse", "nice", "nantes", "montpellier", "strasbourg", "bordeaux", "lille", "rennes", "reims", "le havre", "grenoble", "dijon", "angers", "nimes",
    "villeurbanne", "clermont ferrand", "aix en provence", "brest", "tours", "amiens", "limoges", "metz", "besancon", "orleans", "rouen", "mulhouse", "caen", "nancy", "saint etienne",
    "toulon", "perpignan", "le mans", "annecy", "poitiers", "pau", "la rochelle", "avignon", "vannes", "quimper", "lorient", "saint nazaire", "valence", "chambery", "troyes",
    "ile de france", "idf", "region parisienne", "grand paris", "hauts de france", "occitanie", "bretagne", "normandie", "auvergne rhone alpes", "provence alpes cote d azur", "paca",
    "nouvelle aquitaine", "grand est", "pays de la loire", "centre val de loire", "bourgogne franche comte", "corse", "alsace", "france", "belgique", "luxembourg", "suisse", "canada", "londres",
    "la defense", "paris la defense", "saint denis", "boulogne billancourt", "nanterre", "courbevoie", "puteaux", "issy les moulineaux", "levallois perret", "montrouge", "saint ouen", "massy",
    "versailles", "guyancourt", "montigny le bretonneux", "saint quentin en yvelines", "sqy", "velizy", "velizy villacoublay", "cergy", "cergy pontoise", "marne la vallee", "roissy", "evry",
    "creteil", "noisy le grand", "rueil malmaison", "neuilly sur seine", "colombes", "gennevilliers", "clichy", "aubervilliers", "saint germain en laye", "pantin", "vincennes", "ivry sur seine",
  ].map((p) => p.trim()),
);
const POSTAL = /\b\d{5}\b/;
const PLACE_SUFFIX = /^(.*?)\s+(?:\d{1,5}|\d{1,2}(?:e|eme|er))$/;

/** Mots d'un texte comparables (sans mots vides, forme `key`). */
const stems = (s: string) => new Set(core(s).map(key));

/**
 * Le terme est dit par l'intitulé, les missions ou les exigences de l'annonce (tous ses mots dans UNE même ligne) : c'est alors un vrai besoin du poste,
 * même s'il ressemble à une phrase de présentation de l'entreprise.
 */
export function saidByJob(term: string, x: Partial<OfferExtract>): boolean {
  const t = [...stems(term)];
  if (!t.length) return false;
  const lines = [x.title, ...(Array.isArray(x.missions) ? x.missions : []), ...(Array.isArray(x.must_have) ? x.must_have : []), ...(Array.isArray(x.nice_to_have) ? x.nice_to_have : [])];
  return lines.some((l) => {
    if (typeof l !== "string") return false;
    const s = stems(l);
    return t.every((k) => s.has(k));
  });
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Le terme est un lieu : une ville ou une région connue (avec arrondissement ou département), un code postal, un site (« SQY Park »), ou le lieu écrit sur la fiche. */
function isPlace(term: string, x: Partial<OfferExtract>): boolean {
  const toks = all(term);
  if (!toks.length) return false;
  const flat = toks.join(" ");
  if (POSTAL.test(flat)) return true;
  if (toks.some((w) => PLACE_WORDS.has(w))) return true;
  if (PLACES.has(flat)) return true;
  const m = PLACE_SUFFIX.exec(flat);
  if (m && PLACES.has(m[1])) return true;
  const loc = str(x.location);
  if (loc) {
    const lw = new Set(core(loc));
    const tc = core(term);
    if (tc.length && tc.every((w) => lw.has(w))) return true;
  }
  return false;
}

/** Le terme est le nom de l'entreprise, ou une partie d'au moins deux mots (« Crédit Agricole » pour « Crédit Agricole CIB »), avec ou sans « Groupe ». */
function isCompanyName(term: string, x: Partial<OfferExtract>): boolean {
  const company = str(x.company);
  if (!company.trim()) return false;
  const tc = core(term);
  if (!tc.length) return false;
  const rest = tc.filter((w) => !CORP.has(w));
  if (!rest.length) return true; // « Groupe », « Entreprise » : jamais une compétence
  const cc = core(company).filter((w) => !CORP.has(w));
  if (!cc.length) return false;
  const inCompany = rest.every((w) => cc.includes(w));
  if (!inCompany) return false;
  const whole = rest.length === cc.length;
  if (!(whole || rest.length >= 2 || rest.length < tc.length)) return false; // un mot seul du nom reste un mot-clé
  // jamais pour ce que l'intitulé dit lui-même (« Power BI » chez « Power BI Partners »)
  const title = stems(str(x.title));
  return !(!whole && rest.every((w) => title.has(key(w))));
}

/**
 * Vrai si le terme n'est pas un mot-clé de POSTE : disponibilité, avantage, lieu ou site, nom (ou partie du nom) de l'entreprise, phrase de présentation de l'entreprise.
 * `x` est l'extrait de l'offre (poste, entreprise, lieu, secteur, missions, exigences).
 */
export function isOfferNoise(term: string, x: Partial<OfferExtract> | null | undefined): boolean {
  const flat = all(term).join(" ");
  if (!flat) return false;
  if (HR_NOISE.test(flat)) return true;
  const e = x ?? {};
  if (isPlace(term, e)) return true;
  if (isCompanyName(term, e)) return true;
  // présentation de l'entreprise : sauf si l'annonce la demande (intitulé, missions, exigences)
  if (DESCRIPTOR.test(flat) && !saidByJob(term, e)) return true;
  return false;
}
