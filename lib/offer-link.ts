/**
 * Le lien d'une offre remplacé à la main (3 décembre 2026 ; Juliana : « dans coller l'annonce faudrait remettre le truc pour coller les liens… j'ai une
 * offre avec un lien qui ne me convient pas et je veux mettre le lien du site officiel mais impossible »). Logique pure, testée par tests/offer-link.test.ts.
 *
 * Règles : une seule adresse http(s) avec un vrai nom de site (jamais `javascript:`, `data:`, `mailto:`), sans identifiants, sans jeton de connexion
 * (un lien « magic link » d'e-mail ouvre le compte de la personne : jamais rangé), débarrassée de ses paramètres de suivi (`normalizeJobUrl`).
 * Une adresse collée sans « https:// » (« www.entreprise.fr/emploi/12 ») est complétée.
 */
import { httpUrlOrNull, isSignInLink, normalizeJobUrl } from "./fetch-offer";

export type LinkRead = { ok: true; url: string } | { ok: false; error: string };

const BARE_HOST = /^(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?(?:[/?#]|$)/i;

export function readOfferLink(raw: unknown): LinkRead {
  if (typeof raw !== "string") return { ok: false, error: "Colle l'adresse de la page de l'annonce." };
  // Guillemets, chevrons et ponctuation de fin laissés par un copier-coller (« <https://…> », « https://…. »)
  let s = raw.trim().replace(/^[<"'«(\s]+/, "").replace(/[>"'»)\s.,;]+$/, "");
  if (!s) return { ok: false, error: "Colle l'adresse de la page de l'annonce." };
  if (/\s/.test(s)) return { ok: false, error: "Une seule adresse à la fois : colle uniquement le lien de la page de l'annonce." };
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s) && BARE_HOST.test(s)) s = `https://${s}`;

  const url = httpUrlOrNull(s);
  if (!url) return { ok: false, error: "Cette adresse n'est pas valable : elle doit commencer par https:// et mener à une page web." };
  const u = new URL(url);
  if (u.username || u.password) return { ok: false, error: "Cette adresse contient un identifiant : colle l'adresse publique de l'annonce, sans identifiant." };
  if (!u.hostname.includes(".")) return { ok: false, error: "Cette adresse n'est pas valable : le nom du site est incomplet." };
  if (isSignInLink(url)) return { ok: false, error: "Ce lien ouvre ton compte sur le site (il porte un jeton de connexion). Colle l'adresse publique de l'annonce." };

  const clean = normalizeJobUrl(url);
  return { ok: true, url: clean.slice(0, 2000) };
}

/** Deux adresses désignent la même page : même adresse canonique, à la barre finale près. */
export function sameLink(a: string | null | undefined, b: string | null | undefined): boolean {
  const norm = (v: string | null | undefined) => (v ? normalizeJobUrl(v).replace(/\/+$/, "") : "");
  return norm(a) === norm(b);
}

/**
 * Lien de SUIVI d'un e-mail d'alerte (paquet 66, 20 décembre 2026 : deux offres sans bouton « Annonce » dont la seule adresse était un `engage.indeed.com/f/a/…`) :
 * il redirige vers l'annonce après avoir compté le clic, le serveur ne sait pas le lire et il n'est pas l'adresse de la page. Jamais rangé comme lien d'une offre.
 * Les liens `emails.hellowork.com` qui se décodent (`untrackUrl`) ne sont PAS concernés : `normalizeJobUrl` les ramène déjà à l'adresse réelle.
 */
export function isTrackingLink(raw: string | null | undefined): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    if (u.hostname === "engage.indeed.com") return true;
    if (u.hostname === "emails.hellowork.com" && u.pathname.startsWith("/clic/")) return normalizeJobUrl(raw) === raw;
    return false;
  } catch {
    return false;
  }
}

/** Adresse d'un agrégateur (Adzuna, Jooble) : une page de redirection que le serveur ne lit pas, pas l'annonce de l'employeur. À remplacer par le lien direct quand on le trouve. */
export function isAggregatorLink(raw: string | null | undefined): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    const host = u.hostname.replace(/^www\./, "");
    if (/(^|\.)adzuna\.[a-z.]+$/.test(host) && /^\/(?:details|land)\b/.test(u.pathname)) return true;
    if (/(^|\.)jooble\.org$/.test(host) && /^\/(?:desc|away)\b/.test(u.pathname)) return true;
    return false;
  } catch {
    return false;
  }
}
