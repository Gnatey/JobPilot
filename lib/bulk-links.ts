/**
 * « Plusieurs liens d'un coup » (20 décembre 2026, paquet 69 ; Juliana : « dans analyser une offre ou autre part, pouvoir mettre des liens en masse pour les faire analyser par
 * l'automate », avec en exemple ses messages WhatsApp : un lien seul, une « annonce transférée depuis Hellowork », un titre suivi d'un lien Indeed collé deux fois).
 * Logique pure (ni réseau ni base), testée par `tests/bulk-links.test.ts` : lit un texte collé, en sort les liens http(s) SANS doublon, avec si possible le poste (et l'entreprise)
 * que le message écrit à côté, pour que la ligne rangée dans Offres & CV ne s'appelle pas « Annonce à analyser ». Le serveur refait de toute façon le vrai nettoyage et le
 * rapprochement des doublons (`planKeep`, `keepOffer`) : ici on ne fait que préparer des lignes à ranger.
 */

export type FoundLink = { url: string; title: string; company: string };
export type Found = { links: FoundLink[]; /** liens au-delà de MAX_LINKS, non pris */ over: number };

/** Au plus 40 liens par collage : chaque lien est une requête, rangée l'une après l'autre. */
export const MAX_LINKS = 40;

const URL_RE = /https?:\/\/[^\s<>"'`]+/gi;
/** « [04:02, 18/12/2026] Lady_J: » : l'en-tête d'un message WhatsApp exporté. */
const WHATSAPP = /^\s*\[\d{1,2}:\d{2}(?::\d{2})?,\s*\d{1,2}\/\d{1,2}\/\d{2,4}\]\s*[^:]{1,40}:\s*/;
/** « Annonce transférée depuis Hellowork : Poste • Entreprise • Lieu • CDI. » */
const TRANSFER = /annonce transférée depuis\s+[^:\n]{1,30}:\s*(.+?)\s+[•·]\s+(.+?)\s+[•·]\s+/i;
/** Un texte à côté d'un lien qui n'est pas un poste (consigne du site, invitation à copier le lien…). */
const NOT_A_TITLE = /copiez|copier|lien|link|voir l'offre|postuler|cliquez|accéder|retrouvez|partag|http|www\./i;
const TRAILING = /[.,;:!?)\]}»”'’]+$/;

/** Clé de comparaison de deux liens : sans « www », sans fragment, sans paramètres de suivi (utm_*, from, fbclid…), sans barre finale, en minuscules. */
export function linkKey(url: string): string {
  try {
    const u = new URL(url);
    u.hash = "";
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|from$|fbclid$|gclid$|ref$|src$|source$)/i.test(k)) u.searchParams.delete(k);
    u.searchParams.sort();
    return `${u.host.replace(/^www\./i, "")}${u.pathname.replace(/\/+$/, "")}${u.search}`.toLowerCase();
  } catch {
    return url.toLowerCase();
  }
}

const tidy = (s: string) => s.replace(/\s+/g, " ").replace(/^[\s\-–—•·:|>*_#"“”'’]+|[\s\-–—•·:|>*_#"“”'’]+$/g, "").trim();

/** Un texte court qui peut être le poste d'une offre. */
function asTitle(s: string): string {
  const t = tidy(s);
  return t.length >= 3 && t.length <= 90 && !NOT_A_TITLE.test(t) ? t : "";
}

/**
 * Les liens d'un texte collé, dans l'ordre, sans doublon. Le poste vient, dans l'ordre : de « Annonce transférée depuis … : Poste • Entreprise • … », du texte écrit AVANT le lien sur la
 * même ligne, ou de la ligne précédente quand elle ne contient que du texte court (« Data Engineer IA - F/H » puis le lien) ; une ligne de texte ne sert qu'au premier lien qui la suit.
 */
export function parseLinks(raw: string): Found {
  const links: FoundLink[] = [];
  const at = new Map<string, number>();
  let over = 0;
  let pending = ""; // dernier texte court vu avant un lien
  for (const rawLine of String(raw ?? "").split(/\r?\n/)) {
    const line = rawLine.replace(WHATSAPP, "");
    const urls = [...line.matchAll(URL_RE)].map((m) => m[0].replace(TRAILING, ""));
    const rest = tidy(line.replace(URL_RE, " "));
    if (!urls.length) {
      pending = asTitle(rest);
      continue;
    }
    let title = "";
    let company = "";
    const t = TRANSFER.exec(line);
    if (t) {
      title = asTitle(t[1]);
      company = tidy(t[2]).slice(0, 120);
    }
    if (!title) title = asTitle(rest) || pending;
    pending = "";
    for (const url of urls) {
      const key = linkKey(url);
      const known = at.get(key);
      if (known !== undefined) {
        // même lien déjà vu : on complète le poste s'il manquait
        if (!links[known].title && title) links[known].title = title;
        continue;
      }
      if (links.length >= MAX_LINKS) { over++; continue; }
      at.set(key, links.length);
      links.push({ url, title, company });
      title = ""; // le poste écrit à côté ne sert qu'au premier lien de la ligne
      company = "";
    }
  }
  return { links, over };
}
