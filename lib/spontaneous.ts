/**
 * Candidature spontanée (5 décembre 2026, paquet 35) : écrire à une entreprise SANS annonce, avec un CV et une lettre pour le poste que la personne vise.
 * Logique pure (aucun import serveur), testée par tests/spontaneous.test.ts ; la base est dans lib/spontaneous-db.ts, la route dans app/api/offers/spontaneous.
 *
 * Principe : une candidature spontanée est une ligne d'`offers` (source « Candidature spontanée », sans lien, sans analyse, sans score) dont la fiche
 * (`extracted`) est FABRIQUÉE PAR LE CODE d'après ce que la personne dit : le poste visé, l'entreprise, ce que l'entreprise dit d'elle-même (texte collé ou
 * page lue). Aucun appel d'IA à la création : rien n'est « extrait », donc rien ne peut être inventé (ni mission, ni exigence, ni besoin). Le CV et la
 * lettre existants (generateCv, generateLetter) lisent cette fiche ; `extracted.spontaneous` leur dit qu'il n'y a pas d'annonce.
 */
import { cleanExtractedText } from "./clean-text";
import { readOfferLink } from "./offer-link";
import { companyKey, knownCompany, titleKey } from "./offer-dups";
import { distinctive, strip, titleTokens } from "./title-words";
import type { OfferExtract, Profile } from "./types";

/** Le canal de la candidature (valeur de `offers.source` et de `applications.channel`, déjà dans la liste des canaux). */
export const SPONTANEOUS_SOURCE = "Candidature spontanée";

/** Ce que l'entreprise dit d'elle-même : sous 80 signes, rien d'utile à écrire dans une lettre. */
export const MIN_CONTEXT = 80;
/** Texte de la fiche donné aux IA (le texte entier reste rangé sur l'offre, `raw_text`). */
export const MAX_CONTEXT = 3000;
export const MAX_TEXT = 30000;
export const MAX_ROLE = 80;

export type SpontaneousInput = { company: string; role: string; location: string; contract: string; contact: string; text: string; link: string };
export type SpontaneousRead = { ok: true; input: SpontaneousInput } | { ok: false; error: string };

const oneLine = (v: unknown, max: number) => (typeof v === "string" ? cleanExtractedText(v).replace(/\s+/g, " ").trim().slice(0, max) : "");
const HF = /\s*\(?\b[hf]\s*\/\s*[hf]\b\)?/gi;

/** Ce que la personne a saisi, nettoyé et borné, ou la raison pour laquelle on ne peut pas continuer. */
export function readSpontaneous(body: unknown): SpontaneousRead {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const company = oneLine(b.company, 120);
  if (!company || !knownCompany(company)) return { ok: false, error: "Indique le nom de l'entreprise." };
  const rawRole = typeof b.role === "string" ? cleanExtractedText(b.role).replace(/\s+/g, " ").trim() : "";
  const role = rawRole.replace(HF, "").trim();
  if (!role) return { ok: false, error: "Indique le poste que tu vises." };
  if (role.length > MAX_ROLE) return { ok: false, error: `Le poste est trop long (${MAX_ROLE} signes au plus) : garde seulement l'intitulé.` };

  const text = typeof b.text === "string" ? cleanExtractedText(b.text).trim().slice(0, MAX_TEXT) : "";
  if (text && text.length < MIN_CONTEXT) {
    return { ok: false, error: `Le texte sur l'entreprise est trop court (${text.length} signes sur ${MIN_CONTEXT} au moins) : colle un paragraphe de sa présentation, ou laisse le champ vide.` };
  }

  let link = "";
  if (typeof b.link === "string" && b.link.trim()) {
    const l = readOfferLink(b.link);
    if (!l.ok) return { ok: false, error: l.error.replace("de l'annonce", "de la page de l'entreprise") };
    link = l.url;
  }

  return { ok: true, input: { company, role, location: oneLine(b.location, 80), contract: oneLine(b.contract, 40), contact: oneLine(b.contact, 80), text, link } };
}

/** Le texte de l'entreprise tel qu'on le donne aux IA : espaces nettoyés, coupé à un mot entier. */
export function contextOf(text: string): string {
  const t = text.replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
  if (t.length <= MAX_CONTEXT) return t;
  const cut = t.slice(0, MAX_CONTEXT);
  return cut.slice(0, Math.max(cut.lastIndexOf(" "), MAX_CONTEXT - 40)).trim();
}

/** La cible du profil la plus proche du poste saisi (mots du métier en commun) ; à défaut, la première. `null` si le profil n'a aucune cible. */
export function pickTarget(profile: Pick<Profile, "targets">, role: string): string | null {
  const want = new Set(distinctive(titleTokens(role)));
  let best: string | null = profile.targets[0]?.id ?? null;
  let top = 0;
  for (const t of profile.targets) {
    const hit = distinctive(titleTokens(t.title)).filter((w) => want.has(w)).length;
    if (hit > top) { top = hit; best = t.id; }
  }
  return best;
}

/**
 * Les mots-clés d'une candidature spontanée : les compétences DU PROFIL que la cible choisie (son titre, son pitch) ou le poste saisi citent.
 * Sans annonce, ce sont les seuls repères pour classer les expériences et les compétences (`offerWords`) ; rien n'est ajouté qui ne soit déjà au profil.
 */
export function spontaneousKeywords(profile: Pick<Profile, "targets" | "skills">, role: string, variant: string | null): string[] {
  const target = profile.targets.find((t) => t.id === variant);
  const hay = ` ${strip(`${role} ${target?.title ?? ""} ${target?.pitch ?? ""}`).replace(/[^a-z0-9+#]+/g, " ")} `;
  const found: string[] = [];
  for (const items of Object.values(profile.skills ?? {})) {
    for (const raw of Array.isArray(items) ? items : []) {
      const skill = typeof raw === "string" ? raw.trim() : "";
      if (skill.length < 2 || skill.length > 40) continue;
      const needle = strip(skill).replace(/[^a-z0-9+#]+/g, " ").trim();
      if (needle && hay.includes(` ${needle} `) && !found.some((f) => strip(f) === strip(skill))) found.push(skill);
    }
  }
  return found.slice(0, 12);
}

/** La fiche d'une candidature spontanée. Les missions et les exigences restent VIDES : personne ne les a écrites. */
export function buildSpontaneousExtract(input: SpontaneousInput, profile: Pick<Profile, "targets" | "skills">): OfferExtract {
  const variant = pickTarget(profile, input.role);
  return {
    title: input.role,
    company: input.company,
    location: input.location,
    contract: input.contract,
    remote: "",
    seniority: "Non précisé",
    salary: "",
    domain: "",
    company_context: contextOf(input.text),
    missions: [],
    must_have: [],
    nice_to_have: [],
    soft_skills: [],
    keywords: spontaneousKeywords(profile, input.role, variant),
    red_flags: [],
    spontaneous: { variant: variant ?? undefined, contact: input.contact || undefined, page: input.link || undefined },
  };
}

/**
 * La même candidature spontanée est saisie de nouveau (« Compléter ou corriger ») : la fiche prend ce qui vient d'être dit. Un texte ou un lien laissé vide
 * garde l'ancien (on ne perd pas ce qui était noté) ; le contact, le lieu et le contrat vidés sont vraiment vidés (le formulaire les affichait).
 */
export function refillExtract(prev: unknown, fresh: OfferExtract): OfferExtract {
  const p = (prev && typeof prev === "object" ? prev : {}) as Partial<OfferExtract>;
  return {
    ...fresh,
    company_context: fresh.company_context || (typeof p.company_context === "string" ? p.company_context : ""),
    spontaneous: { variant: fresh.spontaneous?.variant ?? p.spontaneous?.variant, contact: fresh.spontaneous?.contact, page: fresh.spontaneous?.page ?? p.spontaneous?.page },
  };
}

/** Le même poste chez la même entreprise est déjà une candidature spontanée : on la rouvre au lieu d'en écrire une deuxième. */
export function findSpontaneous(rows: { id: string; company?: string | null; title?: string | null }[], company: string, role: string): string | null {
  const c = companyKey(company), t = titleKey(role);
  return rows.find((r) => companyKey(r.company ?? "") === c && titleKey(r.title ?? "") === t)?.id ?? null;
}

/** Une offre est-elle une candidature spontanée ? (lit la fiche telle qu'elle est en base) */
export const isSpontaneous = (extracted: unknown): boolean => {
  const s = (extracted as { spontaneous?: unknown } | null | undefined)?.spontaneous;
  return !!s && typeof s === "object";
};

/** « Madame Dupont, » ou « Monsieur Martin, » quand la personne écrit la civilité ; sinon « Madame, Monsieur, » (jamais de civilité devinée d'un prénom). */
export function spontaneousGreeting(contact?: string | null): string {
  const m = /^\s*(madame|mme\.?|monsieur|mr\.?|m\.|m)\s+([^\n]{2,60})$/i.exec(contact ?? "");
  if (!m) return "Madame, Monsieur,";
  const civ = /^m(adame|me)/i.test(m[1]) ? "Madame" : "Monsieur";
  return `${civ} ${m[2].replace(/\s+/g, " ").trim().replace(/[,.;:]+$/, "")},`;
}

export const spontaneousSubject = (role: string) => `Candidature spontanée – ${role}`;

/** Consigne ajoutée à la rédaction du CV quand il n'y a pas d'annonce. */
export function spontaneousCvBlock(): string {
  return `CANDIDATURE SPONTANÉE : il n'y a PAS d'annonce. « OFFRE » donne le poste que la personne vise (title), l'entreprise, ce que l'entreprise dit d'elle-même (company_context, vide si rien n'a été collé) et des mots-clés tirés du PROFIL. headline : le poste visé, mot pour mot.
Aucune mission, aucune exigence et aucun besoin de l'entreprise ne sont connus : ne les invente pas, ne les cite pas, n'écris pas « pour répondre à vos besoins ». Choisis expériences, projets et compétences d'après le poste visé et ces mots-clés.`;
}

/** La consigne de rédaction de la lettre spontanée (le greeting et l'objet sont fixés par le code, après la rédaction). */
export function spontaneousLetterPrompt(ctx: { honesty: string; rules: string }): string {
  return `Tu rédiges une lettre de candidature SPONTANÉE française, prête à envoyer, qui sonne comme une vraie personne.
Il n'y a PAS d'annonce : aucun poste n'est forcément ouvert. La personne écrit à une entreprise pour le poste qu'elle vise. « OFFRE » donne ce poste (title), l'entreprise (company) et, si la personne l'a collé, ce que l'entreprise dit d'elle-même (company_context).
Format : 170 à 210 mots au total, QUATRE paragraphes courts (3 phrases au plus chacun), à la première personne, sans titre ni liste.
Rôle de chaque paragraphe :
1. Accroche : pourquoi CETTE entreprise, tiré UNIQUEMENT de company_context (son activité, ses produits, ses données, ce qu'elle écrit d'elle). Si company_context est vide ou ne dit rien de précis : n'invente RIEN sur l'entreprise, ouvre sur le poste visé et sur le métier de la personne, et écris dans notes_for_candidate « Ajoute une raison précise liée à l'entreprise : je n'avais rien sur elle ».
2. Première preuve : UNE réalisation du profil, la plus proche du poste visé, racontée comme une petite histoire (le contexte, ce que j'ai fait, puis le résultat SEULEMENT s'il est écrit dans le profil : sinon n'en invente aucun et termine sur ce que j'ai mis en place). Un chiffre seulement s'il existe dans le profil ou dans company_context.
3. Seconde preuve : une autre réalisation (ou un projet), puis ce que j'apporterais concrètement à une équipe comme la leur dès les premières semaines, sans prétendre connaître leurs besoins, leurs outils ni leurs projets.
4. Clôture : une à deux phrases. Je propose un échange pour voir si mon profil peut servir l'entreprise, même si aucun poste n'est ouvert aujourd'hui. La disponibilité seulement si le profil la donne. Pas de « n'hésitez pas », pas de « je me permets ».
Style :
- Montre par les faits. Évite les adjectifs de CV (« dynamique », « motivé », « passionné », « rigoureux », « force de proposition ») et les formules creuses (« enjeu majeur », « monde en constante évolution »).
- Ne parle JAMAIS d'une annonce, d'une offre, d'un poste « à pourvoir » ni d'une référence : il n'y en a pas.
- Évite les accords de genre (« ravi/ravie », « motivé/motivée ») : tourne la phrase autrement.
- greeting : « Madame, Monsieur, » et subject : « Candidature spontanée » (le code les remplace). signoff : « Cordialement, ». Le nom en signature est ajouté par la mise en page : ne l'écris nulle part.
- notes_for_candidate : ce qu'il faut vérifier ou compléter avant d'envoyer (une raison précise liée à l'entreprise, le nom d'un contact à qui écrire, un chiffre manquant).
${ctx.honesty}
Règles propres au profil : ${ctx.rules}`;
}
