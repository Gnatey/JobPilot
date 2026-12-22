// L'attente d'une demande faite à Claude (propriétaire seulement) se vit comme celle de l'IA gratuite : un bandeau « en cours », puis la page est à jour toute seule.
// Ni carte « C'est lancé », ni lien de session, ni e-mail. Ici : la logique pure (lib/claude-wait.ts), la route de lecture (GET /api/claude/progress) et le câblage des écrans.
import fs from "node:fs";
import { ok, done } from "./helpers";
import {
  analysisStamp, countDocs, isDone, waitExpired, readPending, WAIT_STEP_MS, WAIT_MAX_MS, WAIT_TEXT, DONE_TEXT,
  type Progress, type WaitKind,
} from "../lib/claude-wait";

const read = (p: string) => fs.readFileSync(p, "utf8");
const code = (p: string) => read(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const OFFER = "839787ac-1b2c-4d3e-8f90-a1b2c3d4e5f6";

// --- empreinte de l'analyse
const A = { score: 81, matched: ["SQL"], gaps: ["x"] };
ok("empreinte : stable pour la même analyse, différente dès qu'un champ ou le score change", analysisStamp(A, 81) === analysisStamp({ ...A }, 81) && analysisStamp(A, 81) !== analysisStamp({ ...A, gaps: ["y"] }, 81) && analysisStamp(A, 81) !== analysisStamp(A, 82));
ok("empreinte : une offre sans analyse ni score a une empreinte (jamais d'erreur)", typeof analysisStamp(null, null) === "string" && analysisStamp(undefined, undefined) === analysisStamp(null, null));

// --- comptes de documents
const docs = [{ kind: "cv" }, { kind: "cv" }, { kind: "lettre" }, { kind: "prep" }, { kind: "relance" }, { kind: "message" }, { kind: "inconnu" }];
const c = countDocs(docs);
ok("countDocs : un compte par genre, les autres genres (relance…) ne comptent pas", c.cv === 2 && c.lettre === 1 && c.prep === 1 && c.message === 1 && Object.keys(c).length === 4);
ok("countDocs : aucun document, tout à zéro", JSON.stringify(countDocs([])) === JSON.stringify({ cv: 0, lettre: 0, message: 0, prep: 0 }));

// --- c'est rendu quand…
const base: Progress = { docs: { cv: 1, lettre: 0, message: 0, prep: 0 }, stamp: "s1" };
ok("isDone : un CV de plus = le CV est rendu ; rien de plus = pas encore", isDone("cv", base, { ...base, docs: { ...base.docs, cv: 2 } }) && !isDone("cv", base, base));
ok("isDone : un autre genre de document ne vaut pas pour celui qu'on attend", !isDone("lettre", base, { ...base, docs: { ...base.docs, cv: 2 } }) && isDone("lettre", base, { ...base, docs: { ...base.docs, lettre: 1 } }) && isDone("message", base, { ...base, docs: { ...base.docs, message: 1 } }) && isDone("prep", base, { ...base, docs: { ...base.docs, prep: 1 } }));
ok("isDone : une analyse refaite = l'empreinte a changé ; un CV de plus ne finit pas une analyse", isDone("analyse", base, { ...base, stamp: "s2" }) && !isDone("analyse", base, base) && !isDone("analyse", base, { ...base, docs: { ...base.docs, cv: 2 } }));
ok("isDone : un document supprimé entre-temps ne passe jamais pour un document rendu", !isDone("cv", base, { ...base, docs: { ...base.docs, cv: 0 } }));

// --- durée
ok("pas de 15 minutes sans le dire : on regarde toutes les 4 secondes, on cesse au bout de 15 minutes", WAIT_STEP_MS === 4000 && WAIT_MAX_MS === 15 * 60 * 1000 && !waitExpired(1000, 1000 + WAIT_MAX_MS - 1) && waitExpired(1000, 1000 + WAIT_MAX_MS));

// --- textes : une ligne, sans promesse de durée, sans e-mail
const kinds: WaitKind[] = ["cv", "lettre", "message", "prep", "analyse"];
ok("textes d'attente et de fin : un pour chaque demande, une ligne, jamais le mot « Claude », d'e-mail, de « lancé » ni de minutes", kinds.every((k) => WAIT_TEXT[k] && DONE_TEXT[k] && !/e-?mail|lancé|minute|session/i.test(WAIT_TEXT[k] + DONE_TEXT[k]) && !/Claude/.test(WAIT_TEXT[k] + DONE_TEXT[k]) && !WAIT_TEXT[k].includes("\n")));

// --- reprise après un changement de page
const NOW = Date.now();
const pend = (o: Record<string, unknown> = {}) => JSON.stringify({ offerId: OFFER, kind: "cv", since: NOW - 60_000, base: base, ...o });
ok("readPending : une attente valable est reprise telle quelle", (() => { const p = readPending(pend(), OFFER, NOW); return !!p && p.kind === "cv" && p.base.docs.cv === 1 && p.base.stamp === "s1"; })());
ok("readPending : rien, du texte abîmé, ou une autre offre = rien à reprendre", readPending(null, OFFER, NOW) === null && readPending("{pas du json", OFFER, NOW) === null && readPending(pend({ offerId: "autre" }), OFFER, NOW) === null);
ok("readPending : un genre inconnu, une date absurde ou trop ancienne (plus de 15 minutes) = ignorés", readPending(pend({ kind: "relance" }), OFFER, NOW) === null && readPending(pend({ since: "hier" }), OFFER, NOW) === null && readPending(pend({ since: NOW + 3_600_000 }), OFFER, NOW) === null && readPending(pend({ since: NOW - WAIT_MAX_MS - 1 }), OFFER, NOW) === null);
ok("readPending : un état de départ abîmé (compte négatif, texte au lieu d'un nombre, empreinte absente) = ignoré", readPending(pend({ base: { docs: { cv: -1, lettre: 0, message: 0, prep: 0 }, stamp: "s" } }), OFFER, NOW) === null && readPending(pend({ base: { docs: { cv: "1", lettre: 0, message: 0, prep: 0 }, stamp: "s" } }), OFFER, NOW) === null && readPending(pend({ base: { docs: base.docs } }), OFFER, NOW) === null && readPending(pend({ base: null }), OFFER, NOW) === null);

// --- la route de lecture
const route = code("app/api/claude/progress/route.ts");
ok("route : GET seulement, réservée au propriétaire (404 pour tout autre), jamais d'écriture ni d'IA", /export async function GET/.test(route) && !/export async function (POST|PUT|PATCH|DELETE)/.test(route) && /requireAdminApi\(\)/.test(route) && !/\.(insert|update|upsert|delete)\(/.test(route) && !/spendAi|structured|rateLimit\(/.test(route));
ok("route : chaque lecture est limitée à SES lignes (user_id) et l'identifiant doit être un UUID", (route.match(/\.eq\("user_id", user\.id\)/g) ?? []).length === 3 && /UUID\.test\(ligne\)/.test(route) && /UUID\.test\(offre!\)/.test(route));
ok("route : exactement UNE question à la fois (offre ou ligne), sinon 400", /if \(\(offre === null\) === \(ligne === null\)\) throw new HttpError\(400/.test(route));
ok("route : ne rend que des comptes, une empreinte et un identifiant (jamais le contenu d'un document ni le texte d'une annonce)", /countDocs\(/.test(route) && /analysisStamp\(/.test(route) && !/select\("\*"\)|content/.test(route) && /select\("kind"\)/.test(route) && /select\("analysis, score"\)/.test(route) && /select\("offer_id"\)/.test(route));

// --- les écrans
const client = code("components/ask-claude.tsx");
ok("client : n'appelle que notre route, sans cache, une erreur réseau = « pas encore » (jamais un plantage)", /\/api\/claude\/progress\?offre=/.test(client) && /\/api\/claude\/progress\?ligne=/.test(client) && (client.match(/cache: "no-store"/g) ?? []).length >= 2 && (client.match(/\.catch\(\(\) => null\)/g) ?? []).length >= 2 && !/anthropic/.test(client));
const actions = code("components/offer-actions.tsx");
ok("page d'une offre : plus de carte « C'est lancé », de lien de session, d'e-mail ni de bouton « Actualiser » ; le bandeau d'attente et la page rafraîchie suffisent", !/C'est lancé|Actualiser|e-?mail|session_url|claude\.ai\/code|Sparkles/i.test(actions) && /WAIT_TEXT\[waiting\.kind\]/.test(actions) && /router\.refresh\(\)/.test(actions));
ok("page d'une offre : l'empreinte de l'analyse vient du serveur (pas du navigateur) et le score n'est plus passé tel quel", /analysisStamp\(offer\.analysis, offer\.score\)/.test(code("app/offres/[id]/page.tsx")) && /analysisStamp=\{/.test(code("app/offres/[id]/page.tsx")));
const nouvelle = code("app/offres/nouvelle/page.tsx");
ok("Analyser une offre : la page de l'offre s'ouvre toute seule dès que la ligne est devenue une offre, comme avec l'IA gratuite (même « ?go=cv »)", /fetchLineOffer\(target\.ligne\)/.test(nouvelle) && /router\.replace\(`\/offres\/\$\{offerId\}\$\{params\.get\("then"\) === "cv" \? "\?go=cv" : ""\}`\)/.test(nouvelle));
ok("Analyser une offre : quitter la page arrête le suivi (aucune boucle qui tourne dans le vide) et la fin du délai le dit", /alive\.current/.test(nouvelle) && /alive\.current = false/.test(nouvelle) && /Ça n'a pas abouti/.test(nouvelle));
ok("flux par lots (liens en masse, Tout analyser, Préparer ma journée, Tout synchroniser) : aucun e-mail, aucun lien de session, aucune carte « C'est lancé »", ["components/bulk-links.tsx", "components/analyze-all.tsx", "components/sync-button.tsx", "app/recherche/page.tsx", "lib/sync-work.ts"].every((f) => !/C'est lancé|par e-?mail|e-?mail te|un e-?mail|session_url|claude\.ai\/code/i.test(code(f).replace(/messages entiers \(WhatsApp, e-mails\)/, "").replace(/réponses de recruteurs/g, ""))));
ok("la route de lancement n'est pas touchée : elle rend toujours `session_url`, mais plus aucun écran ne l'affiche", /session_url/.test(read("app/api/claude/run/route.ts")) && !/session_url|\.url\b/.test(actions));

// --- Gmail : les rapports de la routine ne sont jamais des réponses de recruteurs
const gmail = read("lib/gmail.ts");
const mailList = read("lib/mail-list.ts");
ok("Gmail : les e-mails de la routine (no-reply-claude@mail.anthropic.com) sont exclus de la lecture des recruteurs ET de celle du connecteur", /export const NOT_ROUTINE = "-from:mail\.anthropic\.com"/.test(gmail) && /NOT_ROUTINE/.test(mailList) && (gmail.match(/NOT_ROUTINE/g) ?? []).length >= 2);

// --- la routine ne dit plus d'envoyer d'e-mail
const doc = read("docs/routine-du-matin.md");
ok("routine version 10 : aucun rapport « par e-mail » ; le dernier message est lu dans la session ; ses propres rapports ne sont jamais des e-mails de recruteurs", /version 10/.test(doc.split("\n")[0]) && !/il part par e-mail/.test(doc) && /no-reply-claude@mail\.anthropic\.com/.test(doc) && /ne changent? AUCUNE étape|ne change AUCUNE étape/.test(doc));
done();
