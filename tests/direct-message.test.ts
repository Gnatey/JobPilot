// Message privé (MP) : un court texte à envoyer en message quand l'annonce dit « contacte-moi en MP » (12 décembre 2026, paquet 46).
// Fetch scripté, aucune vraie IA : on vérifie ce que l'IA reçoit et ce que le code en fait (salutation, signature, chiffres, longueur).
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

const dm = await import("../lib/direct-message");
const { generateMessage } = await import("../lib/ai");
const { EMPTY_PROFILE } = await import("../lib/empty-profile");
const sysOf = (c: { body: Record<string, unknown> }) => String(((c.body.messages as { role: string; content: string }[]) ?? []).find((m) => m.role === "system")?.content ?? "");
const userOf = (c: { body: Record<string, unknown> }) => String(((c.body.messages as { role: string; content: string }[]) ?? []).find((m) => m.role === "user")?.content ?? "");
const src = (p: string) => readFileSync(p, "utf8");

const profile = {
  ...EMPTY_PROFILE,
  identity: { ...EMPTY_PROFILE.identity, name: "NIAPOH Juliana" },
  rules: ["Ne jamais écrire de chiffre en pourcentage par estimation"],
  skills: { BI: ["Power BI", "DAX"], Collaboration: ["SharePoint", "Jira"] },
  experiences: [{ id: "e1", company: "SIPIM", role: "Chargée de data management", start: "janv. 2026", end: "sept. 2026", achievements: [{ text: "4 dashboards Power BI immobilier et commercial pour la direction.", tags: [] }] }],
};
const post = { title: "Business Analyst / AMOA Facturation Electronique", company: "", contract: "Freelance", location: "Paris", must_have: ["AMOA", "Power BI", "SAP SD"], keywords: ["facturation électronique"], missions: ["Analyse des processus métier"] };

// ---------- 1. Petits outils ----------
ok("prénom : « NIAPOH Juliana » donne « Juliana »", dm.firstNameOf("NIAPOH Juliana") === "Juliana");
ok("prénom : « Juliana Niapoh » donne « Juliana »", dm.firstNameOf("Juliana Niapoh") === "Juliana");
ok("prénom : sans nom, vide (pas de signature inventée)", dm.firstNameOf("") === "" && dm.firstNameOf(undefined as unknown as string) === "");
ok("mots : « l'équipe » compte pour un mot, la ponctuation pour rien", dm.wordCount("Bonjour, l'équipe — très bien !") === 4);
ok("mots : texte vide ou absent = 0", dm.wordCount("") === 0 && dm.wordCount(undefined as unknown as string) === 0);
ok("nettoyage : gras, titres et ligne « Objet : » retirés, lignes vides réduites",
  dm.cleanMessageText("## Titre\n**Bonjour**\nObjet : Candidature\n\n\n\nSuite") === "Titre\nBonjour\n\nSuite");
ok("salutation : « Bonjour, » par défaut", dm.messageGreeting(undefined) === "Bonjour," && dm.messageGreeting("") === "Bonjour," && dm.messageGreeting(42) === "Bonjour,");
ok("salutation : « Madame, Monsieur, » est remplacée (un MP n'est pas une lettre)", dm.messageGreeting("Madame, Monsieur,") === "Bonjour,");
ok("salutation : « Bonjour Marie » est gardée, avec sa virgule", dm.messageGreeting("Bonjour Marie") === "Bonjour Marie,");
ok("salutation : une phrase longue n'est pas une salutation", dm.messageGreeting("Bonjour, j'ai vu votre annonce et je voulais vous écrire pour la mission de facturation") === "Bonjour,");

// ---------- 2. Le message fini ----------
const good = {
  greeting: "Bonjour,",
  paragraphs: [
    "Je réponds à votre mission de Business Analyst / AMOA sur la facturation électronique.",
    "J'ai construit 4 dashboards Power BI pour une direction et rédigé des cahiers des charges avec recette ; je n'ai pas encore pratiqué SAP SD.",
    "Je suis disponible pour un échange et je vous envoie mon CV si vous le souhaitez.",
  ],
  notes_for_candidate: ["L'annonce dit « Pas de sous-traitance » : vérifie que tu peux intervenir en direct."],
};
let m = dm.finishMessage(good, profile, post);
ok("corps : salutation, trois paragraphes, puis le prénom, séparés par une ligne vide", m.body === ["Bonjour,", ...good.paragraphs, "Juliana"].join("\n\n"));
ok("les remarques de l'IA sont gardées", m.notes_for_candidate.includes(good.notes_for_candidate[0]));
ok("rien d'inventé : « 4 » est dans le profil, aucune alerte de chiffre", !m.notes_for_candidate.some((n) => /^Message : /.test(n)));

m = dm.finishMessage({ greeting: "Bonjour,", paragraphs: ["Bonjour,", good.paragraphs[0], good.paragraphs[1], "Cordialement,\nJuliana"], notes_for_candidate: [] }, profile, post);
ok("salutation et formule finale glissées par l'IA dans les paragraphes : retirées, jamais en double", (m.body.match(/Bonjour,/g) ?? []).length === 1 && !/Cordialement/.test(m.body) && (m.body.match(/Juliana/g) ?? []).length === 1);
m = dm.finishMessage({ greeting: "Bonjour,", paragraphs: [good.paragraphs[0], "Juliana"], notes_for_candidate: [] }, profile, post);
ok("le prénom seul, écrit par l'IA en dernier paragraphe, n'est pas répété", (m.body.match(/Juliana/g) ?? []).length === 1);
m = dm.finishMessage({ greeting: "Bonjour,", paragraphs: ["Je candidate avec 98 % de réussite sur mes recettes."], notes_for_candidate: [] }, profile, post);
ok("un chiffre que ni le profil ni l'annonce ne contiennent est signalé, étiqueté « Message », jamais retiré",
  m.notes_for_candidate.some((n) => /^Message : /.test(n) && /98/.test(n)) && /98 %/.test(m.body));
m = dm.finishMessage({ greeting: "Bonjour,", paragraphs: ["mot ".repeat(160).trim()], notes_for_candidate: [] }, profile, post);
ok("un message de plus de 150 mots reçoit une remarque, le texte n'est pas coupé", m.notes_for_candidate.some((n) => /160 mots/.test(n)) && dm.wordCount(m.body) > 160);
m = dm.finishMessage({ greeting: "Bonjour,", paragraphs: [good.paragraphs[0]], notes_for_candidate: [] }, { ...profile, identity: { ...profile.identity, name: "" } }, post);
ok("sans nom au profil : pas de signature inventée", m.body === "Bonjour,\n\n" + good.paragraphs[0]);
m = dm.finishMessage({}, profile, post);
ok("réponse de l'IA vide ou abîmée : pas de plantage, salutation et prénom seulement", m.body === "Bonjour,\n\nJuliana" && Array.isArray(m.notes_for_candidate));
m = dm.finishMessage({ greeting: 5, paragraphs: "pas une liste", notes_for_candidate: [1, null, "ok"] } as never, profile, post);
ok("types inattendus ignorés", m.body === "Bonjour,\n\nJuliana" && m.notes_for_candidate.length === 1 && m.notes_for_candidate[0] === "ok");

// ---------- 3. La consigne ----------
const p1 = dm.directMessagePrompt({ honesty: "HONESTY-TEXT", rules: "règle-du-profil" });
ok("consigne : un message privé court, pas une lettre", /MESSAGE PRIVÉ/.test(p1) && /PAS une lettre de motivation/.test(p1) && /70 à 110 mots/.test(p1));
ok("consigne : les règles d'honnêteté et celles du profil sont recopiées", p1.includes("HONESTY-TEXT") && p1.includes("règle-du-profil"));
ok("consigne : une seule réserve dans le texte, le reste dans les remarques (pas de liste d'excuses)", /UNE exigence importante/.test(p1) && /notes_for_candidate/.test(p1));
ok("consigne : jamais de tarif ni de TJM, statut freelance seulement si le profil le dit", /jamais de tarif ni de TJM/.test(p1) && /seulement si le profil dit/.test(p1));
ok("consigne : disponibilité et démarrage seulement si le profil les donne", /seulement si le profil la donne/.test(p1));
ok("consigne : la salutation et le prénom sont ajoutés par le code", /ajouté par le code/.test(p1));
ok("consigne d'une annonce : parle de l'annonce, pas de spontané", /l'annonce/.test(p1) && !/PAS d'annonce/.test(p1));
const p2 = dm.directMessagePrompt({ honesty: "H", rules: "R", spontaneous: true });
ok("consigne spontanée : pas d'annonce à citer, raison de l'entreprise seulement si elle est donnée", /Il n'y a PAS d'annonce/.test(p2) && /Ne parle JAMAIS d'une annonce/.test(p2) && /company_context/.test(p2));

// ---------- 4. De bout en bout avec une fausse IA ----------
next = { greeting: "Bonjour,", paragraphs: good.paragraphs, notes_for_candidate: good.notes_for_candidate };
calls.length = 0;
const doc = await generateMessage(profile as never, post as never, { score: 62 } as never);
ok("un seul appel d'IA", calls.length === 1);
ok("l'IA reçoit la consigne du message, le profil, l'offre et l'analyse", /MESSAGE PRIVÉ/.test(sysOf(calls[0])) && /PROFIL :/.test(userOf(calls[0])) && /OFFRE :/.test(userOf(calls[0])) && /ANALYSE :/.test(userOf(calls[0])) && /Facturation Electronique/.test(userOf(calls[0])));
ok("les règles du profil arrivent dans la consigne", /pourcentage par estimation/.test(sysOf(calls[0])));
ok("place de réponse réduite : 1 200 jetons + la marge de la chaîne (2 700), contre 4 500 pour une lettre (le budget de Groq est de 8 000 jetons par minute)", Number(calls[0].body.max_tokens ?? calls[0].body.max_completion_tokens ?? 0) === 2700);
ok("le document rendu est signé du prénom et garde les remarques", doc.body.endsWith("\n\nJuliana") && doc.notes_for_candidate.length === 1);
calls.length = 0;
await generateMessage(profile as never, { ...post, extracted: undefined, gaps: undefined, spontaneous: { variant: "ba", contact: "Mme Dupont", page: "" } } as never, null);
ok("candidature spontanée : la consigne dit qu'il n'y a pas d'annonce", /Il n'y a PAS d'annonce/.test(sysOf(calls[0])));
calls.length = 0;
await generateMessage(profile as never, { ...post, gaps: { yes: [], no: ["SAP SD"] } } as never, null);
ok("ce que la personne dit ne pas avoir fait est rappelé à l'IA", /ne PAS avoir fait/.test(userOf(calls[0])) && /SAP SD/.test(userOf(calls[0])));

// ---------- 5. Branchements (lecture du source) ----------
const route = src("app/api/offers/[id]/generate/route.ts");
ok("la route génère un message et le compte comme un document (1 action)", /"message"/.test(route) && /generateMessage\(profile, extract, offer\.analysis\)/.test(route) && /body\.kind === "cv" \? AI_COST\.cv : AI_COST\.document/.test(route));
ok("un message n'a ni modèle ni variante de CV", /variant: body\.kind === "cv" \? variant : null, template: body\.kind === "cv" \? template : letterTemplate/.test(route));
const actions = src("components/offer-actions.tsx");
ok("la fiche de l'offre a le bouton « Message (MP) » à côté de LM", /generate\("message"\)/.test(actions) && /Message \(MP\)/.test(actions) && /message: "Rédaction du message…"/.test(actions));
const view = src("components/document-view.tsx");
ok("un message s'affiche dans une zone de texte modifiable, sans feuille A4 ni PDF", /doc\.kind === "message" &&/.test(view) && /<textarea id="msg-body"/.test(view) && /doc\.kind !== "message" && <button className="btn btn-primary" onClick=\{print\}>/.test(view));
ok("« Copier » copie le texte du message (la zone de saisie n'est pas lue par innerText)", /doc\.kind === "message"\) navigator\.clipboard\.writeText\(\(content as MessageDoc\)\.body/.test(view));
ok("un message s'enregistre tout seul comme une lettre", /const editable = doc\.kind === "cv" \|\| doc\.kind === "lettre" \|\| doc\.kind === "message"/.test(view));
ok("le message porte son nom dans le dossier de l'offre, la liste des documents et le nom de fichier", /message: "Message \(MP\) généré"/.test(src("lib/dossier.ts")) && /message: "Message \(MP\)"/.test(src("components/dossier.tsx")) && /message: "Message"/.test(src("lib/cv-format.ts")));
const t = src("components/offer-mode-tabs.tsx");
ok("choix « Analyser une offre » / « Candidature spontanée » : deux liens, la page ouverte est marquée", /\/offres\/nouvelle/.test(t) && /\/offres\/spontanee/.test(t) && /aria-current/.test(t) && /Analyser une offre/.test(t) && /Candidature spontanée/.test(t));
ok("le choix est en haut des DEUX pages", /<OfferModeTabs current="offre" \/>/.test(src("app/offres/nouvelle/page.tsx")) && /<OfferModeTabs current="spontanee" \/>/.test(src("app/offres/spontanee/page.tsx")));
ok("aucune IA n'est appelée par le choix (composant sans état ni requête)", !/fetch|useState|use client/.test(t));

done();
