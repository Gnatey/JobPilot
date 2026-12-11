/**
 * Phrases refusées (11 décembre 2026, paquet 42 ; Juliana : « prendre en compte les réponses mises dans "Autre" » : elle écarte des offres pour « anglais courant / très bon niveau »
 * ou « école », écrits en « Autre », et rien dans l'app ne lisait ces notes).
 * Une liste que LA PERSONNE règle (Réglages) : une offre dont le texte contient une de ces phrases est masquée, avec la phrase affichée comme raison.
 * Les notes « Autre » déjà écrites sont PROPOSÉES comme phrases (`noteSuggestions`), jamais activées toutes seules : « école » seul, par exemple, est trop vague pour être appliqué sans l'accord de la personne.
 * Logique pure (lue aussi par l'écran), testée par tests/refused-phrases.test.ts.
 */
import { OTHER_REASON, REJECT_REASONS } from "./types";

export const MAX_PHRASES = 20;
/** Phrases que la personne a retirées de sa liste : jamais reprises toutes seules depuis ses notes « Autre » (mémoire de ses retraits). */
export const MAX_DISMISSED = 60;
export const MAX_PHRASE_LENGTH = 60;
/** Une phrase plus courte que cela (sans accents ni ponctuation) est trop vague : « a », « ok »… */
const MIN_FOLDED = 3;

/** Sans accents, sans majuscules, ponctuation et apostrophes en espaces : « l’anglais courant » = « l anglais courant ». */
export const fold = (s: string): string =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9+#]+/g, " ").trim();

/** La liste telle qu'elle est enregistrée : texte propre, sans doublon (accents et casse ignorés), bornée. Une valeur qui n'est pas une liste de textes donne une liste vide. */
export function cleanPhrases(raw: unknown, max = MAX_PHRASES): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of raw) {
    if (typeof x !== "string") continue;
    const phrase = x.replace(/\s+/g, " ").trim().slice(0, MAX_PHRASE_LENGTH).trim();
    const key = fold(phrase);
    if (key.length < MIN_FOLDED || seen.has(key)) continue;
    seen.add(key);
    out.push(phrase);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * La première phrase de la liste que le texte contient (mots entiers, dans l'ordre ; le pluriel du dernier mot compte : « école » trouve « écoles »), ou null.
 * Rend la phrase TELLE QU'ELLE EST dans la liste, pour l'afficher comme raison.
 */
export function refusedHit(text: string, phrases: unknown): string | null {
  if (!Array.isArray(phrases) || !phrases.length || !text) return null;
  const hay = ` ${fold(text)} `;
  for (const p of phrases) {
    if (typeof p !== "string") continue;
    const key = fold(p);
    if (key.length < MIN_FOLDED) continue;
    if (hay.includes(` ${key} `) || hay.includes(` ${key}s `)) return p.trim();
  }
  return null;
}

/** Les raisons du choix habituel (« Trop senior », « Pas mon métier »…) : une note qui les répète n'apprend rien de plus. */
const REASON_WORDS = new Set([...REJECT_REASONS.flatMap((r) => [fold(r.label), fold(r.id)]), "trop senior", "pas mon metier", "offre plus disponible", "plus disponible"]);

/**
 * Les notes « Autre » déjà écrites (`reject_reason` = « autre: texte »), découpées sur « / », « ; », « , » et les retours à la ligne, comptées, sans ce qui est déjà dans la liste.
 * Les plus répétées d'abord. Proposé à la personne, jamais appliqué seul.
 */
export function noteSuggestions(reasons: (string | null | undefined)[], current: unknown, limit = 12, dismissed: unknown = []): { phrase: string; count: number }[] {
  const have = new Set([...cleanPhrases(current), ...cleanPhrases(dismissed, MAX_DISMISSED)].map(fold));
  const counts = new Map<string, { phrase: string; count: number }>();
  for (const r of reasons) {
    if (typeof r !== "string" || !r.startsWith(`${OTHER_REASON}:`)) continue;
    for (const piece of r.slice(OTHER_REASON.length + 1).split(/[\/;,\n]+/)) {
      const phrase = piece.replace(/\s+/g, " ").trim().slice(0, MAX_PHRASE_LENGTH).trim();
      const key = fold(phrase);
      if (key.length < MIN_FOLDED || have.has(key) || REASON_WORDS.has(key)) continue;
      const seen = counts.get(key);
      if (seen) seen.count++;
      else counts.set(key, { phrase, count: 1 });
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.phrase.localeCompare(b.phrase, "fr")).slice(0, limit);
}

/**
 * Parmi les propositions, celles qui peuvent entrer TOUTES SEULES dans la liste (11 décembre 2026, Juliana : « ça récupère directement ») : deux mots au moins (« anglais courant »,
 * « très bon niveau »). Un mot seul (« école ») reste une proposition à cliquer : il se trouve dans presque toutes les annonces (« diplômé d'une école ou d'une université ») et masquerait
 * la moitié des offres lues. Rend les phrases à ajouter, dans la limite de la place restante de la liste.
 */
export function directPhrases(suggestions: { phrase: string }[], current: unknown): string[] {
  const have = cleanPhrases(current);
  const room = MAX_PHRASES - have.length;
  if (room <= 0) return [];
  return suggestions.filter((s) => fold(s.phrase).split(" ").length >= 2).slice(0, room).map((s) => s.phrase);
}

