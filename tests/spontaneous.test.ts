// Candidature spontanée (5 décembre 2026) : la fiche est écrite par le code d'après ce que la personne dit, sans annonce et sans IA ;
// la lettre et le CV savent qu'il n'y a pas d'annonce. Fetch scripté, aucune vraie IA : on vérifie ce que l'IA reçoit et ce que le code en fait.
import { readFileSync } from "node:fs";
import { ok, done } from "./helpers";

const env = process.env as Record<string, string | undefined>;
const calls: { body: Record<string, unknown> }[] = [];
let next: unknown = {};
(globalThis as unknown as { fetch: unknown }).fetch = async (_url: string, init: { body: string }) => {
  calls.push({ body: JSON.parse(init.body) });
  const body = { choices: [{ message: { content: JSON.stringify(next) }, finish_reason: "stop" }] };
  return { ok: true, status: 200, headers: { get: () => null }, json: async () => body, text: async () => JSON.stringify(body) };
};
env.GROQ_API_KEY = "q"; delete env.GEMINI_API_KEY; delete env.MISTRAL_API_KEY; delete env.ANTHROPIC_API_KEY; delete env.AI_PROVIDER;
env.AI_MAIN_CHAIN = "groq"; env.GROQ_API_BASE = "http://groq.test/openai/v1";

const sp = await import("../lib/spontaneous");
const { forPrompt } = await import("../lib/offer-fiche");
const { generateLetter, generateCv } = await import("../lib/ai");
const { EMPTY_PROFILE } = await import("../lib/empty-profile");
const sysOf = (c: { body: Record<string, unknown> }) => String(((c.body.messages as { role: string; content: string }[]) ?? []).find((m) => m.role === "system")?.content ?? "");
const userOf = (c: { body: Record<string, unknown> }) => String(((c.body.messages as { role: string; content: string }[]) ?? []).find((m) => m.role === "user")?.content ?? "");
const src = (p: string) => readFileSync(p, "utf8");

const profile = {
  ...EMPTY_PROFILE,
  identity: { ...EMPTY_PROFILE.identity, name: "Juliana Test" },
  targets: [
    { id: "ba", title: "Business Analyst / AMOA", pitch: "Recueil de besoins, recette, spécifications." },
    { id: "data_bi", title: "Data Analyst / BI", pitch: "Power BI, DAX et SQL pour le reporting et le pilotage." },
  ],
  skills: { "BI": ["Power BI", "DAX", "Tableau"], "Bases de données": ["SQL", "PostgreSQL"], "Gestion de projet": ["Jira", "Scrum"] },
  experiences: [{ id: "e1", company: "ORANO", role: "Data Analyst", start: "sept. 2022", end: "sept. 2023", achievements: [{ text: "Tableaux de bord Power BI pour la direction.", tags: [] }] }],
};

// ---------- 1. Ce que la personne saisit ----------
const good = { company: "  Klesia  ", role: "Data Analyst (H/F)", location: "Paris", contract: "CDI", contact: "Madame Dupont", text: "", link: "" };
let r = sp.readSpontaneous(good);
ok("saisie valide : entreprise et poste nettoyés, « (H/F) » retiré", r.ok && r.input.company === "Klesia" && r.input.role === "Data Analyst");
ok("sans texte ni lien : rien d'autre n'est exigé", r.ok && r.input.text === "" && r.input.link === "");
ok("l'entreprise est obligatoire", !sp.readSpontaneous({ ...good, company: "   " }).ok);
ok("« Entreprise ? » et « Non spécifié » ne sont pas une entreprise", !sp.readSpontaneous({ ...good, company: "Entreprise ?" }).ok && !sp.readSpontaneous({ ...good, company: "Non spécifié" }).ok);
ok("le poste est obligatoire", !sp.readSpontaneous({ ...good, role: "" }).ok);
ok("un poste réduit à « H/F » est refusé", !sp.readSpontaneous({ ...good, role: "(H/F)" }).ok);
r = sp.readSpontaneous({ ...good, role: "x".repeat(81) });
ok("un poste de plus de 80 signes est refusé, avec la raison (pas coupé en silence)", !r.ok && /trop long/.test(r.error));
r = sp.readSpontaneous({ ...good, text: "Une phrase courte." });
ok("un texte sur l'entreprise de moins de 80 signes est refusé, avec le nombre de signes", !r.ok && /trop court/.test(r.error) && /80/.test(r.error));
ok("un texte de 80 signes ou plus est accepté", sp.readSpontaneous({ ...good, text: "Nous concevons des logiciels de gestion pour les mutuelles et les assureurs depuis 1998." }).ok);
r = sp.readSpontaneous({ ...good, link: "klesia.fr/qui-sommes-nous" });
ok("un lien sans https:// est complété", r.ok && r.input.link.startsWith("https://klesia.fr"));
r = sp.readSpontaneous({ ...good, link: "javascript:alert(1)" });
ok("un lien qui n'est pas une page web est refusé et le message parle de la page de l'entreprise", !r.ok && !/de l'annonce/.test(r.error));
r = sp.readSpontaneous({ ...good, text: "Texte avec un caractère nul \u0000 au milieu, assez long pour passer le seuil de quatre-vingts signes au total.", contact: "a\u0000b" });
ok("le caractère nul (que PostgreSQL refuse) n'arrive pas en base", r.ok && !r.input.text.includes("\u0000") && !r.input.contact.includes("\u0000"));
ok("une saisie qui n'est pas un objet ne plante pas", !sp.readSpontaneous(null).ok && !sp.readSpontaneous("x").ok && !sp.readSpontaneous(undefined).ok);

// ---------- 2. La fiche fabriquée par le code ----------
const input = { company: "Klesia", role: "Data Analyst", location: "Paris", contract: "CDI", contact: "Madame Dupont", text: "Klesia est un groupe de protection sociale. ".repeat(10), link: "https://klesia.fr/qui-sommes-nous" };
const x = sp.buildSpontaneousExtract(input, profile);
ok("poste, entreprise, lieu et contrat sont ceux saisis", x.title === "Data Analyst" && x.company === "Klesia" && x.location === "Paris" && x.contract === "CDI");
ok("aucune mission, aucune exigence, aucun savoir-être : personne ne les a écrits", x.missions.length === 0 && x.must_have.length === 0 && x.nice_to_have.length === 0 && x.soft_skills.length === 0 && x.red_flags.length === 0);
ok("la séniorité reste « Non précisé » (ce que personne ne dit n'est pas un point négatif)", x.seniority === "Non précisé");
ok("ce que dit l'entreprise est dans company_context", x.company_context.includes("groupe de protection sociale"));
ok("la cible la plus proche du poste est choisie (Data Analyst → data_bi, pas la première)", x.spontaneous?.variant === "data_bi");
ok("le contact et la page sont gardés dans la fiche", x.spontaneous?.contact === "Madame Dupont" && x.spontaneous?.page === "https://klesia.fr/qui-sommes-nous");
ok("les mots-clés sont des compétences DU PROFIL citées par la cible : Power BI, DAX, SQL", ["Power BI", "DAX", "SQL"].every((k) => x.keywords.includes(k)));
ok("aucun mot-clé qui n'est pas au profil, ni une compétence que la cible ne cite pas (Tableau, Jira)", x.keywords.every((k) => ["Power BI", "DAX", "Tableau", "SQL", "PostgreSQL", "Jira", "Scrum"].includes(k)) && !x.keywords.includes("Jira") && !x.keywords.includes("Tableau"));
ok("« SQL » ne fait pas sortir « PostgreSQL » (mot entier seulement)", !x.keywords.includes("PostgreSQL"));
ok("Business Analyst → la cible ba", sp.pickTarget(profile, "Business Analyst") === "ba" && sp.pickTarget(profile, "Chargé d'AMOA") === "ba");
ok("poste sans rapport avec les cibles : la première cible, jamais rien", sp.pickTarget(profile, "Boulanger") === "ba");
ok("profil sans cible : null, et la fiche se fabrique quand même", sp.pickTarget({ targets: [] }, "Data Analyst") === null && sp.buildSpontaneousExtract(input, { targets: [], skills: {} }).spontaneous?.variant === undefined);
const long = sp.contextOf("mot ".repeat(2000));
ok("le texte donné aux IA est borné à 3000 signes et coupé à un mot entier", long.length <= sp.MAX_CONTEXT && !long.endsWith("mo") && long.endsWith("mot"));
ok("un texte court passe tel quel", sp.contextOf("  Bonjour   le monde  ") === "Bonjour le monde");
ok("isSpontaneous lit la fiche en base", sp.isSpontaneous(x) && !sp.isSpontaneous({ title: "x" }) && !sp.isSpontaneous(null) && !sp.isSpontaneous({ spontaneous: "oui" }));

// ---------- 3. Doublons ----------
const rows = [{ id: "a", company: "Klesia", title: "Data Analyst" }, { id: "b", company: "Autre SA", title: "Data Analyst" }];
ok("même entreprise et même poste (accents, majuscules, H/F ignorés) : la candidature existante", sp.findSpontaneous(rows, "KLÉSIA", "data analyst (H/F)") === "a");
ok("même poste chez une autre entreprise : pas un doublon", sp.findSpontaneous(rows, "Orano", "Data Analyst") === null);
ok("même entreprise, autre poste : pas un doublon", sp.findSpontaneous(rows, "Klesia", "Business Analyst") === null);
const re = sp.refillExtract(x, sp.buildSpontaneousExtract({ ...input, text: "", link: "", contact: "" }, profile));
ok("texte et lien laissés vides : l'ancien est gardé", re.company_context === x.company_context && re.spontaneous?.page === "https://klesia.fr/qui-sommes-nous");
ok("contact vidé : il est vraiment vidé (le formulaire l'affichait)", re.spontaneous?.contact === undefined);

// ---------- 4. Salutation et objet ----------
ok("« Madame Dupont » → « Madame Dupont, »", sp.spontaneousGreeting("Madame Dupont") === "Madame Dupont,");
ok("« Mme Dupont » → Madame", sp.spontaneousGreeting("Mme Dupont") === "Madame Dupont,");
ok("« M. Martin » et « Monsieur Martin » → Monsieur", sp.spontaneousGreeting("M. Martin") === "Monsieur Martin," && sp.spontaneousGreeting("Monsieur Martin") === "Monsieur Martin,");
ok("un prénom sans civilité : jamais de civilité devinée", sp.spontaneousGreeting("Sophie Martin") === "Madame, Monsieur," && sp.spontaneousGreeting("Marc Durand") === "Madame, Monsieur,");
ok("vide ou absent : « Madame, Monsieur, »", sp.spontaneousGreeting("") === "Madame, Monsieur," && sp.spontaneousGreeting(undefined) === "Madame, Monsieur,");
ok("la ponctuation de fin du contact n'est pas doublée", sp.spontaneousGreeting("Madame Dupont,") === "Madame Dupont,");
ok("l'objet de la lettre", sp.spontaneousSubject("Data Analyst") === "Candidature spontanée – Data Analyst");

// ---------- 5. Ce que les IA reçoivent ----------
const shown = JSON.stringify(forPrompt(x));
ok("les IA savent seulement qu'il n'y a pas d'annonce (spontaneous: true)", /"spontaneous":true/.test(shown));
ok("ni le contact ni l'adresse de la page ne partent vers une IA", !shown.includes("Dupont") && !shown.includes("klesia.fr"));
ok("une offre ordinaire est inchangée par forPrompt", JSON.stringify(forPrompt({ title: "x", hand: ["title"], gaps: { yes: ["a"] } })) === JSON.stringify({ title: "x" }));

next = { subject: "Candidature au poste de X", greeting: "Madame, Monsieur,", paragraphs: ["Un.", "Deux.", "Trois.", "Quatre."], signoff: "Cordialement,", notes_for_candidate: [] };
const letter = await generateLetter(profile, x, null, { headline: "Data Analyst" });
const l0 = calls[calls.length - 1];
ok("la lettre spontanée utilise sa propre consigne (« PAS d'annonce »)", /SPONTANÉE/.test(sysOf(l0)) && /PAS d'annonce/.test(sysOf(l0)) && !/Candidature au poste de <intitulé de l'annonce>/.test(sysOf(l0)));
ok("la consigne interdit de citer une annonce et d'inventer l'entreprise", /JAMAIS d'une annonce/.test(sysOf(l0)) && /n'invente RIEN sur l'entreprise/.test(sysOf(l0)));
ok("ce que l'entreprise dit d'elle-même est envoyé à l'IA", userOf(l0).includes("groupe de protection sociale"));
ok("l'objet est écrit par le code, pas par l'IA", letter.subject === "Candidature spontanée – Data Analyst");
ok("la salutation vient du contact saisi", letter.greeting === "Madame Dupont,");
ok("le destinataire est l'entreprise", letter.recipient === "Klesia");
ok("les paragraphes de l'IA sont gardés", letter.paragraphs.join("|") === "Un.|Deux.|Trois.|Quatre.");

const noContact = await generateLetter(profile, sp.buildSpontaneousExtract({ ...input, contact: "" }, profile), null, {});
ok("sans contact : « Madame, Monsieur, »", noContact.greeting === "Madame, Monsieur,");

// Une offre ordinaire garde sa consigne, son objet et sa salutation (rien ne change pour les annonces)
next = { subject: "Candidature au poste de Data Analyst", greeting: "Madame, Monsieur,", paragraphs: ["Un.", "Deux.", "Trois.", "Quatre."], signoff: "Cordialement,", notes_for_candidate: [] };
const std = await generateLetter(profile, { ...x, spontaneous: undefined }, null, {});
const s0 = calls[calls.length - 1];
ok("une offre ordinaire garde la consigne d'une lettre sur annonce", /Candidature au poste de <intitulé de l'annonce>/.test(sysOf(s0)) && !/SPONTANÉE/.test(sysOf(s0)));
ok("une offre ordinaire garde l'objet écrit par l'IA", std.subject === "Candidature au poste de Data Analyst");

next = { headline: "Data Analyst", summary: "Résumé.", experiences: [], education: [], skills: [], projects: [], certifications: [], languages: "", ats_keywords_used: [], notes_for_candidate: [] };
const cv = await generateCv(profile, x, null, "data_bi", {});
const c0 = calls[calls.length - 1];
ok("le CV d'une spontanée reçoit le bloc « CANDIDATURE SPONTANÉE »", /CANDIDATURE SPONTANÉE/.test(sysOf(c0)) && /PAS d'annonce/.test(sysOf(c0)));
ok("le CV d'une offre ordinaire ne le reçoit pas", (await generateCv(profile, { ...x, spontaneous: undefined }, null, "data_bi", {}), !/CANDIDATURE SPONTANÉE/.test(sysOf(calls[calls.length - 1]))));
ok("le titre du CV est le poste visé", cv.headline === "Data Analyst");

// ---------- 6. Câblage ----------
const route = src("app/api/offers/spontaneous/route.ts");
ok("la route de création n'appelle aucune IA et ne dépense pas le compteur du jour", !/from "@\/lib\/ai"/.test(route) && !/spendAi/.test(route) && !/structured/.test(route));
ok("la route est limitée en nombre de requêtes, juste après requireUser", /requireUser\(\);\s*await rateLimit\(supabase, "spontaneous"\)/.test(route));
ok("un lien illisible est une erreur claire, pas une candidature vide", /422/.test(route) && /Colle le texte/.test(route));
const db = src("lib/spontaneous-db.ts");
ok("le lien de l'entreprise n'est PAS rangé dans offers.url (« Vérifier les annonces » le jugerait disparu)", /url: null, source: SPONTANEOUS_SOURCE/.test(db) && /analysis: null, score: null/.test(db));
const rean = src("app/api/offers/[id]/reanalyze/route.ts");
ok("« Refaire l'analyse » refuse une candidature spontanée", /isSpontaneous\(offer\.extracted\)/.test(rean) && /409/.test(rean));
const actions = src("components/offer-actions.tsx");
ok("le bouton « Refaire l'analyse » est caché pour une spontanée", /\{!props\.spontaneous && .*Refaire l'analyse/.test(actions));
const gen = src("app/api/offers/[id]/generate/route.ts");
ok("la génération prend la cible choisie à la création", /extract\.spontaneous\?\.variant/.test(gen));
ok("accès depuis Offres & CV et depuis « Analyser une offre » (choix en haut de la page, paquet 46)", /offres\/spontanee/.test(src("app/offres/page.tsx")) && /<OfferModeTabs current="offre" \/>/.test(src("app/offres/nouvelle/page.tsx")) && /offres\/spontanee/.test(src("components/offer-mode-tabs.tsx")));

done();
