/**
 * Doublons dans Offres & CV : la même annonce reçue plusieurs fois (autre site, autre e-mail, entreprise qui republie), sous des adresses différentes.
 * Logique pure, lisible par l'écran (aucun import serveur), testée par tests/offer-dups.test.ts ; l'écran est components/offer-dups.tsx.
 *
 * Deux niveaux :
 * - SÛR : même intitulé (sans « H/F », accents ni majuscules) ET même entreprise connue. Les lignes en trop sont cochées d'office.
 * - À RELIRE : même intitulé précis (30 caractères au moins : « Data Analyst » ne suffit pas) mais entreprise différente ou non précisée
 *   (« Non spécifié », « Entreprise ? »). Jamais coché d'office : deux ESN peuvent publier la même mission, ou deux entreprises le même titre.
 * On GARDE la meilleure ligne : celle qui a un CV, puis l'offre déjà analysée, puis le meilleur score, puis la plus ancienne. Une ligne qui a un CV
 * n'est jamais proposée à la suppression. Rien n'est supprimé sans la personne.
 */
import { norm, type ListItem } from "./offers-filter";

export type DupItem = Pick<ListItem, "key" | "kind" | "title" | "href" | "ad" | "score" | "at" | "cv"> & { company: string };
export type DupGroup = { id: string; sure: boolean; items: DupItem[]; keepId: string };

/** Longueur minimale (lettres et chiffres) d'un intitulé pour rapprocher deux lignes d'entreprises différentes. */
export const MIN_MAYBE_TITLE = 30;

/** Intitulé comparable : sans accents ni majuscules, sans « (H/F) », « F/H »…, lettres et chiffres seulement. */
export const titleKey = (t: string) => norm(t).replace(/\(?\b[hf]\s*\/\s*[hf]\b\)?/g, " ").replace(/[^a-z0-9]/g, "");

/**
 * Intitulé en deux morceaux : le POSTE et ce que certains sites collent derrière (13 décembre 2026 : la même annonce CAPOLEA était « Chef de Projet SI / Data Junior »
 * dans une ligne et « Chef de Projet SI / Data Junior – Brest 29 – CDI – F/H » dans l'autre : `titleKey` donnait deux clés, donc aucun doublon repéré).
 * Après un séparateur « - », « – », « — » ou « | » entouré d'espaces, ou entre parenthèses, un morceau qui est SEULEMENT un type de contrat (CDI, CDD, intérim,
 * freelance, stage, alternance, temps plein…), un télétravail (remote, hybride), ou un lieu à code (« Brest 29 », « Paris 75008 », « (69) »), ou le lieu de la ligne
 * (`location`), n'est pas le poste : il sort de la clé et est rangé à part (`place`, `contract`). Tout autre morceau (« Marketing », « Data Services Factory ») reste :
 * c'est une précision du poste, deux postes qui diffèrent par elle sont deux postes. Le premier morceau est toujours gardé.
 * Deux intitulés ne se rapprochent que si leurs clés sont égales ET que rien ne les sépare : deux lieux différents (« Brest 29 » / « Lyon 69 ») ou deux contrats
 * différents (CDI / CDD) sont deux offres (`compatibleRoles`). Un lieu ou un contrat absent d'un côté ne sépare rien.
 */
export type RoleTitle = { key: string; place: string; contract: string };

const alnum = (s: string) => s.replace(/[^a-z0-9]/g, "");

/**
 * Mots qui ne disent RIEN du poste : ce sont ceux d'une page ou d'un repère, jamais d'un métier (« Carrieres offre » pour …/carrieres-offre?ref=12, « Offre d'emploi »,
 * « Poste ? », « Annonce à analyser »). Un intitulé fait seulement de ces mots ne sert jamais à rapprocher deux lignes (17 décembre 2026 : six offres distinctes d'une
 * même entreprise, toutes intitulées « Carrieres offre », étaient proposées comme doublons).
 */
const GENERIC_WORDS = new Set([
  "carriere", "carrieres", "career", "careers", "offre", "offres", "offer", "offers", "emploi", "emplois", "job", "jobs", "annonce", "annonces", "recrutement", "recruitment",
  "poste", "postes", "position", "positions", "vacancy", "vacancies", "detail", "details", "voir", "view", "postuler", "apply", "candidature", "candidatures", "page", "analyser",
  "a", "au", "aux", "d", "de", "des", "du", "en", "et", "l", "la", "le", "les", "un", "une", "the", "of", "and", "for", "to",
]);
/** Cet intitulé est-il fait seulement de mots génériques (page de carrière, repère) ? Il ne dit alors rien du poste. */
export function isGenericTitle(raw: string): boolean {
  const words = norm(raw).split(/[^a-z0-9]+/).filter(Boolean);
  return words.length > 0 && words.every((w) => GENERIC_WORDS.has(w));
}
const SEPARATOR = /\s+[-–—|]\s+/;
const CONTRACT = /^(?:cdi|cdd|interim|freelance|stage|alternance|apprentissage|temps (?:plein|partiel)|full ?time|part ?time)(?:\s+(?:de\s+)?\d+\s*(?:mois|ans?))?$/;
const REMOTE = /^(?:full remote|remote|teletravail|hybride|ile[- ]de[- ]france|idf|france)$/;
const PLACE_CODE = /^(?:[a-z][a-z' -]{1,28}\s)?\(?(?:\d{2}|\d{5})\)?$/;

export function roleTitle(raw: string, location?: string | null): RoleTitle {
  const loc = alnum(norm(location ?? ""));
  let place = "", contract = "";
  /** Ce morceau n'est-il PAS le poste ? Le range à part si c'est un contrat ou un lieu. */
  const noise = (piece: string): boolean => {
    const t = piece.trim();
    if (!t) return true;
    if (CONTRACT.test(t)) { contract = contract || alnum(t); return true; }
    if (REMOTE.test(t)) return true;
    const a = alnum(t);
    // le lieu de la ligne lui-même (« Lyon » pour « Lyon 3e »), jamais un morceau qui le CONTIENT seulement (« Orange Lyon » reste un morceau du poste)
    const isLoc = loc.length >= 3 && a.length >= 3 && (a === loc || loc.includes(a) || (a.startsWith(loc) && /^\d{1,5}(?:e|er|eme)?$/.test(a.slice(loc.length))));
    if (PLACE_CODE.test(t) || isLoc) { place = place || a; return true; }
    return false;
  };
  const s = norm(raw).replace(/\(?\b[hf]\s*\/\s*[hf]\b\)?/g, " ");
  // d'abord le morceau ENTIER (« Lyon (69) » est un lieu), puis ses parenthèses (« Data Analyst (Paris 75) »)
  const strip = (seg: string) => seg.replace(/\(([^()]*)\)/g, (m, inner: string) => (noise(inner) ? " " : m));
  const kept = s.split(SEPARATOR).map((x) => x.trim()).filter((x, i) => x && (i === 0 || !noise(x))).map(strip);
  const joined = kept.join(" ");
  // Un intitulé qui ne dit rien du poste n'a pas de clé : deux lignes ne s'y rapprochent jamais (comme un intitulé vide)
  return { key: isGenericTitle(joined) ? "" : alnum(joined), place, contract };
}

const within = (a: string, b: string) => !a || !b || a.includes(b) || b.includes(a);
/** Même poste ? Clés égales et ni lieu ni contrat qui les oppose. */
export const compatibleRoles = (a: RoleTitle, b: RoleTitle) =>
  a.key !== "" && a.key === b.key && within(a.place, b.place) && (!a.contract || !b.contract || a.contract === b.contract);

/** Entreprise comparable : sans « SA », « groupe », « France » ni ponctuation. */
export const companyKey = (c: string) => norm(c).replace(/\b(sa|sas|sarl|group|groupe|france)\b/g, " ").replace(/[^a-z0-9]/g, "");

const UNKNOWN = new Set(["", "nonspecifie", "noncommunique", "nonprecise", "entreprise", "entrepriseconfidentielle", "confidentiel", "confidentielle", "inconnue", "inconnu"]);
/** L'entreprise est-elle renseignée ? « Non spécifié », « Non communiqué », « Entreprise ? »… ne le sont pas. */
export const knownCompany = (c: string) => !UNKNOWN.has(companyKey(c));

/** Ordre de préférence : CV d'abord, puis offre analysée, puis meilleur score, puis la plus ancienne. */
function better(a: DupItem, b: DupItem): number {
  return b.cv - a.cv || (a.kind === b.kind ? 0 : a.kind === "offer" ? -1 : 1) || (b.score ?? -1) - (a.score ?? -1) || a.at.localeCompare(b.at) || a.key.localeCompare(b.key);
}

const make = (id: string, sure: boolean, items: DupItem[]): DupGroup => {
  const ranked = [...items].sort(better);
  return { id, sure, items: ranked, keepId: ranked[0].key };
};

/** Cette ligne peut-elle être proposée à la suppression ? Pas la ligne gardée, et jamais une ligne qui a un CV. */
export const droppable = (g: Pick<DupGroup, "keepId">, it: Pick<DupItem, "key" | "cv">) => it.key !== g.keepId && it.cv === 0;

/**
 * Regroupe `items` en sous-groupes où CHAQUE ligne est compatible avec toutes les autres (`compatibleRoles`), pas seulement avec une : une ligne sans lieu ne doit pas
 * relier « … – Paris 75 » et « … – Lyon 69 ». Ordre d'entrée gardé (la meilleure ligne d'abord), une ligne entre dans le premier sous-groupe qui l'accepte.
 */
function cliques(items: DupItem[], roles: Map<string, RoleTitle>): DupItem[][] {
  const out: DupItem[][] = [];
  for (const it of items) {
    const home = out.find((c) => c.every((o) => compatibleRoles(roles.get(o.key)!, roles.get(it.key)!)));
    if (home) home.push(it);
    else out.push([it]);
  }
  return out;
}

export function findDuplicates(items: DupItem[]): DupGroup[] {
  const roles = new Map<string, RoleTitle>(items.map((it) => [it.key, roleTitle(it.title)]));
  const byTitle = new Map<string, DupItem[]>();
  for (const it of items) {
    const k = roles.get(it.key)!.key;
    if (k) byTitle.set(k, [...(byTitle.get(k) ?? []), it]);
  }
  const groups: DupGroup[] = [];
  for (const [tk, list] of byTitle) {
    if (list.length < 2) continue;
    const byCompany = new Map<string, DupItem[]>();
    const reps: DupItem[] = []; // une ligne par entreprise (la meilleure) + les lignes sans entreprise, pour le niveau « à relire »
    for (const it of list) {
      if (knownCompany(it.company)) byCompany.set(companyKey(it.company), [...(byCompany.get(companyKey(it.company)) ?? []), it]);
      else reps.push(it);
    }
    for (const [ck, same] of byCompany) {
      const ranked = [...same].sort(better);
      reps.push(ranked[0]); // une seule ligne par entreprise au niveau « à relire » (comme avant : deux lieux d'une même entreprise ne sont pas « à relire »)
      cliques(ranked, roles).forEach((c, i) => { if (c.length >= 2) groups.push(make(i ? `s:${tk}:${ck}:${i + 1}` : `s:${tk}:${ck}`, true, c)); });
    }
    if (tk.length >= MIN_MAYBE_TITLE && reps.length >= 2) groups.push(make(`m:${tk}`, false, reps));
  }
  // Un groupe où rien ne peut être supprimé (tout a un CV) ne sert à rien
  return groups
    .filter((g) => g.items.some((it) => droppable(g, it)))
    .sort((a, b) => Number(b.sure) - Number(a.sure) || b.items[0].at.localeCompare(a.items[0].at) || a.id.localeCompare(b.id));
}

/** Lignes proposées à la suppression dans un ensemble de groupes. */
export const droppableKeys = (groups: DupGroup[], onlySure = false): string[] =>
  [...new Set(groups.filter((g) => g.sure || !onlySure).flatMap((g) => g.items.filter((it) => droppable(g, it)).map((it) => it.key)))];

/** Phrase de bilan : « 7 doublons sûrs dans 7 groupes, 3 groupes à relire ». */
export function dupSummary(groups: DupGroup[]): string {
  const s = (n: number) => (n > 1 ? "s" : "");
  const sure = groups.filter((g) => g.sure);
  const maybe = groups.length - sure.length;
  const extra = droppableKeys(sure).length;
  const parts: string[] = [];
  if (sure.length) parts.push(`${extra} ligne${s(extra)} en trop dans ${sure.length} groupe${s(sure.length)} de doublons sûrs`);
  if (maybe) parts.push(`${maybe} groupe${s(maybe)} à relire (même intitulé, entreprise différente ou non précisée)`);
  return `${parts.join(", ")}.`;
}
