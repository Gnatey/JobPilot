import type { Profile } from "./types";
import { GENERIC, distinctive, titleTokens } from "./title-words";
import { roleAffinity } from "./fit";
import { familyMatch, parseRole, type RoleSpec } from "./role-family";

/**
 * « Cette offre dit-elle un des postes demandés, et est-elle de MON domaine ? » (logique pure, testée par tests/role-fit.test.ts).
 * 30 novembre, Juliana : « il doit regarder en sorte de sortir les meilleures offres, pas seulement piquer ici et là, un vrai travail de fond ».
 * Trois étages, sans IA (l'IA est saturée et coûte) :
 *  1. le titre dit le poste OU un équivalent de sa famille (`lib/role-family.ts`) ; un poste hors famille garde la règle d'avant ;
 *  2. un poste sans domaine (« Chef de projet ») n'a pas le même sens en BTP, en événementiel ou en informatique : il faut une preuve que l'offre est du domaine de la
 *     personne (mots du numérique dans le titre, deux dans l'extrait, ou deux compétences de son profil) ; sinon l'offre est « mise de côté », comptée et dite ;
 *  3. le classement (`rankOffer`) : poste exact avant équivalent, preuves de domaine, compatibilité avec le profil, fraîcheur.
 */

/** Mots qui disent le numérique et la donnée : le domaine d'un profil informatique ou data, quand les postes saisis n'en disent pas. */
const IT_SEED = [
  "it", "informatique", "si", "digital", "digitale", "digitalisation", "numerique", "web", "data", "bi", "analytics", "reporting", "logiciel", "application", "applicatif",
  "erp", "sap", "crm", "saas", "cloud", "cyber", "agile", "scrum", "devops", "api", "sirh", "sql", "python", "ia",
];
/** Dans un extrait d'annonce, « si » est surtout la conjonction et « it » un mot anglais : ils ne prouvent rien (ils comptent dans un TITRE). */
const TEXT_SKIP = new Set(["si", "it"]);
/** Compétences que presque toute offre de bureau cite : elles ne prouvent pas un domaine. */
const COMMON_SKILLS = new Set(["excel", "word", "powerpoint", "office", "pack office", "microsoft office", "outlook", "teams", "google sheets", "google docs", "sheets", "slack", "anglais", "english"]);

export type RoleCtx = {
  roles: string[];
  specs: (RoleSpec | null)[];
  /** Mots du domaine de la personne ; vide = pas de preuve exigée. */
  domain: Set<string>;
};

/** Ce qu'il faut savoir des postes demandés et du domaine de la personne, calculé une fois pour toutes les offres. */
export function roleContext(profile: Profile | null, roles: string[]): RoleCtx {
  const specs = roles.map((r) => parseRole(r));
  const domain = new Set<string>();
  const add = (ws: string[]) => ws.forEach((w) => w && domain.add(w));
  // Le domaine saisi dans les postes de famille sectorielle (« Chef de projet Data » : data), élargi aux mots voisins
  const typedQuals = specs.flatMap((s) => (s?.family.sector ? s.qualifiers : []));
  add(typedQuals);
  // Les métiers que la personne vise ou a faits : ils disent si son profil est du numérique
  const ownTitles = [...(profile?.targets ?? []).map((t) => t.title), ...(profile?.experiences ?? []).map((e) => e.role)].filter(Boolean);
  const ownWords = ownTitles.flatMap((t) => distinctive(titleTokens(t)));
  const itLike = [...ownWords, ...typedQuals].some((w) => IT_SEED.includes(w));
  if (itLike) add(IT_SEED);
  else add(ownWords.filter((w) => !GENERIC.has(w)));
  // Les mots voisins de chaque domaine saisi : « it » reconnaît « informatique », « digital »…
  if (domain.has("it") || domain.has("si") || domain.has("digital") || domain.has("informatique")) add(["it", "informatique", "si", "digital", "digitale", "numerique", "web"]);
  if (domain.has("data") || domain.has("bi")) add(["data", "bi", "analytics", "reporting"]);
  return { roles, specs, domain };
}

export type RoleFit = {
  /** Meilleur rapprochement avec un poste demandé : 1 poste exact, 0,9 équivalent de sa famille, sinon l'affinité de mots d'avant ; null = le titre ne dit aucun poste. */
  score: number | null;
  /** Le titre dit le poste, mais l'offre n'est pas du domaine de la personne : mise de côté. */
  aside: boolean;
  /** Preuves de domaine trouvées (mots du titre, de l'extrait, compétences du profil), pour classer. */
  signals: number;
};

export type Mode = "day" | "store";

/**
 * Un poste hors famille garde sa règle d'avant, qui n'est pas la même à la liste du jour (un mot qui dit le métier suffit) et au rangement (tous ses mots).
 * Le mot « projet » d'un poste inconnu des familles exige, comme depuis le 30 novembre au matin, « projet » ET ses autres mots.
 */
function legacy(title: string, role: string, mode: Mode): number | null {
  const tw = new Set(titleTokens(title));
  const rw = titleTokens(role);
  if (!rw.length) return null;
  if (mode === "store") { const a = roleAffinity(title, [role]); return a >= 1 ? a : null; }
  const d = distinctive(rw);
  const hit = rw.includes("projet") ? ["projet", ...d].every((w) => tw.has(w)) : (d.length ? d : rw).some((w) => tw.has(w));
  return hit ? roleAffinity(title, [role]) : null;
}

/** Le titre dit-il l'un des postes (ou un équivalent) ? Sans regarder le domaine. Sans poste demandé, tout passe en mode « day ». */
export function titleSaysRoles(title: string, roles: string[], mode: Mode = "day"): boolean {
  if (!roles.length) return mode === "day";
  return roles.some((r) => familyMatch(title, r) !== null || (parseRole(r) === null && legacy(title, r, mode) !== null));
}
/** Compatibilité : la liste du jour d'avant le 30 novembre au soir (`titleSaysDayRole` de `lib/fit.ts`). */
export const titleSaysDayRole = (title: string, roles: string[]) => titleSaysRoles(title, roles, "day");

/** Combien de mots du domaine l'offre cite : dans le titre, puis dans l'extrait (chaque mot compte une fois). */
function evidence(ctx: RoleCtx, title: string, text: string): { inTitle: number; inText: number } {
  const t = new Set(titleTokens(title).filter((w) => ctx.domain.has(w)));
  const x = new Set(titleTokens(text.slice(0, 4000)).filter((w) => ctx.domain.has(w) && !TEXT_SKIP.has(w)));
  return { inTitle: t.size, inText: x.size };
}

/** Sous ce nombre de signes, l'offre n'a pas d'extrait (alerte e-mail réduite au titre) : on ne peut pas juger son domaine, on ne l'écarte pas. */
export const MIN_TEXT = 40;

/**
 * Où en est cette offre face aux postes demandés ? `skills` : les compétences du profil que l'extrait cite (`Quick.matched`).
 * Un poste de famille qui n'a PAS de domaine dans son intitulé (« Chef de projet ») exige une preuve de domaine ; un poste qui le dit (« Chef de projet Data ») ou un
 * intitulé qui le porte déjà (« Product Owner ») n'en exige pas. Sans mot de domaine connu pour la personne, ou sans extrait à lire, rien n'est exigé.
 */
export function roleFit(ctx: RoleCtx, title: string, text: string, skills: string[], mode: Mode = "day"): RoleFit {
  if (!ctx.roles.length) return { score: mode === "day" ? 0 : null, aside: false, signals: 0 };
  let ev: { inTitle: number; inText: number } | null = null;
  const evi = () => (ev ??= evidence(ctx, title, text)); // calculé seulement si un poste en a besoin (800 offres lues à chaque liste du jour)
  const own = skills.filter((s) => !COMMON_SKILLS.has(s.toLowerCase())).length;
  const proven = () => !ctx.domain.size || text.trim().length < MIN_TEXT || evi().inTitle >= 1 || evi().inText >= 2 || own >= 2;
  let best: number | null = null;
  let aside = false;
  ctx.roles.forEach((role, i) => {
    const spec = ctx.specs[i];
    const m = spec ? familyMatch(title, role, spec) : null;
    const score = spec ? (m ? m.score : null) : legacy(title, role, mode);
    if (score == null) return;
    if (m?.needsDomain && !proven()) { aside = best == null; return; }
    if (best == null || score > best) { best = score; aside = false; }
  });
  // Les preuves ne servent qu'au classement des offres retenues : on ne les compte que pour elles
  const signals = best == null ? 0 : evi().inTitle * 2 + evi().inText + own;
  return { score: best, aside: best == null && aside, signals };
}

/** Jours depuis la publication (ou l'arrivée) : la fraîcheur départage deux offres d'égale valeur. */
const freshness = (days: number | null) => (days == null ? 0 : Math.max(0, 6 - Math.min(6, days / 2)));

/**
 * Le rang d'une offre dans la liste du jour : le poste d'abord (exact avant équivalent), puis les preuves de domaine, la compatibilité avec le profil
 * (`quickScore`, de 0 à 100) et un peu de fraîcheur. `days` : âge de l'offre en jours si on le connaît.
 */
export const rankOffer = (fit: RoleFit, profileScore: number, days: number | null) =>
  (fit.score ?? 0) * 80 + Math.min(fit.signals, 4) * 4 + profileScore + freshness(days);
