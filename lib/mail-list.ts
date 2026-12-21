/**
 * Lecture de la boîte Gmail par le connecteur Claude (paquet 60, 19 décembre 2026). Logique pure, testée par tests/mail-list.test.ts.
 *
 * Contexte : le connecteur Gmail que Claude a de son côté ne sait ni chercher ni lister (il ouvre un message dont on lui donne l'identifiant). Pour traiter les alertes emploi
 * et les réponses de recruteurs sans l'IA gratuite de l'appli (souvent saturée), JobPilot lit lui-même Gmail avec le jeton de la personne (lecture seule, `lib/mcp/mail.ts`)
 * et rend à Claude des listes et des textes : c'est Claude qui trie, lit et décide. Ce fichier ne fait que construire la recherche Gmail, nettoyer les en-têtes et
 * rapprocher un e-mail des candidatures qu'il cite.
 */
import { JOB_QUERY, NOT_ROUTINE } from "./gmail";
import { companyTokens } from "./email-match";
import { domainSaysCompany, type MailLite } from "./mail-priority";
import { knownCompany } from "./offer-dups";

export const MAIL_TYPES = ["alertes", "recruteurs", "tous"] as const;
export type MailType = (typeof MAIL_TYPES)[number];

export const DEFAULT_DAYS = 2;
export const MAX_DAYS = 30;
export const DEFAULT_LIST = 30;
export const MAX_LIST = 50;
/** Texte d'un e-mail rendu en une fois (signes) ; la suite se lit avec `decalage`. */
export const MAX_TEXT = 14_000;
export const MAX_SEARCH = 200;

/** Sites d'emploi dont les e-mails sont presque toujours des alertes ou des sélections d'offres. Une liste de départ : `recherche` complète. */
export const ALERT_DOMAINS: readonly string[] = [
  "linkedin.com", "indeed.com", "indeed.fr", "hellowork.com", "welcometothejungle.com", "apec.fr", "glassdoor.com", "jooble.org", "adzuna.fr", "monster.fr",
  "cadremploi.fr", "free-work.com", "francetravail.fr", "pole-emploi.fr", "talent.com", "jobteaser.com", "meteojob.com", "regionsjob.com", "keljob.com", "choisirleservicepublic.gouv.fr",
];
const ALERT_WORDS = '(alerte OR alert OR "nouveaux emplois" OR "nouveaux jobs" OR "new jobs" OR "nouvelles offres" OR "offres d\'emploi" OR "offres pour vous" OR "jobs for you" OR "recommandé pour vous")';

/** Le texte de recherche libre de Claude : sans caractères de contrôle, espaces réduits, borné. */
export function cleanSearch(s: unknown): string {
  return String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_SEARCH);
}

/**
 * La recherche Gmail : toujours les e-mails REÇUS des `days` derniers jours (jamais les envoyés, brouillons, corbeille, spam, ni les messages de la personne à elle-même),
 * puis le filtre du type, puis les mots libres de Claude. « recruteurs » reprend la requête de la synchro de l'appli (mots de recrutement, sans promotions ni réseaux sociaux) ;
 * « alertes » ne retire PAS les promotions (les alertes de sites d'emploi y tombent souvent).
 */
export function buildQuery(o: { type?: MailType; days?: number; search?: unknown }): string {
  const days = Math.min(MAX_DAYS, Math.max(1, Math.round(o.days ?? DEFAULT_DAYS)));
  const parts = [`newer_than:${days}d`, "-in:sent", "-in:drafts", "-in:trash", "-in:spam", "-from:me", NOT_ROUTINE];
  if (o.type === "alertes") parts.push(`(${ALERT_WORDS} OR from:(${ALERT_DOMAINS.join(" OR ")}))`);
  if (o.type === "recruteurs") parts.push(JOB_QUERY, "-category:promotions", "-category:social");
  const free = cleanSearch(o.search);
  if (free) parts.push(`(${free})`);
  return parts.join(" ");
}

const CHARSETS: Record<string, string> = { "utf-8": "utf-8", utf8: "utf-8", "iso-8859-1": "windows-1252", "iso-8859-15": "windows-1252", "windows-1252": "windows-1252", "us-ascii": "utf-8" };

/** Décode les mots encodés d'un en-tête (RFC 2047 : « =?UTF-8?B?…?= ») ; tout ce qui n'est pas de ce format est rendu tel quel. */
export function decodeMimeWords(s: string): string {
  const joined = s.replace(/(\?=)\s+(=\?)/g, "$1$2"); // deux mots encodés qui se suivent ne portent pas l'espace qui les sépare
  return joined.replace(/=\?([\w-]+)\?([bBqQ])\?([^?]*)\?=/g, (whole, cs: string, enc: string, txt: string) => {
    try {
      let bytes: Uint8Array;
      if (enc.toLowerCase() === "b") bytes = Uint8Array.from(Buffer.from(txt, "base64"));
      else {
        const out: number[] = [];
        for (let i = 0; i < txt.length; i++) {
          const c = txt[i];
          if (c === "_") out.push(0x20);
          else if (c === "=" && /^[0-9a-f]{2}$/i.test(txt.slice(i + 1, i + 3))) { out.push(parseInt(txt.slice(i + 1, i + 3), 16)); i += 2; }
          else out.push(c.charCodeAt(0) & 0xff);
        }
        bytes = Uint8Array.from(out);
      }
      return new TextDecoder(CHARSETS[cs.toLowerCase()] ?? "utf-8").decode(bytes);
    } catch {
      return whole;
    }
  });
}

/** Marque que Claude écrit au début d'un élément de dossier pour dire « cet e-mail est traité » : `gmail:<identifiant>`. */
export const MARKER = (id: string) => `gmail:${id}`;

/** Identifiants Gmail déjà notés dans des éléments de dossier (texte libre) : ces e-mails sont « déjà traités ». */
export function handledIds(bodies: (string | null | undefined)[]): Set<string> {
  const out = new Set<string>();
  for (const b of bodies) for (const m of String(b ?? "").matchAll(/gmail:([0-9a-f]{8,32})/gi)) out.add(m[1].toLowerCase());
  return out;
}

export type CardRef = { id: string; company: string; title: string; status: string; client?: string | null };

const flat = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const wordsOf = (s: string) => flat(s).split(/[^a-z0-9]+/).filter(Boolean);
/** Cartes dont l'entreprise n'est plus à suivre : elles passent après les autres dans la liste. */
const CLOSED = ["refuse", "abandonne", "expiree"];

/**
 * Les candidatures que l'e-mail CITE (le nom de leur entreprise dans l'expéditeur, l'objet ou l'extrait, ou dans le domaine de l'expéditeur) : un indice pour Claude,
 * jamais une décision. Les cartes encore vivantes d'abord, 4 au plus. Mêmes règles de nom que la synchro (`lib/mail-priority.ts`) : entreprise connue, 3 lettres au moins.
 */
export function candidateCards(m: MailLite, apps: CardRef[], max = 4): CardRef[] {
  const seen = new Set(wordsOf(`${m.from} ${m.subject} ${m.snippet}`));
  const hits = apps.filter((a) =>
    [a.company, a.client ?? ""].some((name) => {
      if (!name || !knownCompany(name)) return false;
      const t = companyTokens(name);
      if (!t.length || t.join("").length < 3) return false;
      return t.every((w) => seen.has(w)) || domainSaysCompany(m.from, t);
    })
  );
  return [...hits.filter((a) => !CLOSED.includes(a.status)), ...hits.filter((a) => CLOSED.includes(a.status))].slice(0, max);
}
