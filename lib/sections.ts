/**
 * Les cinq entrées du menu (refonte du 30 novembre 2026) et les onglets de chacune. Logique pure, testée (tests/sections.test.ts).
 * Aucune adresse n'a changé : « Offres » réunit Recommandées, Recherche (Chercher) et Mes offres (Mes offres) ; « Suivi » réunit le tableau
 * des candidatures et les Stats (Bilan) ; « Mon profil » réunit le profil maître et Mon CV. Les anciens liens (agenda, e-mails, favoris) marchent donc encore.
 */
import { tx } from "@/lib/i18n/translate";

export type SectionId = "offres" | "suivi" | "profil";
export type Tab = { href: string; label: string };

export const SECTIONS: Record<SectionId, { label: string; tabs: Tab[]; prefixes: string[] }> = {
  offres: {
    label: tx("Offres"),
    tabs: [{ href: "/recommandees", label: tx("Recommandées") }, { href: "/recherche", label: tx("Chercher") }, { href: "/offres", label: tx("Mes offres") }],
    prefixes: ["/recommandees", "/recherche", "/offres"],
  },
  suivi: {
    label: tx("Suivi"),
    tabs: [{ href: "/suivi", label: tx("Candidatures") }, { href: "/stats", label: tx("Bilan") }],
    prefixes: ["/suivi", "/stats"],
  },
  profil: {
    label: tx("Mon profil"),
    tabs: [{ href: "/profil", label: tx("Profil") }, { href: "/mon-cv", label: tx("CV") }],
    prefixes: ["/profil", "/mon-cv", "/diagnostic"],
  },
};

const under = (path: string, prefix: string) => path === prefix || path.startsWith(prefix + "/");

/** La section d'une page (y compris ses sous-pages : une offre, un dossier, un diagnostic), ou null. */
export function sectionOf(path: string): SectionId | null {
  for (const id of Object.keys(SECTIONS) as SectionId[]) if (SECTIONS[id].prefixes.some((p) => under(path, p))) return id;
  return null;
}

/** Les onglets à montrer en haut d'une page : seulement sur la page d'un onglet elle-même, jamais sur une sous-page (une offre, le tri rapide, un dossier). */
export function tabsFor(path: string): { id: SectionId; tabs: Tab[]; current: string } | null {
  const clean = path.length > 1 ? path.replace(/\/$/, "") : path;
  for (const id of Object.keys(SECTIONS) as SectionId[]) {
    const tab = SECTIONS[id].tabs.find((t) => t.href === clean);
    if (tab) return { id, tabs: SECTIONS[id].tabs, current: tab.href };
  }
  return null;
}
