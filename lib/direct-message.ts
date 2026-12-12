import { splitName } from "./cv-format";
import { guardLetter } from "./letter-guard";
import type { MessageDoc, OfferExtract, Profile } from "./types";

/**
 * Message privé (MP) : pour une annonce postée sur LinkedIn ou ailleurs où l'on répond par message (« Disponible ? Contacte-moi en MP »), pas par un dépôt de
 * CV et de lettre (12 décembre 2026, Juliana : « pouvoir avoir un texte pour des offres comme ça parce que je dois écrire en MP »). Logique pure, sans IA ni réseau :
 * la consigne et la mise en forme du résultat, testées par `tests/direct-message.test.ts`. L'appel à l'IA est `generateMessage` (`lib/ai.ts`).
 */

/** Au-delà, un message se lit mal sur un téléphone : une remarque l'indique (il n'est jamais coupé). */
export const MESSAGE_MAX_WORDS = 150;

export const wordCount = (s: string) => (String(s ?? "").match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;

/** Le prénom, pour signer (« NIAPOH Juliana » ou « Juliana Niapoh » donnent « Juliana »). Vide sans nom. */
export const firstNameOf = (name: string) => splitName(String(name ?? "")).first.split(/\s+/)[0] ?? "";

const GREETING = /^(bonjour|bonsoir|hello|salut)\b[^\n]{0,40}$/i;
const SIGNOFF = /^(cordialement|bien cordialement|bien à vous|bonne journée|bonne soirée|belle journée|merci d['’]avance)\b[^\n]{0,60}$/i;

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
 * Le message fini. Les salutations et la signature sont écrites PAR LE CODE (une IA les glisse parfois dans les paragraphes : elles sont retirées s'il y en a),
 * la signature est le prénom de la personne. Les chiffres que ni le profil ni l'annonce ne contiennent sont signalés dans `notes_for_candidate` (jamais retirés :
 * couper une phrase casserait le texte), comme pour une lettre ; un message trop long aussi.
 */
export function finishMessage(raw: RawMessage, profile: Profile, offer: OfferExtract | Record<string, unknown>): MessageDoc {
  let paras = (Array.isArray(raw.paragraphs) ? raw.paragraphs : []).map((p) => cleanMessageText(typeof p === "string" ? p : "")).filter(Boolean);
  if (paras.length && GREETING.test(paras[0]) && paras.length > 1) paras.shift();
  const first = firstNameOf(profile.identity?.name ?? "");
  const last = paras[paras.length - 1] ?? "";
  if (paras.length > 1 && last.split("\n").length <= 2 && SIGNOFF.test(last.split("\n")[0].trim())) paras.pop();
  paras = paras.filter((p) => !(first && p.trim().toLowerCase() === first.toLowerCase()));
  const body = [messageGreeting(raw.greeting), ...paras, ...(first ? [first] : [])].join("\n\n");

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
- greeting : « Bonjour, » seulement (ou « Bonjour <prénom>, » si l'annonce nomme la personne). Le prénom en signature est ajouté par le code : ne l'écris nulle part, ni formule finale.
- notes_for_candidate : ce qu'il faut vérifier ou compléter avant d'envoyer (une exigence non couverte, une contrainte de l'annonce, une date de disponibilité, un chiffre manquant).
${ctx.honesty}
Règles propres au profil : ${ctx.rules}`;
}
