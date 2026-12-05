import { stemsOf } from "./cv-guard";
import { normText } from "./profile-fix";
import type { Experience, Profile } from "./types";

/**
 * Intitulés de poste à PRÉCISION VARIABLE (30 novembre, Juliana : « changer les intitulés pour rendre mon CV plus crédible », idée venue du CV maître).
 *
 * Une expérience peut porter, en plus de `role` (l'intitulé par défaut, tel qu'il s'écrit aujourd'hui) :
 *   - `role_base` : la partie FIXE de l'intitulé (« Chargée de projet numérique ») ;
 *   - `role_precisions` : la liste AUTORISÉE de précisions (« SIRH », « AMOA & recette »…), écrites par la personne ;
 *   - `role_officiel` : l'intitulé du contrat, à titre de mémoire (jamais proposé à l'IA, mais jamais signalé comme faute s'il est écrit).
 * Sur un CV, l'intitulé s'écrit « base – précision » ; l'IA choisit la précision dans la liste selon l'offre, la base ne change jamais.
 * Sans `role_base` ni précision, l'expérience garde son intitulé unique, mot pour mot (comportement d'avant).
 *
 * **Intitulé ADAPTÉ à l'offre (5 décembre 2026, Juliana : « réécris role_base et role_precisions… afin qu'ils correspondent à l'offre mais ne diffèrent pas des missions »)** :
 * pour une expérience qui a un `role_base`, l'IA peut aussi écrire un intitulé HORS liste, base comprise, à condition que `groundedRole` l'accepte : chaque mot est appuyé
 * par ce que le profil dit de CE poste (ses intitulés autorisés, son secteur, ses réalisations et leurs étiquettes), aucun mot de niveau (senior, responsable, chef,
 * manager, directeur, lead, expert…) que ses intitulés autorisés n'ont pas déjà, 10 mots et 90 signes au plus. Sinon l'intitulé du profil est remis et signalé, comme avant.
 * C'est le CODE qui tient « ne diffère pas des missions » (un pourcentage de précision n'a aucun sens pour une IA).
 *
 * Logique pure, sans IA ni réseau (`tests/cv-roles.test.ts`). `enforceFacts` (lib/cv-facts.ts) s'en sert pour remettre tout titre qui n'est pas autorisé.
 */

/** Séparateur écrit sur le CV entre la base et la précision. */
export const ROLE_SEP = " – ";

const MAX_PRECISIONS = 12;
const MAX_LEN = 90;

type RoleFields = Pick<Experience, "role" | "role_base" | "role_precisions" | "role_officiel">;
type GroundFields = RoleFields & Partial<Pick<Experience, "sector" | "type" | "achievements">>;

const clean = (s: unknown): string => (typeof s === "string" ? s.trim().replace(/\s+/g, " ") : "");

/** La base fixe, ou "" quand l'expérience n'en a pas (un nombre ou un objet saisi par erreur dans le JSON est ignoré). */
export const baseOf = (p: RoleFields): string => clean(p.role_base).slice(0, MAX_LEN);

/** Les précisions autorisées : texte seul, sans doublon (accents et casse ignorés), bornées. Sans base, aucune. */
export function precisionsOf(p: RoleFields): string[] {
  if (!baseOf(p) || !Array.isArray(p.role_precisions)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of p.role_precisions) {
    const x = clean(raw).slice(0, MAX_LEN);
    const k = normText(x);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(x);
    if (out.length >= MAX_PRECISIONS) break;
  }
  return out;
}

/** « base – précision » */
export const joinRole = (base: string, precision: string): string => `${base}${ROLE_SEP}${precision}`;

/**
 * Les intitulés que l'IA peut écrire pour cette expérience : celui du profil d'abord (le défaut), puis « base – précision » pour chaque précision de la liste.
 * Sans doublon : une précision qui redonne le défaut ne compte qu'une fois.
 */
export function roleChoices(p: RoleFields): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (s: string) => { const k = normText(s); if (k && !seen.has(k)) { seen.add(k); out.push(s); } };
  add(clean(p.role));
  const base = baseOf(p);
  for (const x of precisionsOf(p)) add(joinRole(base, x));
  return out;
}

/** Vrai quand il y a vraiment un choix à faire (au moins deux intitulés possibles). */
export const hasRoleChoice = (p: RoleFields): boolean => roleChoices(p).length > 1;

/**
 * L'intitulé autorisé que `written` désigne, écrit comme le profil l'écrit (même séparateur, même casse), ou null s'il n'est pas autorisé.
 * Tirets, accents, majuscules et ponctuation ne comptent pas : « Chargée de projet numérique - sirh » = « Chargée de projet numérique – SIRH ».
 * L'intitulé officiel est reconnu aussi (il est vrai), mais n'est jamais proposé.
 */
export function matchRole(p: RoleFields, written: string): string | null {
  const k = normText(written);
  if (!k) return null;
  const hit = roleChoices(p).find((c) => normText(c) === k);
  if (hit) return hit;
  const official = clean(p.role_officiel);
  return official && normText(official) === k ? official : null;
}

/**
 * Parmi les intitulés possibles, le plus proche de ce que l'offre dit (mots de la précision en commun avec l'offre ; la base, la même partout, ne compte pas).
 * À égalité, ou sans mot en commun : celui du profil. Sert à remettre une expérience que l'IA avait oubliée.
 */
export function bestRole(p: RoleFields, offerStems: ReadonlySet<string>): string {
  const choices = roleChoices(p);
  if (choices.length < 2) return choices[0] ?? clean(p.role);
  const baseStems = stemsOf(baseOf(p));
  const score = (c: string) => [...stemsOf(c)].filter((x) => !baseStems.has(x) && offerStems.has(x)).length;
  let best = choices[0];
  let top = score(best);
  for (const c of choices.slice(1)) { const s = score(c); if (s > top) { best = c; top = s; } }
  return best;
}

/**
 * Choix AUTOMATIQUE de l'intitulé à la génération (5 décembre) : la précision de la liste que l'offre reprend le mieux, ou null (le défaut reste).
 * Un seul mot en commun ne suffit pas (« gestion » dans « règles de gestion » ne doit pas donner « Gestion de projet ») : il faut que l'offre reprenne
 * AU MOINS DEUX mots de la précision, ou TOUS ses mots quand elle n'en a qu'un (« Reporting », « SIRH »). Lexical : ne juge pas le sens.
 */
export function pickRole(p: RoleFields, offerStems: ReadonlySet<string>): string | null {
  const choices = roleChoices(p);
  if (choices.length < 2) return null;
  const best = bestRole(p, offerStems);
  if (normText(best) === normText(choices[0])) return null;
  // Les mots de la précision seule (ceux de la base comptent aussi : « Gestion de projet » a deux mots même sous la base « Chargée de projets »)
  const at = best.indexOf(ROLE_SEP);
  const mine = [...stemsOf(at >= 0 ? best.slice(at + ROLE_SEP.length) : best)];
  const hit = mine.filter((x) => offerStems.has(x)).length;
  return hit >= 2 || (mine.length > 0 && hit === mine.length) ? best : null;
}

/**
 * Le bloc de consigne ajouté au prompt du CV : pour chaque expérience qui a une `role_base`, ses intitulés autorisés et la liberté d'adapter l'intitulé à l'offre
 * (à condition de rester fidèle aux missions : `groundedRole` le vérifie ensuite). Vide quand aucune expérience n'a de base (le prompt reste alors exactement celui d'avant).
 */
export function roleChoicesPrompt(profile: Pick<Profile, "experiences">): string {
  const lines = (profile.experiences ?? [])
    .filter((p) => p?.company?.trim() && baseOf(p))
    .map((p) => {
      const choices = roleChoices(p);
      const period = [p.start, p.end].filter(Boolean).join(" - ");
      const listed = choices.length > 1 ? ` ; intitulés listés : ${choices.map((c) => `« ${c} »`).join(" / ")}` : "";
      return `- ${p.company.trim()}${period ? ` (${period})` : ""} : par défaut « ${choices[0]} » ; base « ${baseOf(p)} »${listed}`;
    });
  if (!lines.length) return "";
  return `INTITULÉS ADAPTÉS À L'OFFRE, exception à la règle « intitulés de poste mot pour mot » (ces expériences seulement) : pour chacune, écris le champ role avec l'intitulé qui reprend le mieux le vocabulaire de l'offre, base comprise. Conditions : (1) chaque mot de l'intitulé est appuyé par les réalisations de CE poste dans le profil (l'outil, le domaine ou le métier y est écrit) ; (2) les puces que tu gardes pour ce poste montrent ce que l'intitulé annonce, il ne diffère jamais des missions ; (3) tu ne montes jamais d'un niveau (senior, confirmé, expert, lead, responsable, chef, manager, directeur) sauf si un intitulé du poste, listé ci-dessous, le dit déjà ; (4) 10 mots et 90 signes au plus, pas de liste de mots-clés. Les intitulés listés sont toujours permis tels quels et servent de point de départ. Un intitulé qui ne respecte pas ces conditions sera remis à celui du profil. Dans le doute, prends l'intitulé par défaut.\n${lines.join("\n")}`;
}

/* ---------- Intitulé adapté à l'offre : accepté seulement s'il reste fidèle aux missions du poste ---------- */

/** Petits mots qui ne portent aucun sens (articles, liaisons) : jamais vérifiés. */
const SHORT_STOP = new Set(["de", "du", "des", "la", "le", "les", "un", "une", "et", "en", "au", "aux", "ou", "par", "sur", "pour", "of", "the", "and", "for", "to", "in", "a", "l", "d"]);
/** Mots de NIVEAU : monter d'un cran sur un CV est le piège d'un intitulé « adapté ». Permis seulement si un intitulé autorisé du poste le dit déjà. */
const LEVEL = /^(senior|confirme|confirmee|expert|experte|lead|principal|principale|responsable|directeur|directrice|director|head|manager|chef|cheffe)s?$/;
const MAX_WORDS = 10;
const wordsOf = (s: string) => normText(s).split(" ").filter(Boolean);

/** Les intitulés que la personne a AUTORISÉS pour ce poste : le défaut, la base, « base – précision ». L'intitulé officiel n'en fait pas partie (c'est une mémoire, pas un choix de CV). */
const authorizedTitles = (p: RoleFields): string[] => [clean(p.role), baseOf(p), ...precisionsOf(p)].filter(Boolean);

/** Ce que le profil dit de CE poste : ses intitulés autorisés, son secteur, son type de contrat, ses réalisations et leurs étiquettes. */
function evidenceOf(p: GroundFields): string {
  const ach = Array.isArray(p.achievements) ? p.achievements : [];
  return [...authorizedTitles(p), clean(p.sector), clean(p.type), ...ach.flatMap((a) => [clean(a?.text), ...(Array.isArray(a?.tags) ? a.tags.map(clean) : [])])].filter(Boolean).join(" ");
}

/**
 * L'intitulé adapté `written`, mis au séparateur du profil, s'il reste fidèle aux missions de ce poste ; sinon null.
 * Réservé aux expériences qui ont un `role_base` (la personne a ouvert ce choix) : sans base, l'intitulé reste mot pour mot.
 *  - chaque mot de 4 lettres ou plus doit avoir ses 4 premières lettres dans ce que le profil dit du poste (« recette » pour « recettes ») ;
 *  - chaque sigle de 2 ou 3 lettres (BI, SI, RH, ERP, SQL, SAP…) doit être écrit tel quel dans ce que le profil dit du poste ;
 *  - aucun mot de niveau que les intitulés autorisés du poste n'ont déjà (« Assistante cheffe » au contrat ne donne pas droit à « Cheffe de projet » : l'intitulé officiel ne compte pas) ;
 *  - 10 mots et 90 signes au plus (pas de bourrage de mots-clés).
 */
export function groundedRole(p: GroundFields, written: string): string | null {
  if (!baseOf(p)) return null;
  const title = clean(written).replace(/\s[-–—]\s/g, ROLE_SEP);
  if (!title || title.length > MAX_LEN) return null;
  const evidence = evidenceOf(p);
  const stems = stemsOf(evidence);
  const known = new Set(wordsOf(evidence));
  const levelOk = new Set(wordsOf(authorizedTitles(p).join(" ")).filter((w) => LEVEL.test(w)).map((w) => w.slice(0, 4)));
  let counted = 0;
  for (const w of wordsOf(title)) {
    if (w.length < 2 || SHORT_STOP.has(w)) continue;
    if (LEVEL.test(w) && !levelOk.has(w.slice(0, 4))) return null;
    if (w.length >= 4) {
      if (stemsOf(w).size === 0) continue; // mot vide (dans, pour, avec…)
      if (!stems.has(w.slice(0, 4))) return null;
    } else if (!known.has(w)) return null;
    counted++;
  }
  return counted > 0 && counted <= MAX_WORDS ? title : null;
}
