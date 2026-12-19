/**
 * Mode Claude (paquet 58, 19 décembre 2026) : Claude écrit lui-même la fiche d'une offre, son analyse, le CV, la lettre et le message, à la place de l'IA gratuite
 * de l'appli (souvent saturée) ; Juliana : « je m'en fous de la limite IA, c'est toi qui prends la place ».
 *
 * Ce fichier ne fait que LIRE ce que Claude envoie (logique pure, aucun accès réseau ni base) : formes vérifiées, textes bornés, caractères de contrôle retirés,
 * champs inconnus ignorés (jamais de lien, de photo ni de pourcentage venus de Claude). Le texte lu passe ensuite par EXACTEMENT les mêmes fonctions que celui de l'IA
 * gratuite (`extractOffer`, `analyzeOffer`, `generateCv`, `generateLetter`, `generateMessage` de lib/ai.ts, paramètre `draft`) : faits du profil remis par le code,
 * chiffres et résultats non écrits au profil retirés ou signalés, titre aligné sur l'offre, liens du profil, page A4. Le contrôle ne dépend donc pas de qui a écrit.
 *
 * Le pourcentage d'une analyse n'est JAMAIS celui que Claude écrit : `analyzeOffer` le recalcule d'après les six blocs (mêmes poids que pour l'IA gratuite).
 */
import type { CvDoc, OfferAnalysis, OfferExtract, PrepDoc, Profile } from "./types";
import { TEMPLATES } from "./types";

export type Draft<T> = { ok: true; value: T } | { ok: false; error: string };

/** La lettre et le message tels que l'IA les rend avant mise en forme (lib/ai.ts, lib/direct-message.ts). */
export type LetterRaw = { subject: string; greeting: string; paragraphs: string[]; signoff: string; notes_for_candidate: string[] };
export type MessageRaw = { greeting: string; paragraphs: string[]; notes_for_candidate: string[] };

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200F\u2028\u2029\uFEFF]/g;

/** Un texte propre, borné. */
export function clean(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/\r\n?/g, "\n").replace(CONTROL, "").replace(/[ \t]+/g, " ").trim().slice(0, max) : "";
}
/** Une liste de textes propres, sans vides, bornée en nombre et en longueur. */
export function cleanLines(v: unknown, maxItems: number, maxLen: number): string[] {
  return (Array.isArray(v) ? v : []).map((x) => clean(x, maxLen)).filter(Boolean).slice(0, maxItems);
}
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const fail = <T>(error: string): Draft<T> => ({ ok: false, error });

// ---------- Fiche de l'offre ----------

export function readExtractDraft(raw: unknown): Draft<OfferExtract> {
  if (!isObj(raw)) return fail("`fiche` doit être un objet (voir consignes_redaction, type « fiche »).");
  const title = clean(raw.title, 120);
  const company = clean(raw.company, 120);
  if (title.length < 2) return fail("`fiche.title` manque : l'intitulé du poste tel qu'écrit dans l'annonce.");
  if (company.length < 2) return fail("`fiche.company` manque : le nom de l'entreprise (« Non spécifié » si l'annonce ne le donne vraiment pas).");
  return {
    ok: true,
    value: {
      title,
      company,
      location: clean(raw.location, 120),
      contract: clean(raw.contract, 60),
      remote: clean(raw.remote, 60),
      seniority: clean(raw.seniority, 160) || "Non précisé",
      salary: clean(raw.salary, 120),
      domain: clean(raw.domain, 120),
      company_context: clean(raw.company_context, 1500),
      missions: cleanLines(raw.missions, 30, 300),
      must_have: cleanLines(raw.must_have, 30, 300),
      nice_to_have: cleanLines(raw.nice_to_have, 30, 300),
      soft_skills: cleanLines(raw.soft_skills, 20, 120),
      keywords: cleanLines(raw.keywords, 30, 90),
      red_flags: cleanLines(raw.red_flags, 15, 300),
    },
  };
}

// ---------- Analyse ----------

const BLOCKS = ["hard_skills", "experience", "domain", "education", "soft_skills", "logistics"] as const;
const TEMPLATE_IDS: readonly string[] = TEMPLATES.map((t) => t.id);
const APPLY = ["oui", "oui_avec_effort", "non"] as const;

export function readAnalysisDraft(raw: unknown, profile: Pick<Profile, "targets">): Draft<OfferAnalysis> {
  if (!isObj(raw)) return fail("`analyse` doit être un objet (voir consignes_redaction, type « analyse »).");
  if (!isObj(raw.breakdown)) return fail("`analyse.breakdown` manque : les six blocs hard_skills, experience, domain, education, soft_skills, logistics, chacun { score: 0 à 100, comment }.");
  const breakdown = {} as OfferAnalysis["breakdown"];
  for (const k of BLOCKS) {
    const b = (raw.breakdown as Record<string, unknown>)[k];
    const score = isObj(b) ? Number(b.score) : NaN;
    if (!isObj(b) || !Number.isFinite(score)) return fail(`\`analyse.breakdown.${k}\` manque ou n'a pas de score (nombre de 0 à 100).`);
    breakdown[k] = { score: Math.min(100, Math.max(0, Math.round(score))), comment: clean(b.comment, 300) };
  }
  const verdict = clean(raw.verdict, 700);
  if (verdict.length < 10) return fail("`analyse.verdict` manque : 2 phrases, est-ce une bonne cible et pourquoi.");
  const ids = profile.targets.map((t) => t.id);
  const variant = clean(raw.recommended_variant, 60);
  if (ids.length && !ids.includes(variant)) return fail(`\`analyse.recommended_variant\` doit être l'une des cibles du profil : ${ids.join(", ")}.`);
  const apply = clean(raw.should_apply, 20);
  if (!(APPLY as readonly string[]).includes(apply)) return fail("`analyse.should_apply` doit valoir oui, oui_avec_effort ou non.");
  const template = clean(raw.recommended_template, 20);
  const gaps = (Array.isArray(raw.gaps) ? raw.gaps : [])
    .filter(isObj)
    .map((g) => ({ gap: clean(g.gap, 300), how_to_address: clean(g.how_to_address, 400) }))
    .filter((g) => g.gap)
    .slice(0, 10);
  return {
    ok: true,
    value: {
      score: 0, // recalculé par analyzeOffer d'après les six blocs
      verdict,
      recommended_variant: variant,
      company_type: clean(raw.company_type, 60),
      recommended_template: (TEMPLATE_IDS.includes(template) ? template : "compact") as OfferAnalysis["recommended_template"],
      template_reason: clean(raw.template_reason, 300),
      breakdown,
      matched_keywords: cleanLines(raw.matched_keywords, 30, 90),
      missing_keywords: cleanLines(raw.missing_keywords, 30, 90),
      strengths: cleanLines(raw.strengths, 8, 300),
      gaps,
      should_apply: apply as OfferAnalysis["should_apply"],
      questions_to_expect: cleanLines(raw.questions_to_expect, 8, 300),
    },
  };
}

// ---------- CV ----------

export function readCvDraft(raw: unknown): Draft<CvDoc> {
  if (!isObj(raw)) return fail("`contenu` doit être un objet (voir consignes_redaction, type « cv »).");
  const headline = clean(raw.headline, 120);
  const summary = clean(raw.summary, 800);
  if (headline.length < 2) return fail("`contenu.headline` manque : l'intitulé de l'offre, mot pour mot.");
  if (summary.length < 20) return fail("`contenu.summary` manque : 3 lignes au plus.");
  const experiences = (Array.isArray(raw.experiences) ? raw.experiences : [])
    .filter(isObj)
    .map((e) => ({ company: clean(e.company, 120), role: clean(e.role, 120), location: clean(e.location, 80), dates: clean(e.dates, 60), bullets: cleanLines(e.bullets, 6, 420) }))
    .filter((e) => e.company && e.bullets.length)
    .slice(0, 8);
  if (!experiences.length) return fail("`contenu.experiences` doit contenir au moins une expérience du profil avec { company, role, location, dates, bullets }.");
  const education = (Array.isArray(raw.education) ? raw.education : [])
    .filter(isObj)
    .map((e) => ({ degree: clean(e.degree, 160), school: clean(e.school, 120), dates: clean(e.dates, 40) }))
    .filter((e) => e.degree)
    .slice(0, 10);
  const skills = (Array.isArray(raw.skills) ? raw.skills : [])
    .filter(isObj)
    .map((s) => ({ label: clean(s.label, 60), items: clean(s.items, 400) }))
    .filter((s) => s.label && s.items)
    .slice(0, 8);
  const projects = (Array.isArray(raw.projects) ? raw.projects : [])
    .filter(isObj)
    .map((p) => ({ name: clean(p.name, 100), description: clean(p.description, 300) }))
    .filter((p) => p.name)
    .slice(0, 4);
  return {
    ok: true,
    value: {
      headline,
      summary,
      experiences,
      education,
      skills,
      projects,
      certifications: cleanLines(raw.certifications, 10, 160),
      languages: clean(raw.languages, 200),
      ...(clean(raw.extras, 200) ? { extras: clean(raw.extras, 200) } : {}),
      ats_keywords_used: cleanLines(raw.ats_keywords_used, 30, 90),
      notes_for_candidate: cleanLines(raw.notes_for_candidate, 12, 400),
    },
  };
}

// ---------- Préparation d'entretien ----------

export function readPrepDraft(raw: unknown): Draft<PrepDoc> {
  if (!isObj(raw)) return fail("`contenu` doit être un objet (voir consignes_redaction, type « preparation »).");
  const pitch = clean(raw.pitch_60s, 1500);
  if (pitch.length < 60) return fail("`contenu.pitch_60s` manque : la présentation orale de 60 secondes, à la première personne (130 à 160 mots).");
  const questions = (Array.isArray(raw.likely_questions) ? raw.likely_questions : [])
    .filter(isObj)
    .map((q) => ({ question: clean(q.question, 300), angle: clean(q.angle, 600) }))
    .filter((q) => q.question && q.angle)
    .slice(0, 10);
  if (questions.length < 3) return fail("`contenu.likely_questions` doit contenir au moins 3 questions avec { question, angle }.");
  const toAsk = cleanLines(raw.questions_to_ask, 8, 300);
  if (toAsk.length < 2) return fail("`contenu.questions_to_ask` doit contenir au moins 2 questions à poser au recruteur.");
  return { ok: true, value: { pitch_60s: pitch, likely_questions: questions, questions_to_ask: toAsk, company_research_todo: cleanLines(raw.company_research_todo, 8, 300) } };
}

// ---------- Lettre et message ----------

export function readLetterDraft(raw: unknown): Draft<LetterRaw> {
  if (!isObj(raw)) return fail("`contenu` doit être un objet (voir consignes_redaction, type « lettre »).");
  const paragraphs = cleanLines(raw.paragraphs, 8, 1400);
  if (paragraphs.length < 2) return fail("`contenu.paragraphs` doit contenir les paragraphes de la lettre (4 attendus), sans salutation ni formule finale.");
  return {
    ok: true,
    value: {
      subject: clean(raw.subject, 200),
      greeting: clean(raw.greeting, 120) || "Madame, Monsieur,",
      paragraphs,
      signoff: clean(raw.signoff, 80) || "Cordialement,",
      notes_for_candidate: cleanLines(raw.notes_for_candidate, 12, 400),
    },
  };
}

export function readMessageDraft(raw: unknown): Draft<MessageRaw> {
  if (!isObj(raw)) return fail("`contenu` doit être un objet (voir consignes_redaction, type « message »).");
  const paragraphs = cleanLines(raw.paragraphs, 6, 700);
  if (paragraphs.length < 1) return fail("`contenu.paragraphs` doit contenir les paragraphes du message (3 attendus), sans salutation ni signature.");
  return {
    ok: true,
    value: { greeting: clean(raw.greeting, 80) || "Bonjour,", paragraphs, notes_for_candidate: cleanLines(raw.notes_for_candidate, 12, 400) },
  };
}
