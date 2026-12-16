import type { SearchZone } from "./types";

/**
 * Pages de recherche des sites d'emploi, préremplies avec un poste et un lieu (aucun accès à leurs données : la personne les ouvre elle-même).
 * Partagé par « Chercher sur les sites d'emploi » et par les Alertes de Recherche (logique pure, `tests/alerts.test.ts`).
 * `days` vide : aucune limite de date (la période est décochée dans Recherche, ou c'est une alerte : elle ne porte pas de date).
 */
export type Site = { name: string; url: (q: string, where: string, days: string) => string };
const enc = encodeURIComponent;

export const SITES: Site[] = [
  { name: "Indeed", url: (q, l, d) => `https://fr.indeed.com/jobs?q=${enc(q)}&l=${enc(l)}${d ? `&fromage=${d}` : ""}` },
  { name: "LinkedIn", url: (q, l, d) => `https://www.linkedin.com/jobs/search/?keywords=${enc(q)}&location=${enc(l || "France")}${d ? `&f_TPR=r${Number(d) * 86400}` : ""}` },
  { name: "HelloWork", url: (q, l) => `https://www.hellowork.com/fr-fr/emploi/recherche.html?k=${enc(q)}&l=${enc(l)}` },
  { name: "Welcome to the Jungle", url: (q, l) => `https://www.welcometothejungle.com/fr/jobs?query=${enc(q)}&aroundQuery=${enc(l)}` },
  { name: "Meteojob", url: (q, l) => `https://www.meteojob.com/jobs?what=${enc(q)}&where=${enc(l)}` },
  { name: "APEC", url: (q) => `https://www.apec.fr/candidat/recherche-emploi.html/emploi?motsCles=${enc(q)}` },
  { name: "France Travail", url: (q) => `https://candidat.francetravail.fr/offres/recherche?motsCles=${enc(q)}` },
];

/** Le lieu envoyé aux sites : la première ville, sinon le premier département, sinon rien (France entière). */
export function searchWhere(zone: SearchZone | null | undefined): string {
  return zone?.scope === "ville" ? zone.cities[0]?.name ?? "" : zone?.scope === "departement" ? zone.departments[0]?.name ?? "" : "";
}

/** La période de Recherche (« 1 », « 3 », « 7 », « 14 », « 31 », « 0 » = aucune) en nombre de jours pour les sites (vide = aucune limite). */
export function sinceDays(days: string): string {
  return days === "0" ? "" : days === "1" ? "1" : days === "3" ? "3" : days === "7" ? "7" : days === "31" ? "30" : "14";
}

export const siteByName = (name: string): Site | undefined => SITES.find((s) => s.name === name);
