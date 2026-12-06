import { certText, contactItems, docFileName, linkItems, recentFirst, type Item } from "./cv-format";
import { cleanCvText } from "./cv-edit";
import { dedupeCert, educationDates, languagesText } from "./cv-facts";
import { linkHref } from "./link-url";
import type { Profile } from "./types";

/**
 * Le CV MAÎTRE en PDF (6 décembre 2026 ; Juliana : « un download en dessous du json dans cv maître pour pouvoir télécharger le cv maître en pdf… là ils
 * ont toutes les infos directes »). Tout ce que le profil dit de son parcours, sur autant de pages qu'il faut : AUCUNE réduction à une page
 * (pas de `FitPage`), AUCUN choix d'expériences ni de puces (`fitToPage`, `enforceFacts` et `pinProjects` ne servent qu'aux CV générés pour une offre),
 * AUCUNE IA, aucun quota. Logique pure, testée par `tests/master-pdf.test.ts` ; l'écran est `components/master-cv-sheet.tsx`.
 *
 * Ce qui n'y entre JAMAIS : les règles pour l'IA, les tâches « à compléter », la mémoire des questions réglées, les préférences (zone de recherche,
 * salaire visé, liste du jour…), l'intitulé officiel du contrat (`role_officiel`, mémoire de la personne), les étiquettes techniques des réalisations,
 * les identifiants, la photo (table à part, jamais lue ici). Ce document est celui que la personne donne à lire : seul son parcours y figure.
 */

export type MasterExperience = { company: string; role: string; dates: string; place: string; bullets: string[] };
export type MasterEducation = { degree: string; school: string; dates: string; details: string[] };
export type MasterProject = { name: string; year: string; description: string; tags: string; link: Item | null };
export type MasterDoc = {
  name: string;
  contact: Item[];
  links: Item[];
  /** Résumés par profil visé (`Profile.targets`) : l'écran les montre seulement si la personne le demande. */
  targets: { title: string; pitch: string }[];
  experiences: MasterExperience[];
  education: MasterEducation[];
  projects: MasterProject[];
  skills: { label: string; items: string }[];
  certifications: string[];
  languages: string;
  interests: string;
};

const str = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
/** Les listes du profil viennent parfois d'un JSON écrit à la main : ce qui n'est pas une liste est ignoré, jamais une erreur. */
const list = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const strings = (v: unknown): string[] => list<unknown>(v).map(str).filter(Boolean);

/** « Alternance · Santé » : ce que le profil dit du contrat et du secteur, dans cet ordre. */
const placeOf = (e: { location?: unknown; type?: unknown; sector?: unknown }): string => [str(e.location), str(e.type), str(e.sector)].filter(Boolean).join(" · ");

export function masterDoc(profile: Profile): MasterDoc {
  const id = (profile?.identity ?? {}) as Partial<Profile["identity"]>;
  const identity: Profile["identity"] = { name: str(id.name), email: str(id.email), phone: str(id.phone), city: str(id.city), mobility: str(id.mobility), availability: str(id.availability), links: list(id.links) };

  const exps = list<Profile["experiences"][number]>(profile?.experiences).map((e) => ({
    company: str(e?.company),
    role: str(e?.role),
    dates: [str(e?.start), str(e?.end)].filter(Boolean).join(" - "),
    place: placeOf(e ?? {}),
    // Toutes les réalisations, dans l'ordre du profil, mot pour mot
    bullets: list<{ text?: unknown }>(e?.achievements).map((a) => str(a?.text)).filter(Boolean),
  })).filter((e) => e.company || e.role || e.bullets.length);
  const experiences = recentFirst(exps, (e) => e.dates).map((i) => exps[i]);

  const edu = list<Profile["education"][number]>(profile?.education).map((e) => ({
    degree: str(e?.degree), school: str(e?.school), dates: educationDates({ start: str(e?.start), end: str(e?.end) }), details: strings(e?.details),
  })).filter((e) => e.degree || e.school);
  const education = recentFirst(edu, (e) => e.dates).map((i) => edu[i]);

  const projects: MasterProject[] = list<Profile["projects"][number]>(profile?.projects).map((p) => {
    const href = linkHref(str(p?.link));
    return { name: str(p?.name), year: str(p?.year), description: str(p?.description), tags: strings(p?.tags).join(", "), link: href ? { text: href.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, ""), href } : null };
  }).filter((p) => p.name || p.description);

  const skills = Object.entries((profile?.skills ?? {}) as Record<string, unknown>)
    .map(([label, items]) => ({ label: str(label), items: strings(items).join(", ") }))
    .filter((s) => s.items);

  const contact = contactItems(identity);
  if (identity.availability) contact.push({ text: `Disponibilité : ${identity.availability}` });

  const doc: MasterDoc = {
    name: identity.name,
    contact,
    links: linkItems(identity, 99), // tous les liens valides, pas les 4 d'un CV pour une offre
    targets: list<Profile["targets"][number]>(profile?.targets).map((t) => ({ title: str(t?.title), pitch: str(t?.pitch) })).filter((t) => t.title || t.pitch),
    experiences,
    education,
    projects,
    skills,
    certifications: strings(profile?.certifications).map((c) => certText(dedupeCert(c))),
    languages: languagesText(list(profile?.languages)),
    interests: strings(profile?.interests).join(", "),
  };
  return cleanCvText(doc); // tirets insécables des PDF d'origine → tiret simple (lus tels quels par les logiciels de tri)
}

/** Nom du fichier PDF : « CV_NIAPOH_Juliana_Maitre_complet » (le titre de la page le donne au navigateur). */
export const masterFileName = (identity: Pick<Profile["identity"], "name">): string =>
  docFileName("cv", { name: identity?.name ?? "", email: "", links: [] }, "Maître complet");

/** « 8 expériences, 31 réalisations, 3 formations… » : ce que le document contient, compté sur lui-même (jamais sur le profil brut). */
export function masterCounts(doc: MasterDoc): string {
  const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
  const bullets = doc.experiences.reduce((n, e) => n + e.bullets.length, 0);
  return [
    plural(doc.experiences.length, "expérience"),
    plural(bullets, "réalisation"),
    plural(doc.education.length, "formation"),
    plural(doc.projects.length, "projet"),
    plural(doc.skills.reduce((n, s) => n + s.items.split(",").filter((x) => x.trim()).length, 0), "compétence"),
  ].join(", ");
}
