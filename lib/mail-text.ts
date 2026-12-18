/**
 * Lecture du TEXTE d'un e-mail de recruteur (logique pure, `tests/mail-text.test.ts`).
 *
 * 18 décembre 2026 : deux REFUS (Thales, Bouygues Telecom) sont passés en « Entretien » pendant la synchro. Cause : la synchro ne donnait à l'IA que l'extrait
 * de Gmail (environ 200 signes), coupé en plein milieu de la phrase : « … nous avons décidé d'avancer dans le » ; la suite, « processus de recrutement avec
 * d'autres candidats », n'était jamais vue. Ici : (1) `decodeEntities` (Gmail rend « d&#39;avancer » dans l'extrait), (2) `verifyCategory` : le DÉBUT du vrai
 * message (lu par `lib/mail-body.ts`) est relu SANS IA ; une formulation de refus l'emporte sur « entretien », « test », « offre » ou « accusé de réception »,
 * sauf si le texte propose aussi un rendez-vous (disponibilités, créneau, lien visio…) ou annonce une proposition d'embauche.
 */

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", laquo: "«", raquo: "»", hellip: "…", ndash: "–", mdash: "—",
};

/** « d&#39;avancer » donne « d'avancer ». Une seule passe : « &amp;#39; » devient « &#39; », jamais deux fois décodé. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] === "#") {
      const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : all;
    }
    return NAMED[e.toLowerCase()] ?? all;
  });
}

/** Texte comparable : entités décodées, minuscules, apostrophes droites, sans accents. */
const norm = (t: string) => decodeEntities(t).toLowerCase().replace(/[’‘`´]/g, "'").normalize("NFD").replace(/\p{M}/gu, "");

/** Phrases qui écartent la candidature (texte déjà normalisé). Chacune doit être précise : un accusé de réception ne les contient pas. */
const REFUSAL: RegExp[] = [
  // « décidé de poursuivre / d'avancer (dans le processus de recrutement) avec d'autres candidats » (Thales, Bouygues Telecom)
  /\b(?:poursuivre|poursuivons|poursuivrons|avancer|avancons|continuer|continuons|donner suite|retenu|retenir|opte|opte|choisi|privilegi\w+|proceed|proceeding|move forward|moving forward|go forward)\b[^.!?\n]{0,90}\b(?:avec|with) (?:d'autres|other) (?:candidat|candidature|profil|personne|applicant)/,
  /\bn'a(?:vons|i)? pas (?:ete |pu )?(?:retenu|retenir|selectionn|donner suite|accepte)/,
  /\bne (?:pouvons|sommes|serons|pourrons)\b[^.!?\n]{0,40}\b(?:donner suite|retenir|poursuivre|aller plus loin|donner une suite)/,
  /\bne sera pas (?:retenu|retenue|suivie|poursuivie)/,
  /\b(?:le |au )?regret (?:de|d')|\bnous regrettons\b/,
  /\bmalheureusement\b[^.!?\n]{0,100}\b(?:candidature|profil|poste|retenu|suite|continuer|poursuivre)/,
  /\bsuite (?:defavorable|negative)\b|\bpas de suite favorable\b/,
  /\b(?:poste|offre|position) (?:a ete |est |est maintenant |est desormais )?(?:pourvu|pourvue|cloture|clos|ferme)\b/,
  /\bne correspond(?:ent)? pas (?:a|aux|exactement|pleinement|totalement)\b/,
  /\bcorrespond\w* (?:davantage|mieux|plus)\b[^.!?\n]{0,40}\b(?:attentes|besoins|poste|profil)/,
  /\bunfortunately\b|\bregret to inform\b|\bnot (?:be )?(?:moving|proceeding|going) forward\b|\bnot selected\b|\bwill not be (?:moving|proceeding)\b/,
];

/** Une phrase conditionnelle n'est pas un refus : « Si nous poursuivons avec d'autres candidats, vous ne serez pas recontactée ». */
const CONDITIONAL = /\b(?:si|sauf|au cas ou|dans le cas ou|dans l'eventualite|sans (?:retour|reponse|nouvelles|suite)|passe ce delai|apres ce delai|au-dela de|d'ici|a defaut|if)\b/;

/** Ce qui prouve que le message PROPOSE quelque chose (rendez-vous, embauche) : un refus poli n'en contient pas. */
const POSITIVE: RegExp[] = [
  /\b(?:disponibilites?|creneaux?|planifier|programmer|convenir d'|calendly|doodle)\b/,
  /\bfixer (?:un|une|le|la) (?:rendez-vous|entretien|echange|date|appel|creneau)/,
  /\blien (?:de la |de |vers la |pour la )?(?:visio|teams|zoom|meet|reunion)|\b(?:teams|zoom|google meet) (?:meeting|link)\b/,
  /\bchoisir (?:une|un) (?:date|creneau|horaire)/,
  /\bsouhait\w* (?:vous rencontrer|echanger|vous proposer)|\bvous proposer (?:un|une) (?:entretien|echange|rendez-vous|appel|poste)/,
  /\b(?:invitation|vous invitons?|invited?) (?:a |pour |to )?(?:un |une |l'|an? |your )?(?:entretien|echange|rendez-vous|visio|interview|call)/,
  /\b(?:schedule|book) (?:an?|your) (?:interview|call)|\bavailable (?:for|to) (?:an? )?(?:interview|call)/,
  /\bplaisir de vous (?:proposer|annoncer|informer)|\bproposition d'embauche|\bpromesse d'embauche|\boffer letter|\bpleased to offer/,
];

const sentences = (text: string) => norm(text).split(/[.!?\n\r]+/).map((s) => s.trim()).filter(Boolean);

/** Le texte contient-il une phrase qui écarte la candidature ? (les phrases conditionnelles ne comptent pas) */
export function refusalCue(text: string): boolean {
  return sentences(text).some((s) => !CONDITIONAL.test(s) && REFUSAL.some((re) => re.test(s)));
}

/** Le texte propose-t-il un rendez-vous, un échange ou une embauche ? */
export function proposalCue(text: string): boolean {
  const n = norm(text);
  return POSITIVE.some((re) => re.test(n));
}

/** Catégories d'e-mail dont l'erreur fait bouger une carte de Suivi (ou rate un refus) : seules celles-là sont relues sur le texte. */
export const CHECKED_CATEGORIES = ["entretien", "test", "offre", "accuse_reception"];

export type Verdict = { category: string; changed: boolean };

/**
 * Catégorie retenue pour un e-mail d'après son texte (objet + début du message). Une formulation de refus qui n'est accompagnée d'aucune proposition
 * l'emporte sur la catégorie de l'IA. Dans tous les autres cas la catégorie de l'IA est gardée telle quelle.
 */
export function verifyCategory(category: string, text: string): Verdict {
  if (!CHECKED_CATEGORIES.includes(category)) return { category, changed: false };
  if (refusalCue(text) && !proposalCue(text)) return { category: "refus", changed: true };
  return { category, changed: false };
}

/** Début du message à garder pour la lecture et l'affichage : espaces réduits, entités décodées, coupé à un mot. */
export function headOf(text: string, max = 800): string {
  const t = decodeEntities(text).replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const sp = cut.lastIndexOf(" ");
  return `${sp > max * 0.6 ? cut.slice(0, sp) : cut}…`;
}
