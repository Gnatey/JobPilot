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
