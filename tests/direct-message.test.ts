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
ok("nom complet : « NIAPOH Juliana » donne « Juliana Niapoh » (le nom en majuscules n'est pas crié dans un message)", dm.fullNameOf("NIAPOH Juliana") === "Juliana Niapoh");
ok("nom complet : « Juliana Niapoh » reste tel quel", dm.fullNameOf("Juliana Niapoh") === "Juliana Niapoh");
ok("nom complet : un nom déjà en minuscules n'est jamais touché (McDonald)", dm.fullNameOf("Juliana McDonald") === "Juliana McDonald");
ok("nom complet : particules et tirets (« DE LA CRUZ », « BEN-ALI », « O'BRIEN »)", dm.fullNameOf("Marie DE LA CRUZ") === "Marie De la Cruz" && dm.fullNameOf("Sara BEN-ALI") === "Sara Ben-Ali" && dm.fullNameOf("Liam O'BRIEN") === "Liam O'Brien");
ok("nom complet : un prénom composé reste entier", dm.fullNameOf("DUPONT Marie Claire") === "Marie Claire Dupont");
ok("nom complet : un seul mot = ce mot ; sans nom, vide (pas de signature inventée)", dm.fullNameOf("Juliana") === "Juliana" && dm.fullNameOf("") === "" && dm.fullNameOf(undefined as unknown as string) === "");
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
ok("corps : salutation, trois paragraphes, puis prénom et nom, séparés par une ligne vide", m.body === ["Bonjour,", ...good.paragraphs, "Juliana Niapoh"].join("\n\n"));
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
ok("réponse de l'IA vide ou abîmée : pas de plantage, salutation et signature seulement", m.body === "Bonjour,\n\nJuliana Niapoh" && Array.isArray(m.notes_for_candidate));
m = dm.finishMessage({ greeting: 5, paragraphs: "pas une liste", notes_for_candidate: [1, null, "ok"] } as never, profile, post);
ok("types inattendus ignorés", m.body === "Bonjour,\n\nJuliana Niapoh" && m.notes_for_candidate.length === 1 && m.notes_for_candidate[0] === "ok");

// Liens du profil sous la signature (12 décembre, Juliana : « ça serait bien d'avoir les liens et la fin Prénom + Nom »)
const LINKS = [
  { label: "Mémoire Deepfake (Streamlit)", url: "Streamlit" }, // adresse incomplète : jamais écrite
  { label: "GitHub", url: "https://github.com/Gnatey" },
  { label: "Projet cahier de recettes", url: "https://cahier-de-recettes.vercel.app" },
  { label: "LinkedIn", url: "https://www.linkedin.com/in/juliana-niapoh-123456" },
  { label: "LinkedIn", url: "linkedin.com/in/juliana-niapoh-123456/" }, // doublon du précédent
  { label: "Portfolio", url: "https://juliana-portfolio.netlify.app" },
  { label: "https://exemple.com/long", url: "https://exemple.com/long" },
];
const withLinks = { ...profile, identity: { ...profile.identity, links: LINKS } };
ok("liens : LinkedIn, portfolio, GitHub dans cet ordre, 3 au plus, une adresse incomplète et un doublon écartés",
  JSON.stringify(dm.messageLinks(withLinks as never)) === JSON.stringify(["LinkedIn : https://www.linkedin.com/in/juliana-niapoh-123456", "Portfolio : https://juliana-portfolio.netlify.app", "GitHub : https://github.com/Gnatey"]));
ok("liens : sans lien au profil, aucun", dm.messageLinks(profile as never).length === 0 && dm.messageLinks({ ...profile, identity: { ...profile.identity, links: undefined } } as never).length === 0);
ok("liens : un libellé qui est une adresse n'est pas répété (l'adresse seule)", dm.messageLinks({ ...profile, identity: { ...profile.identity, links: [{ label: "https://exemple.com/long", url: "https://exemple.com/long" }] } } as never)[0] === "https://exemple.com/long");
ok("liens : un lien sans libellé s'écrit seul, sans « : »", dm.messageLinks({ ...profile, identity: { ...profile.identity, links: [{ label: "", url: "github.com/Gnatey" }] } } as never)[0] === "https://github.com/Gnatey");
ok("liens : au plus le nombre demandé", dm.messageLinks(withLinks as never, "", 1).length === 1 && dm.MESSAGE_MAX_LINKS === 3);
m = dm.finishMessage(good, withLinks as never, post);
ok("corps : après les paragraphes, nom puis liens, un par ligne, dans un seul bloc",
  m.body === ["Bonjour,", ...good.paragraphs, "Juliana Niapoh\nLinkedIn : https://www.linkedin.com/in/juliana-niapoh-123456\nPortfolio : https://juliana-portfolio.netlify.app\nGitHub : https://github.com/Gnatey"].join("\n\n"));
ok("les chiffres d'une adresse (…-123456) ne déclenchent aucune alerte de chiffre", !m.notes_for_candidate.some((n) => /^Message : /.test(n)));
ok("les liens ne comptent pas dans les mots du message", !m.notes_for_candidate.some((n) => /mots/.test(n)));
m = dm.finishMessage({ greeting: "Bonjour,", paragraphs: [...good.paragraphs, "Cordialement,\nJuliana Niapoh\nLinkedIn : https://www.linkedin.com/in/autre\nhttps://github.com/Gnatey"], notes_for_candidate: [] }, withLinks as never, post);
ok("signature et adresses écrites par l'IA (formule finale, nom, liens) : retirées, ceux du profil seulement", !/Cordialement/.test(m.body) && !/\/in\/autre/.test(m.body) && (m.body.match(/Juliana Niapoh/g) ?? []).length === 1 && (m.body.match(/github\.com\/Gnatey/g) ?? []).length === 1);
m = dm.finishMessage({ greeting: "Bonjour,", paragraphs: [...good.paragraphs, "Juliana Niapoh\nhttps://www.linkedin.com/in/autre"], notes_for_candidate: [] }, withLinks as never, post);
ok("un bloc « nom + adresse » écrit par l'IA est retiré, sans emporter un vrai paragraphe", !/\/in\/autre/.test(m.body) && good.paragraphs.every((p) => m.body.includes(p)));
m = dm.finishMessage({ greeting: "Bonjour,", paragraphs: [good.paragraphs[0], "Je suis Juliana et mon site est sur https://exemple.com/moi, avec mon travail récent."], notes_for_candidate: [] }, profile, post);
ok("une phrase qui cite le prénom et une adresse n'est pas prise pour une signature", /Je suis Juliana et mon site/.test(m.body));
m = dm.finishMessage(good, { ...withLinks, identity: { ...withLinks.identity, name: "" } } as never, post);
ok("sans nom au profil mais avec des liens : les liens seuls, sans nom inventé", m.body.endsWith("\n\nLinkedIn : https://www.linkedin.com/in/juliana-niapoh-123456\nPortfolio : https://juliana-portfolio.netlify.app\nGitHub : https://github.com/Gnatey") && !/Juliana Niapoh$/m.test(m.body));
m = dm.finishMessage(good, withLinks as never, null as never);
ok("offre absente : pas de plantage", typeof m.body === "string" && m.body.includes("GitHub : https://github.com/Gnatey"));

// ---------- Téléphone : sous le nom, avant les liens ----------
const withPhone = { ...withLinks, identity: { ...withLinks.identity, phone: "06 12 34 56 78" } };
ok("téléphone : repris tel qu'écrit au profil", dm.messagePhone(withPhone as never) === "06 12 34 56 78" && dm.messagePhone({ ...profile, identity: { ...profile.identity, phone: "+33 6 12 34 56 78" } } as never) === "+33 6 12 34 56 78");
ok("téléphone : espaces superflus réduits", dm.messagePhone({ ...profile, identity: { ...profile.identity, phone: "  06   12 34 56 78 " } } as never) === "06 12 34 56 78");
ok("téléphone : vide, absent ou trop court : rien", dm.messagePhone(profile as never) === "" && dm.messagePhone({ ...profile, identity: { ...profile.identity, phone: "" } } as never) === "" && dm.messagePhone({ ...profile, identity: { ...profile.identity, phone: "0612" } } as never) === "");
ok("téléphone : un champ qui n'est pas un numéro n'est jamais recopié", dm.messagePhone({ ...profile, identity: { ...profile.identity, phone: "à rappeler le soir 0612345678" } } as never) === "" && dm.messagePhone({ ...profile, identity: { ...profile.identity, phone: "0612345678 (perso)" } } as never) === "");
m = dm.finishMessage(good, withPhone as never, post);
ok("corps : nom, puis téléphone, puis liens, dans un seul bloc",
  m.body === ["Bonjour,", ...good.paragraphs, "Juliana Niapoh\n06 12 34 56 78\nLinkedIn : https://www.linkedin.com/in/juliana-niapoh-123456\nPortfolio : https://juliana-portfolio.netlify.app\nGitHub : https://github.com/Gnatey"].join("\n\n"));
ok("les chiffres du téléphone ne déclenchent aucune alerte de chiffre ni de mots", !m.notes_for_candidate.some((n) => /^Message : /.test(n)));
m = dm.finishMessage(good, { ...profile, identity: { ...profile.identity, phone: "06 12 34 56 78" } } as never, post);
ok("nom et téléphone sans lien : deux lignes", m.body.endsWith("\n\nJuliana Niapoh\n06 12 34 56 78"));
m = dm.finishMessage(good, { ...withPhone, identity: { ...withPhone.identity, name: "" } } as never, post);
ok("sans nom : le téléphone ouvre le bloc, sans nom inventé", m.body.includes("\n\n06 12 34 56 78\nLinkedIn :") && !/Juliana Niapoh/.test(m.body));
m = dm.finishMessage({ greeting: "Bonjour,", paragraphs: [...good.paragraphs, "Cordialement,\nJuliana Niapoh\nTél : 06 99 88 77 66\nhttps://github.com/Gnatey"], notes_for_candidate: [] }, withPhone as never, post);
ok("un téléphone écrit par l'IA dans la signature est retiré : celui du profil seulement", !/06 99 88 77 66/.test(m.body) && (m.body.match(/06 12 34 56 78/g) ?? []).length === 1 && !/Cordialement/.test(m.body));
m = dm.finishMessage({ greeting: "Bonjour,", paragraphs: [good.paragraphs[0], "Vous pouvez me joindre au 06 99 88 77 66 pour échanger quand vous voulez."], notes_for_candidate: [] }, profile, post);
ok("une vraie phrase qui cite un numéro n'est pas prise pour une signature", /joindre au 06 99 88 77 66/.test(m.body));

// ---------- 3. La consigne ----------
const p1 = dm.directMessagePrompt({ honesty: "HONESTY-TEXT", rules: "règle-du-profil" });
ok("consigne : un message privé court, pas une lettre", /MESSAGE PRIVÉ/.test(p1) && /PAS une lettre de motivation/.test(p1) && /70 à 110 mots/.test(p1));
ok("consigne : les règles d'honnêteté et celles du profil sont recopiées", p1.includes("HONESTY-TEXT") && p1.includes("règle-du-profil"));
ok("consigne : une seule réserve dans le texte, le reste dans les remarques (pas de liste d'excuses)", /UNE exigence importante/.test(p1) && /notes_for_candidate/.test(p1));
ok("consigne : jamais de tarif ni de TJM, statut freelance seulement si le profil le dit", /jamais de tarif ni de TJM/.test(p1) && /seulement si le profil dit/.test(p1));
ok("consigne : disponibilité et démarrage seulement si le profil les donne", /seulement si le profil la donne/.test(p1));
ok("consigne : le prénom, le nom, le téléphone et les liens sont ajoutés par le code, l'IA n'écrit ni signature ni adresse", /ajoutés par le code/.test(p1) && /ni adresse web/.test(p1) && /ni signature/.test(p1) && /ni numéro de téléphone/.test(p1));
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
ok("le document rendu est signé du prénom et du nom et garde les remarques", doc.body.endsWith("\n\nJuliana Niapoh") && doc.notes_for_candidate.length === 1);
calls.length = 0;
const docLinks = await generateMessage(withLinks as never, post as never, { score: 62 } as never);
ok("de bout en bout : le profil avec liens donne nom + liens en fin de message, sans que l'IA les écrive", docLinks.body.endsWith("Juliana Niapoh\nLinkedIn : https://www.linkedin.com/in/juliana-niapoh-123456\nPortfolio : https://juliana-portfolio.netlify.app\nGitHub : https://github.com/Gnatey") && !/https?:/.test(good.paragraphs.join(" ")));
ok("l'IA reçoit la consigne « n'écris pas de lien » (les liens du profil ne servent pas à rédiger)", /ni adresse web/.test(sysOf(calls[0])));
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
