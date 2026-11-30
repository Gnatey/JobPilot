/**
 * Les critères de Recherche en UNE phrase (refonte du 30 novembre 2026) : la carte « Ma journée » la montre à la place du formulaire, qui reste
 * à un clic (« Modifier mes critères »). Logique pure, testée par tests/search-sentence.test.ts ; ne lit rien, n'enregistre rien.
 * Elle dit ce que la recherche fera VRAIMENT : chaque morceau vient d'un réglage du formulaire, rien n'est ajouté.
 */
import type { SearchZone } from "@/lib/types";

export type SentenceInput = {
  roles: string[];
  zone: SearchZone | null;
  contracts: string[];                 // codes des sources : CDI, CDD, MIS, LIB, ALT, STG ; vide = tous
  publishedWithin: string;             // « 0 » : aucune limite de date
  maxYears?: number | null;
  remoteOnly?: boolean;
  exclude?: string;
};

const CONTRACT_NAME: Record<string, string> = { CDI: "CDI", CDD: "CDD", MIS: "intérim", LIB: "freelance", ALT: "alternance", STG: "stage" };
const SINCE_TEXT: Record<string, string> = { "1": "dans les dernières 24 h", "3": "ces 3 derniers jours", "7": "ces 7 derniers jours", "14": "ces 14 derniers jours", "31": "ce dernier mois" };
const MAX_SHOWN = 3;

/** « A », « A et B », « A, B et C » ; au-delà de `max` éléments : « A, B, C et 2 autres ». */
export function listOf(items: string[], max = MAX_SHOWN): string {
  const xs = items.map((x) => x.trim()).filter(Boolean);
  if (xs.length === 0) return "";
  const shown = xs.length > max ? xs.slice(0, max) : xs;
  const rest = xs.length - shown.length;
  if (rest > 0) return `${shown.join(", ")} et ${rest} autre${rest > 1 ? "s" : ""}`;
  if (shown.length === 1) return shown[0];
  return `${shown.slice(0, -1).join(", ")} et ${shown[shown.length - 1]}`;
}

export function zonePhrase(z: SearchZone | null | undefined): string {
  if (!z || z.scope === "france") return "partout en France";
  if (z.scope === "ville") {
    const names = z.cities.map((c) => c.name);
    return names.length ? `à ${listOf(names)}` : "partout en France";
  }
  const names = z.departments.map((d) => d.name || d.code);
  if (!names.length) return "partout en France";
  return `${names.length > 1 ? "dans les départements" : "dans le département"} ${listOf(names)}`;
}

export function contractPhrase(contracts: string[]): string {
  const names = contracts.map((c) => CONTRACT_NAME[c]).filter(Boolean);
  if (!names.length) return "tous contrats (hors stage et alternance)";
  return `en ${listOf(names, 4)}`;
}

export function sincePhrase(within: string): string {
  return within === "0" ? "quelle que soit leur date" : `publiées ${SINCE_TEXT[within] ?? SINCE_TEXT["14"]}`;
}

/** Les réglages en plus (limite d'années, télétravail, mots exclus), une phrase à part ; vide s'il n'y en a aucun. */
export function extrasPhrase(c: Pick<SentenceInput, "maxYears" | "remoteOnly" | "exclude">): string {
  const parts: string[] = [];
  if (c.maxYears != null) parts.push(`pas plus de ${c.maxYears} an${c.maxYears > 1 ? "s" : ""} d'expérience demandés`);
  if (c.remoteOnly) parts.push("télétravail possible seulement");
  const words = (c.exclude ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  if (words.length) parts.push(`sans les mots ${words.slice(0, 4).map((w) => `« ${w} »`).join(", ")}`);
  return parts.length ? `Je garde : ${parts.join(", ")}.` : "";
}

/** La phrase en deux morceaux : l'essentiel (poste, lieu, contrat, période) et les réglages en plus, que l'écran peut mettre à part. Sans poste, `main` invite à en choisir un. */
export function criteriaParts(c: SentenceInput): { main: string; extra: string } {
  const roles = c.roles.map((r) => r.trim()).filter(Boolean);
  if (!roles.length) return { main: "Choisis au moins un poste pour que je prépare ta liste.", extra: "" };
  return { main: `Je cherche ${listOf(roles, 4)}, ${zonePhrase(c.zone)}, ${contractPhrase(c.contracts)}, ${sincePhrase(c.publishedWithin)}.`, extra: extrasPhrase(c) };
}

/** La phrase complète (les deux morceaux à la suite). */
export function criteriaSentence(c: SentenceInput): string {
  const { main, extra } = criteriaParts(c);
  return extra ? `${main} ${extra}` : main;
}
