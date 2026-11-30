import { GENERIC, STOP, titleTokens } from "./title-words";

/**
 * Familles de métiers : des intitulés différents pour le MÊME poste (logique pure, testée par tests/role-family.test.ts).
 * 30 novembre, Juliana : « quand je recherche chef de projet il doit aussi prendre chargé de projet, assistant chef de projet etc… l'appli est pour les flemmards ».
 * Avant, « Chef de projet » ne cherchait sur les sites QUE ces trois mots (Adzuna et Jooble cherchent tous les mots : une annonce « Chargé de projet digital » n'est
 * jamais revenue) et ne reconnaissait dans les offres déjà reçues que ce qui contenait « projet ». Ici, un poste saisi vaut toute sa famille :
 *  - à la lecture d'un titre : « Chargé de projet », « Responsable de projet », « Project manager », « Cheffe de projets »… sont « Chef de projet » ;
 *  - à la recherche : les sites reçoivent aussi ces titres voisins (`familyQueries`), avec le même domaine (« Chef de projet Data » → « Chargé de projet Data »).
 * Un poste que la liste ne connaît pas garde la règle d'avant (un mot qui dit le métier). La liste est volontairement courte et sûre : on y ajoute un métier quand
 * on a vérifié que ses intitulés sont vraiment équivalents, jamais « à peu près ».
 */

type Family = {
  id: string;
  /** Intitulés équivalents, tels qu'écrits dans une annonce. Un intitulé = des mots qui se suivent dans le titre (« Product Marketing Manager » n'est pas « Product Manager »). */
  heads: string[];
  /** Ceux qui disent déjà le domaine (« Product Owner » est un métier du numérique) : pas besoin de preuve de domaine en plus. */
  inherent?: string[];
  /** Le sens du métier change avec le secteur (un chef de projet BTP n'est pas un chef de projet SI) : sans domaine dans le poste saisi, le domaine de la personne compte. */
  sector?: boolean;
  /** Intitulés à envoyer aux sites, du plus courant au plus rare. */
  queries: string[];
};

export const FAMILIES: Family[] = [
  {
    id: "projet", sector: true,
    heads: ["chef de projet", "charge de projet", "responsable de projet", "gestionnaire de projet", "coordinateur de projet", "pilote de projet", "project manager", "project lead", "pmo"],
    queries: ["chargé de projet", "responsable de projet", "project manager", "gestionnaire de projet", "coordinateur de projet", "chef de projet", "assistant chef de projet"],
  },
  {
    id: "produit", sector: true,
    heads: ["product owner", "product manager", "chef de produit", "responsable produit"],
    inherent: ["product owner", "product manager"],
    queries: ["product owner", "product manager", "chef de produit", "responsable produit"],
  },
  {
    id: "administratif",
    heads: ["assistant administratif", "gestionnaire administratif", "assistant de gestion", "agent administratif"],
    queries: ["assistant administratif", "gestionnaire administratif", "assistant de gestion", "agent administratif"],
  },
  {
    id: "rh",
    heads: ["gestionnaire rh", "charge rh", "assistant rh", "generaliste rh", "charge de mission rh"],
    queries: ["gestionnaire RH", "chargé RH", "assistant RH", "généraliste RH"],
  },
  {
    id: "recrutement",
    heads: ["charge de recrutement", "recruteur", "recruiter", "consultant en recrutement", "talent acquisition"],
    queries: ["chargé de recrutement", "recruteur", "consultant en recrutement", "talent acquisition"],
  },
  {
    id: "comptabilite",
    heads: ["comptable", "assistant comptable", "gestionnaire comptable", "collaborateur comptable", "aide comptable"],
    queries: ["comptable", "assistant comptable", "gestionnaire comptable", "collaborateur comptable"],
  },
  {
    id: "paie",
    heads: ["gestionnaire de paie", "assistant paie", "charge de paie", "technicien paie"],
    queries: ["gestionnaire de paie", "assistant paie", "chargé de paie", "technicien paie"],
  },
  {
    id: "achats",
    heads: ["acheteur", "assistant achats", "gestionnaire achats", "charge d achats"],
    queries: ["acheteur", "assistant achats", "gestionnaire achats", "chargé d'achats"],
  },
];

/**
 * Mots de sens voisin dans un domaine : « Chef de projet IT » reconnaît « Chef de projet informatique », « digital » ou « SI ».
 * Un mot qui n'est dans aucun groupe doit être présent tel quel (« Chef de projet marketing » exige « marketing »).
 */
const GROUPS: string[][] = [
  ["it", "informatique", "si", "digital", "digitale", "numerique", "web", "applicatif", "sirh"],
  ["data", "bi", "analytics", "reporting"],
];
const groupOf = (w: string) => GROUPS.find((g) => g.includes(w));
const satisfied = (q: string, tw: Set<string>) => tw.has(q) || (groupOf(q)?.some((w) => tw.has(w)) ?? false);

const tokensOfHead = (h: string) => titleTokens(h);
const HEADS = FAMILIES.map((f) => ({ f, heads: f.heads.map((h) => ({ text: h, tokens: tokensOfHead(h), inherent: f.inherent?.some((x) => tokensOfHead(x).join() === tokensOfHead(h).join()) ?? false })) }));

/** Les mots de `seq` se suivent-ils, dans cet ordre, dans `tokens` ? Renvoie la position du premier, ou -1. */
function find(tokens: string[], seq: string[]): number {
  if (!seq.length) return -1;
  for (let i = 0; i + seq.length <= tokens.length; i++) if (seq.every((w, k) => tokens[i + k] === w)) return i;
  return -1;
}

export type RoleSpec = {
  family: Family;
  /** Mots du poste saisi (sans mots vides). */
  tokens: string[];
  /** Ce qui précise le domaine (« Data », « IT », « marketing ») : sans les mots génériques ni l'intitulé lui-même. */
  qualifiers: string[];
};

/** Le poste saisi appartient-il à une famille connue ? L'intitulé le plus long qui s'y trouve décide. */
export function parseRole(role: string): RoleSpec | null {
  const tokens = titleTokens(role);
  let best: { family: Family; head: string[]; at: number } | null = null;
  for (const { f, heads } of HEADS) for (const h of heads) {
    const at = find(tokens, h.tokens);
    if (at >= 0 && (!best || h.tokens.length > best.head.length)) best = { family: f, head: h.tokens, at };
  }
  if (!best) return null;
  const rest = tokens.filter((_, i) => i < best!.at || i >= best!.at + best!.head.length);
  const qualifiers = [...new Set(rest.filter((w) => !GENERIC.has(w) && !STOP.has(w)))];
  return { family: best.family, tokens, qualifiers };
}

export type FamilyMatch = {
  /** 1 : le titre reprend tous les mots du poste saisi ; 0,9 : un intitulé équivalent. */
  score: number;
  /** Le titre ne dit ni domaine ni métier numérique : il faudra une preuve de domaine (voir `lib/role-fit.ts`). */
  needsDomain: boolean;
};

/** Le titre dit-il ce poste saisi, ou un équivalent de sa famille, avec le domaine demandé ? Null si le poste n'a pas de famille ou si le titre ne le dit pas. */
export function familyMatch(title: string, role: string, spec: RoleSpec | null = parseRole(role)): FamilyMatch | null {
  if (!spec) return null;
  const tt = titleTokens(title);
  const tw = new Set(tt);
  let inherent = false;
  let hit = false;
  for (const h of HEADS.find((x) => x.f === spec.family)!.heads) {
    if (find(tt, h.tokens) >= 0) { hit = true; if (h.inherent) inherent = true; }
  }
  if (!hit) return null;
  if (!spec.qualifiers.every((q) => satisfied(q, tw))) return null;
  const exact = spec.tokens.every((w) => tw.has(w));
  return { score: exact ? 1 : 0.9, needsDomain: !!spec.family.sector && spec.qualifiers.length === 0 && !inherent };
}

/**
 * Le titre est-il un équivalent du poste, sans regarder le domaine ? Sert au filtre large « adapté à mon profil » (`titleMatchesRoles`) : « PMO » ou « Chef de produit »
 * ne partagent aucun mot avec « Chef de projet » ou « Product Owner ».
 */
export function sameFamily(title: string, role: string): boolean {
  const spec = parseRole(role);
  if (!spec) return false;
  const tt = titleTokens(title);
  return HEADS.find((x) => x.f === spec.family)!.heads.some((h) => find(tt, h.tokens) >= 0);
}

/** Même mot ? (sans accents ni majuscules ; les mots vides ne comptent pas) */
const key = (s: string) => titleTokens(s).join(" ");

/** Combien de titres voisins au plus pour toute la recherche. */
export const MAX_FAMILY_VARIANTS = 6;

/**
 * Les titres voisins à chercher en plus des postes saisis, du plus utile au moins utile : chaque intitulé équivalent de la famille, avec le domaine saisi
 * (« Chef de projet Data » donne « Chargé de projet Data », « Responsable de projet Data »…), puis les intitulés seuls. Sans doublon avec ce qui est saisi ;
 * les domaines saisis passent chacun à tour de rôle (pas tous les titres pour le premier).
 */
export function familyQueries(roles: string[], limit = MAX_FAMILY_VARIANTS): string[] {
  const typed = new Set(roles.map(key));
  const seen = new Set(typed);
  const out: string[] = [];
  const add = (q: string) => { const k = key(q); if (k && !seen.has(k)) { seen.add(k); out.push(q); } };

  // Par famille : les domaines saisis (« data », « it »), et si un poste de la famille est saisi sans domaine, les intitulés seuls à la fin
  const byFamily = new Map<string, { family: Family; quals: string[][]; bare: boolean }>();
  for (const r of roles) {
    const spec = parseRole(r);
    if (!spec) continue;
    const e = byFamily.get(spec.family.id) ?? { family: spec.family, quals: [], bare: false };
    if (spec.qualifiers.length) { if (!e.quals.some((q) => q.join() === spec.qualifiers.join())) e.quals.push(spec.qualifiers); } else e.bare = true;
    byFamily.set(spec.family.id, e);
  }
  // Par famille : la liste principale (les intitulés avec le domaine saisi, ou tous les intitulés si aucun poste de la famille n'a de domaine) et, à la fin, les intitulés seuls
  // d'une famille dont un poste est saisi sans domaine alors que d'autres en ont un
  const mains: string[][] = [];
  const extras: string[] = [];
  for (const { family, quals, bare } of byFamily.values()) {
    if (!quals.length) { mains.push(family.queries); continue; }
    mains.push(family.queries.flatMap((head) => quals.map((q) => `${head} ${q.join(" ")}`)));
    if (bare) extras.push(...family.queries);
  }
  // Les familles à tour de rôle, pour qu'un seul métier ne prenne pas tout le budget
  for (let i = 0; out.length < limit && mains.some((l) => i < l.length); i++) for (const l of mains) if (l[i] && out.length < limit) add(l[i]);
  for (const q of extras) { if (out.length >= limit) break; add(q); }
  return out.slice(0, limit);
}
