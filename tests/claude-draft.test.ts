// Mode Claude (paquet 58) : la lecture de ce que Claude écrit (lib/claude-draft.ts) et les consignes qu'il suit (lib/claude-brief.ts). Logique pure, aucun réseau.
import { readFileSync } from "node:fs";
import { ok, done } from "./helpers";
import { readExtractDraft, readAnalysisDraft, readCvDraft, readLetterDraft, readMessageDraft, clean, cleanLines } from "../lib/claude-draft";
import { BRIEF_TYPES, consignesFor, formFor } from "../lib/claude-brief";

const profile = { targets: [{ id: "data_bi", title: "Data Analyst", pitch: "" }, { id: "ba", title: "Business Analyst", pitch: "" }], rules: ["Règle un", "Règle deux"], experiences: [] };
const B = { score: 60, comment: "ok" };
const goodAnalysis = { verdict: "Une bonne cible, quelques écarts.", recommended_variant: "ba", should_apply: "oui", breakdown: { hard_skills: B, experience: B, domain: B, education: B, soft_skills: B, logistics: B } };

// ---------- textes ----------
ok("clean : caractères de contrôle, espaces de largeur nulle et espaces en trop retirés, longueur bornée", clean("  a\u0000b\u200Bc   d\r\ne  ", 100) === "abc d\ne" && clean("x".repeat(500), 20).length === 20 && clean(42, 10) === "" && clean(null, 10) === "");
ok("cleanLines : vides retirés, nombre et longueur bornés, valeurs qui ne sont pas des textes ignorées", JSON.stringify(cleanLines(["a", "", "  ", 3, "b", "ccc"], 2, 2)) === '["a","b"]' && cleanLines("pas une liste", 5, 5).length === 0);

// ---------- fiche ----------
{
  const r = readExtractDraft({ title: " Business Analyst ", company: "ACME", keywords: ["SQL", 3, ""], seniority: "", missions: "pas une liste", inconnu: "x" });
  ok("fiche : champs lus, listes nettoyées, séniorité « Non précisé » par défaut, champ inconnu ignoré", r.ok && r.value.title === "Business Analyst" && r.value.seniority === "Non précisé" && r.value.missions.length === 0 && JSON.stringify(r.value.keywords) === '["SQL"]' && !("inconnu" in r.value));
  ok("fiche : sans poste ou sans entreprise, refusée en phrase claire", !readExtractDraft({ company: "A" }).ok && !readExtractDraft({ title: "Poste" }).ok && !readExtractDraft(null).ok && !readExtractDraft([]).ok);
  const long = readExtractDraft({ title: "T".repeat(500), company: "C".repeat(500), company_context: "x".repeat(5000) });
  ok("fiche : tout est borné", long.ok && long.value.title.length === 120 && long.value.company_context.length === 1500);
}

// ---------- analyse ----------
{
  const r = readAnalysisDraft({ ...goodAnalysis, breakdown: { ...goodAnalysis.breakdown, hard_skills: { score: 140, comment: "x" }, domain: { score: -5, comment: "" } }, score: 99, recommended_template: "inconnu" }, profile);
  ok("analyse : scores bornés à 0-100, pourcentage de Claude ignoré (0, recalculé ensuite), modèle inconnu = compact", r.ok && r.value.breakdown.hard_skills.score === 100 && r.value.breakdown.domain.score === 0 && r.value.score === 0 && r.value.recommended_template === "compact");
  ok("analyse : une cible hors profil est refusée avec la liste des cibles", (() => { const x = readAnalysisDraft({ ...goodAnalysis, recommended_variant: "zzz" }, profile); return !x.ok && /data_bi, ba/.test(x.error); })());
  ok("analyse : un bloc manquant, un verdict absent, un « should_apply » faux sont refusés", !readAnalysisDraft({ ...goodAnalysis, breakdown: { hard_skills: B } }, profile).ok && !readAnalysisDraft({ ...goodAnalysis, verdict: "" }, profile).ok && !readAnalysisDraft({ ...goodAnalysis, should_apply: "peut-être" }, profile).ok && !readAnalysisDraft("x", profile).ok);
  ok("analyse : profil sans cible = n'importe quelle variante acceptée", readAnalysisDraft({ ...goodAnalysis, recommended_variant: "x" }, { targets: [] }).ok);
  ok("analyse : écarts sans texte retirés", (() => { const x = readAnalysisDraft({ ...goodAnalysis, gaps: [{ gap: "", how_to_address: "a" }, { gap: "Python", how_to_address: "b" }, "texte"] }, profile); return x.ok && x.value.gaps.length === 1 && x.value.gaps[0].gap === "Python"; })());
}

// ---------- CV ----------
{
  const cv = { headline: "Data Analyst", summary: "Un résumé de trois lignes au plus, concret.", experiences: [{ company: "SIPIM", role: "x", dates: "2026", bullets: ["Conçu des dashboards", ""] }, { company: "", role: "y", bullets: ["sans entreprise"] }, { company: "Vide", role: "z", bullets: [] }], links: [{ url: "https://x.test" }], show_photo: true, photo: "data:..." };
  const r = readCvDraft(cv);
  ok("CV : seules les expériences avec entreprise ET puce sont gardées, liens et photo de Claude ignorés", r.ok && r.value.experiences.length === 1 && r.value.experiences[0].bullets.length === 1 && !("links" in r.value) && !("show_photo" in r.value) && !JSON.stringify(r.value).includes("data:"));
  ok("CV : sans intitulé, sans résumé ou sans expérience valide, refusé", !readCvDraft({ ...cv, headline: "" }).ok && !readCvDraft({ ...cv, summary: "court" }).ok && !readCvDraft({ ...cv, experiences: [] }).ok && !readCvDraft(7).ok);
  ok("CV : listes absentes = listes vides (jamais d'erreur de forme plus loin)", (() => { const x = readCvDraft({ headline: "Poste", summary: "Un résumé assez long pour passer.", experiences: [{ company: "A", role: "r", dates: "d", bullets: ["b"] }] }); return x.ok && Array.isArray(x.value.education) && Array.isArray(x.value.skills) && Array.isArray(x.value.projects) && Array.isArray(x.value.certifications) && Array.isArray(x.value.notes_for_candidate) && x.value.languages === ""; })());
}

// ---------- lettre et message ----------
{
  const l = readLetterDraft({ paragraphs: ["un", "deux", "trois", "quatre"], subject: "S" });
  ok("lettre : salutation et formule par défaut, quatre paragraphes lus", l.ok && l.value.greeting === "Madame, Monsieur," && l.value.signoff === "Cordialement," && l.value.paragraphs.length === 4);
  ok("lettre : un seul paragraphe ou pas d'objet = refusée", !readLetterDraft({ paragraphs: ["un"] }).ok && !readLetterDraft(null).ok);
  const m = readMessageDraft({ paragraphs: ["a", "b", "c"] });
  ok("message : salutation par défaut, paragraphes lus ; vide refusé", m.ok && m.value.greeting === "Bonjour," && m.value.paragraphs.length === 3 && !readMessageDraft({ paragraphs: [] }).ok);
}

// ---------- consignes et formes ----------
{
  for (const t of BRIEF_TYPES) {
    const txt = consignesFor(t, { honesty: "HONNÊTETÉ-TEXTE", profile, variant: "ba" });
    ok(`consignes « ${t} » : texte non vide ; le code qui contrôle ensuite est dit pour les documents`, txt.length > 300 && (["fiche", "analyse", "preparation"].includes(t) || /Le code de JobPilot contrôle/.test(txt)));
  }
  ok("consignes CV : titre = intitulé de l'offre, toutes les formations, rien d'inventé, règles du profil recopiées, cible nommée", (() => { const c = consignesFor("cv", { honesty: "H", profile, variant: "ba" }); return /headline : l'intitulé de l'offre, mot pour mot/.test(c) && /TOUTES les formations/.test(c) && /N'ajoute JAMAIS un résultat/.test(c) && c.includes("Règle un / Règle deux") && c.includes("Business Analyst"); })());
  ok("consignes analyse : le pourcentage est dit calculé par le code, pas écrit par Claude", /CALCULÉ par le code/.test(consignesFor("analyse", { honesty: "H", profile })));
  ok("consignes : l'honnêteté du profil est ajoutée", consignesFor("cv", { honesty: "HONNÊTETÉ-TEXTE", profile }).includes("HONNÊTETÉ-TEXTE"));
  ok("consignes message : reprises du fichier du message (MP)", /MESSAGE PRIVÉ/.test(consignesFor("message", { honesty: "H", profile })));
  ok("consignes candidature spontanée : la variante sans annonce est utilisée", /spontanée/i.test(consignesFor("lettre", { honesty: "H", profile, offer: { spontaneous: { variant: "ba" } } as never })));
  // Une forme remplie a minima passe la lecture : le modèle d'exemple donné à Claude est valide
  const f = (t: (typeof BRIEF_TYPES)[number]) => formFor(t) as Record<string, any>;
  ok("forme « fiche » : un exemple rempli est accepté", readExtractDraft({ ...f("fiche"), title: "Poste", company: "Société" }).ok);
  ok("forme « analyse » : un exemple rempli est accepté", readAnalysisDraft({ ...f("analyse"), verdict: "Une bonne cible, quelques écarts.", recommended_variant: "ba", should_apply: "oui" }, profile).ok);
  ok("forme « cv » : un exemple rempli est accepté", readCvDraft({ ...f("cv"), headline: "Poste", summary: "Un résumé assez long pour passer.", experiences: [{ company: "A", role: "r", dates: "d", bullets: ["b"] }] }).ok);
  ok("forme « lettre » et « message » : les exemples remplis sont acceptés", readLetterDraft({ ...f("lettre"), paragraphs: ["a", "b", "c", "d"] }).ok && readMessageDraft({ ...f("message"), paragraphs: ["a", "b", "c"] }).ok);
}

// ---------- lib/ai.ts : le texte de Claude passe par les mêmes fonctions que celui de l'IA ----------
{
  const ai = readFileSync("lib/ai.ts", "utf8");
  ok("lib/ai.ts : les cinq fonctions acceptent un brouillon et ne l'utilisent qu'à la place de l'appel d'IA", /extractOffer\(text: string, url\?: string, draft\?: OfferExtract\)/.test(ai) && /const extracted = draft \?\? await structured/.test(ai) && /const a = draft \?\? await structured/.test(ai) && /const cv = draft \?\? await structured/.test(ai) && /const raw = draft \?\? await structured<LetterRaw>/.test(ai) && /const raw = draft \?\? await structured<MessageRaw>/.test(ai));
  ok("lib/claude-draft.ts : aucune IA, aucun réseau, aucune base", !/structured|fetch\(|supabase|from "\.\/llm"/.test(readFileSync("lib/claude-draft.ts", "utf8")));
  const actions = readFileSync("lib/mcp/actions.ts", "utf8");
  ok("actions : sans fiche + analyse (ou sans contenu), la limite d'IA et le quota restent comptés", /if \(!\(ficheDraft && analyseDraft\)\)/.test(actions) && /if \(!written\)/.test(actions));
}
done();
