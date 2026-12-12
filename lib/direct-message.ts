import { pickLinks, splitName } from "./cv-format";
import { guardLetter } from "./letter-guard";
import { linkHref } from "./link-url";
import type { MessageDoc, OfferExtract, Profile } from "./types";

/**
 * Message privé (MP) : pour une annonce postée sur LinkedIn ou ailleurs où l'on répond par message (« Disponible ? Contacte-moi en MP »), pas par un dépôt de
 * CV et de lettre (12 décembre 2026, Juliana : « pouvoir avoir un texte pour des offres comme ça parce que je dois écrire en MP »). Logique pure, sans IA ni réseau :
 * la consigne et la mise en forme du résultat, testées par `tests/direct-message.test.ts`. L'appel à l'IA est `generateMessage` (`lib/ai.ts`).
 */

/** Au-delà, un message se lit mal sur un téléphone : une remarque l'indique (il n'est jamais coupé). */
export const MESSAGE_MAX_WORDS = 150;

export const wordCount = (s: string) => (String(s ?? "").match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;

/** Le prénom (« NIAPOH Juliana » ou « Juliana Niapoh » donnent « Juliana »). Vide sans nom. */
export const firstNameOf = (name: string) => splitName(String(name ?? "")).first.split(/\s+/)[0] ?? "";

/** Au plus trois liens sous la signature : un message qu'on lit en vingt secondes sur un téléphone ne porte pas la liste de tous les liens du profil. */
export const MESSAGE_MAX_LINKS = 3;

const PARTICLES = new Set(["de", "du", "des", "del", "della", "di", "da", "la", "le", "van", "von", "der", "den"]);

/** Un nom écrit tout en majuscules (« NIAPOH ») se lit comme un cri dans un message : « Niapoh ». Un nom déjà en minuscules (« McDonald ») n'est jamais touché. */
function softCase(last: string): string {
  if (!last || last !== last.toUpperCase() || last === last.toLowerCase()) return last;
  return last
    .toLowerCase()
    .split(/(\s+)/)
    .map((w, i) => (i > 0 && PARTICLES.has(w) ? w : w.replace(/(^|[-'’])(\p{L})/gu, (_m, sep: string, c: string) => sep + c.toUpperCase())))
    .join("");
}

/** Prénom puis nom, pour signer (« NIAPOH Juliana » et « Juliana Niapoh » donnent « Juliana Niapoh »). Un prénom composé reste entier. Vide sans nom. */
export function fullNameOf(name: string): string {
  const { first, last } = splitName(String(name ?? ""));
  return [first.trim(), softCase(last.trim())].filter(Boolean).join(" ");
}

const labelOf = (label: unknown): string => {
  const t = typeof label === "string" ? label.trim() : "";
  return t && t.length <= 30 && !/https?:|www\.|[/@]|\.[a-z]{2,}\b/i.test(t) ? t : "";
};

/**
 * Les liens du profil à écrire sous la signature, un par ligne (« LinkedIn : https://… »). Toujours repris du profil, jamais écrits par l'IA : seules les adresses
 * valides (`linkHref`) sont gardées ; LinkedIn, le portfolio et GitHub passent en premier (`pickLinks`), puis ceux qui parlent de l'offre (`hint`).
 */
export function messageLinks(profile: Profile, hint = "", max = MESSAGE_MAX_LINKS): string[] {
  return pickLinks(profile.identity?.links ?? [], hint, max).map((l) => {
    const href = linkHref(l.url)!; // pickLinks n'a gardé que les adresses valides
    const label = labelOf(l.label);
    return label ? `${label} : ${href}` : href;
  });
}

/**
 * Le téléphone du profil, tel qu'il y est écrit (espaces réduits), sous le nom et avant les liens (demande de Juliana, 12 décembre 2026). Seulement s'il ressemble à un numéro
 * (chiffres, espaces, points, tirets, « + » et parenthèses ; 8 à 15 chiffres) : un champ qui contient autre chose (« à rappeler le soir ») n'est jamais recopié. Rien sinon.
 */
export function messagePhone(profile: Profile): string {
  const raw = String(profile.identity?.phone ?? "").replace(/\s+/g, " ").trim();
  const digits = raw.replace(/\D/g, "").length;
  return raw.length <= 30 && digits >= 8 && digits <= 15 && /^[+()\d .\-]+$/.test(raw) ? raw : "";
}

const GREETING = /^(bonjour|bonsoir|hello|salut)\b[^\n]{0,40}$/i;
const SIGNOFF = /^(cordialement|bien cordialement|bien à vous|bonne journée|bonne soirée|belle journée|merci d['’]avance)\b[^\n]{0,60}$/i;
const URLISH = /https?:\/\/|\bwww\.|\b[\w-]+\.(?:com|fr|io|dev|app|net|org)\b/i;
const LABELLED = /^[\p{L}][\p{L} ]{1,24}\s*:\s*\S/u;
const PHONEISH = /^(?:t[ée]l(?:[ée]phone)?\.?\s*:?\s*)?\+?[\d ().\-]{8,}$/i;
const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Lignes d'une signature : un nom, un numéro de téléphone, une adresse web ou « Libellé : adresse ». */
const signatureLines = (lines: string[], names: string[]) => lines.every((l) => names.includes(plain(l)) || PHONEISH.test(l) || URLISH.test(l) || LABELLED.test(l));

const blockLines = (p: string) => p.split("\n").map((l) => l.trim()).filter(Boolean);

/** Une formule finale écrite par l'IA (« Cordialement, » seule ou sur deux lignes, ou suivie du nom et d'adresses). */
const isSignoff = (p: string, names: string[]) => {
  const lines = blockLines(p);
  return lines.length > 0 && lines.length <= 5 && SIGNOFF.test(lines[0]) && (lines.length <= 2 || signatureLines(lines.slice(1), names));
};

/** Un nom écrit par l'IA, seul ou suivi d'adresses : le code écrit la signature, une deuxième serait en double. */
const isNameBlock = (p: string, names: string[]) => {
  const lines = blockLines(p);
  return lines.length > 0 && lines.length <= 5 && names.includes(plain(lines[0])) && signatureLines(lines.slice(1), names);
};

/** Texte écrit par une IA : sans gras, titres ni puces markdown, sans ligne « Objet : », lignes vides réduites à une. */
export function cleanMessageText(s: string): string {
  return String(s ?? "")
    .replace(/\r/g, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*(objet|subject)\s*:.*$/gim, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** « Bonjour, » par défaut : un MP ne commence pas par « Madame, Monsieur, » ; une salutation courte écrite par l'IA (« Bonjour Marie, ») est gardée. */
export function messageGreeting(g: unknown): string {
  const t = cleanMessageText(typeof g === "string" ? g : "").split("\n")[0]?.trim() ?? "";
  return t && GREETING.test(t) ? (/[,!]$/.test(t) ? t : `${t},`) : "Bonjour,";
}

export type RawMessage = { greeting?: unknown; paragraphs?: unknown; notes_for_candidate?: unknown };

/**
 * Le message fini. La salutation et la signature sont écrites PAR LE CODE (une IA les glisse parfois dans les paragraphes : elles sont retirées s'il y en a).
 * La signature est le prénom ET le nom de la personne (12 décembre 2026, Juliana : « la fin Prénom + Nom »), suivis des liens de son profil
 * (LinkedIn, portfolio, GitHub : « ça serait bien d'avoir les liens »), un par ligne, jamais écrits par l'IA. Les chiffres que ni le profil ni l'annonce ne
 * contiennent sont signalés dans `notes_for_candidate` (jamais retirés : couper une phrase casserait le texte), comme pour une lettre ; un message trop long aussi.
 * Les liens ne comptent pas dans les mots du message et ne passent pas par le contrôle des chiffres (une adresse peut en contenir).
 */
export function finishMessage(raw: RawMessage, profile: Profile, offer: OfferExtract | Record<string, unknown>): MessageDoc {
  let paras = (Array.isArray(raw.paragraphs) ? raw.paragraphs : []).map((p) => cleanMessageText(typeof p === "string" ? p : "")).filter(Boolean);
  if (paras.length && GREETING.test(paras[0]) && paras.length > 1) paras.shift();
  const rawName = String(profile.identity?.name ?? "");
  const { first, last: family } = splitName(rawName);
  const full = fullNameOf(rawName);
  const names = [firstNameOf(rawName), first, full, `${first} ${family}`, `${family} ${first}`].map(plain).filter(Boolean);
  const tail = paras[paras.length - 1] ?? "";
  if (paras.length > 1 && isSignoff(tail, names)) paras.pop();
  paras = paras.filter((p) => !isNameBlock(p, names));
  const o = (offer ?? {}) as Partial<OfferExtract>;
  const hint = `${typeof o.title === "string" ? o.title : ""} ${Array.isArray(o.keywords) ? o.keywords.filter((k) => typeof k === "string").join(" ") : ""}`;
  const sign = [full, messagePhone(profile), ...messageLinks(profile, hint)].filter(Boolean).join("\n");
  const body = [messageGreeting(raw.greeting), ...paras, ...(sign ? [sign] : [])].join("\n\n");

  const have = (Array.isArray(raw.notes_for_candidate) ? raw.notes_for_candidate : []).filter((n): n is string => typeof n === "string" && !!n.trim());
  const guard = guardLetter(paras, profile, offer, have).notes.map((n) => n.replace(/^Lettre : /, "Message : "));
  const notes = [...have, ...guard];
  const words = wordCount(paras.join(" "));
  if (words > MESSAGE_MAX_WORDS) notes.push(`Message : ${words} mots. En MP, au-delà de ${MESSAGE_MAX_WORDS} mots il se lit moins bien : raccourcis-le si tu peux.`);
  return { body, notes_for_candidate: notes };
}

/** La consigne de rédaction (l'appel d'IA est dans `lib/ai.ts`). `spontaneous` : pas d'annonce, la personne écrit à un contact de l'entreprise. */
export function directMessagePrompt(ctx: { honesty: string; rules: string; spontaneous?: boolean }): string {
  const source = ctx.spontaneous
    ? `Il n'y a PAS d'annonce : la personne écrit à quelqu'un d'une entreprise pour le poste qu'elle vise. « OFFRE » donne ce poste (title), l'entreprise (company) et, si la personne l'a collé, ce que l'entreprise dit d'elle-même (company_context). Ne parle JAMAIS d'une annonce, d'une offre ni d'un poste « à pourvoir ». Une raison liée à l'entreprise seulement si elle est dans company_context ; sinon n'en invente aucune et écris dans notes_for_candidate « Ajoute une raison précise liée à l'entreprise : je n'avais rien sur elle ».`
    : `« OFFRE » est l'annonce telle qu'elle a été lue (souvent un post LinkedIn court, qui se termine par « contacte-moi en MP » ou une phrase proche) ; « ANALYSE » dit ce qui correspond et ce qui manque.`;
  return `Tu rédiges un MESSAGE PRIVÉ (MP) court, à envoyer sur LinkedIn ou une messagerie à la personne qui a publié l'annonce (recruteur, cabinet, entreprise). Ce n'est PAS une lettre de motivation : c'est un message qu'on lit en vingt secondes sur un téléphone.
${source}
Format : 70 à 110 mots au total, TROIS paragraphes de une à deux phrases chacun, à la première personne, vouvoiement, sans titre, sans liste, sans émoji, sans mise en forme.
Rôle de chaque paragraphe :
1. Accroche : je réponds à ${ctx.spontaneous ? "cette entreprise pour le poste que je vise" : "l'annonce"}, en nommant le poste ou la mission en quelques mots.
2. Preuve : la ou les réalisations du profil les plus proches de ce que ${ctx.spontaneous ? "le poste demande" : "l'annonce demande en premier"}, avec les outils et les missions que le profil montre réellement, en une ou deux phrases concrètes. Un chiffre seulement s'il est dans le profil ou dans l'annonce. Si UNE exigence importante n'est pas dans le profil, dis-le en une courte proposition (« je n'ai pas encore pratiqué X »), sans t'excuser et sans empiler d'autres réserves : les autres manques vont dans notes_for_candidate.
3. Clôture : une phrase, je propose un échange (appel ou message) et j'envoie mon CV si besoin. La disponibilité ou la date de démarrage seulement si le profil la donne : sinon n'en parle pas et demande-la dans notes_for_candidate.
Contraintes de l'annonce (démarrage, lieu, durée, télétravail, « pas de sous-traitance », statut) : ne les affirme que si le profil les confirme ; sinon liste-les dans notes_for_candidate. Mission freelance : dis que la personne peut intervenir en indépendante seulement si le profil dit qu'elle l'est ; jamais de tarif ni de TJM.
Style :
- Montre par les faits. Pas d'adjectifs de CV (« dynamique », « motivé », « passionné », « rigoureux »), pas de « je me permets », pas de « n'hésitez pas », pas de formule creuse.
- Évite les accords de genre (« ravi/ravie », « motivé/motivée ») : tourne la phrase autrement.
- greeting : « Bonjour, » seulement (ou « Bonjour <prénom>, » si l'annonce nomme la personne). Le prénom, le nom, le téléphone et les liens du profil (LinkedIn, portfolio, GitHub) sont ajoutés par le code sous le dernier paragraphe : n'écris ni signature, ni formule finale, ni numéro de téléphone, ni adresse web, ni nom en fin de message.
- notes_for_candidate : ce qu'il faut vérifier ou compléter avant d'envoyer (une exigence non couverte, une contrainte de l'annonce, une date de disponibilité, un chiffre manquant).
${ctx.honesty}
Règles propres au profil : ${ctx.rules}`;
}
