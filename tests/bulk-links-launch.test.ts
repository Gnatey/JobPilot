// « Plusieurs liens d'un coup » (paquet 69) : les liens collés sont rangés SANS IA, puis UNE session de Claude les analyse (propriétaire seulement) ; la routine version 6 ne rejette plus
// une offre parce qu'elle est illisible et lit les alertes quand on clique sur « Préparer ma journée ».
import fs from "node:fs";
import { ok, done } from "./helpers";
import { fakeSupabase, type Row } from "./fake-supabase";
import { LINKS_TEXT, readMode, fireRequest } from "../lib/claude-run";
import { countLooseLines } from "../lib/sync-work-db";

const read = (p: string) => fs.readFileSync(p, "utf8");
const code = (p: string) => read(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const URL_OK = "https://api.anthropic.com/v1/claude_code/routines/trig_01UPSCDtyt8YYqzunLswUTxJ/fire";
const TOKEN_OK = "sk-ant-oat01-" + "a".repeat(40);

async function main() {
  // --- contrat
  ok("la ligne de départ est exactement DEMANDE_LIENS, sans paramètre", LINKS_TEXT === "DEMANDE_LIENS");
  ok("readMode connaît « links » et refuse toujours le reste", readMode("links") === "links" && readMode("sync") === "sync" && readMode("piece") === "piece" && ["LINKS", "link", "liens", "links ", 1, {}].every((v) => readMode(v) === null));
  const req = fireRequest({ url: URL_OK, token: TOKEN_OK }, "links");
  const body = JSON.parse(String(req.init.body));
  ok("la requête : un seul champ « text » = DEMANDE_LIENS, mêmes en-têtes que les autres lancements, jamais de redirection suivie", body.text === "DEMANDE_LIENS" && Object.keys(body).join() === "text" && req.url === URL_OK && req.init.redirect === "error" && JSON.stringify(req.init.headers) === JSON.stringify(fireRequest({ url: URL_OK, token: TOKEN_OK }, "sync").init.headers));
  ok("aucun lien, aucun texte de la personne ne part dans la requête", !/https?:|@|sk-ant/.test(JSON.stringify(body)));

  // --- les lignes « À analyser » : À postuler SANS offre analysée, à elle seule
  const rows: Record<string, Row[]> = { applications: [
    { id: "a1", user_id: "u1", status: "a_postuler", offer_id: null },
    { id: "a2", user_id: "u1", status: "a_postuler", offer_id: null },
    { id: "a3", user_id: "u1", status: "a_postuler", offer_id: "o1" },
    { id: "a4", user_id: "u1", status: "postule", offer_id: null },
    { id: "a5", user_id: "u2", status: "a_postuler", offer_id: null },
  ] };
  const f = fakeSupabase(rows);
  ok("countLooseLines : seulement « À postuler » sans offre, seulement les siennes", (await countLooseLines(f.sb, "u1")) === 2 && (await countLooseLines(f.sb, "u2")) === 1 && (await countLooseLines(f.sb, "u3")) === 0);
  ok("countLooseLines : une lecture qui échoue rend une phrase claire (jamais un faux zéro)", await (async () => { try { await countLooseLines({ from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ is: async () => ({ error: { message: "x" }, count: null }) }) }) }) }) } as never, "u1"); return false; } catch (e) { return /lignes à analyser/.test(String((e as Error).message)); } })());

  // --- la route
  const route = code("app/api/claude/run/route.ts");
  const iLinks = route.indexOf("if (links) {");
  ok("route : « liens » compte les lignes AVANT la limite et avant tout appel à Anthropic ; rien à analyser = rien n'est lancé", iLinks > 0 && /countLooseLines\(supabase, user\.id\)/.test(route) && /return \{ ok: true, launched: false, loose: 0 \}/.test(route) && iLinks < route.indexOf('rateLimit(supabase, "claudePiece")') && iLinks < route.indexOf("fireRequest("));
  ok("route : le même seau que les pièces (15 par heure), la réponse ne rend que le lien de la session", /else if \(links\) \{\s*await rateLimit\(supabase, "claudePiece"\);/.test(route) && /if \(links\) return \{ ok: true, launched: true, session_url: r\.sessionUrl \}/.test(route) && !/c\.token|c\.url/.test(route));
  ok("route : toujours réservée au propriétaire (GET et POST)", (route.match(/requireAdminApi\(\)/g) ?? []).length === 2);

  // --- l'écran
  const ask = code("components/ask-claude.tsx");
  ok("le composant n'appelle que notre route avec « links », jamais Anthropic", /JSON\.stringify\(\{ mode: "links" \}\)/.test(ask) && !/anthropic/i.test(ask) && /export async function launchLinks\(/.test(ask));
  const comp = code("components/bulk-links.tsx");
  ok("zone : les liens sont lus par parseLinks puis rangés UN PAR UN par « Garder » (sans IA), avec poste et entreprise lus à côté", /parseLinks\(text\)/.test(comp) && /fetch\("\/api\/offers\/keep"/.test(comp) && /title: l\.title \|\| undefined, company: l\.company \|\| undefined/.test(comp) && !/\/api\/offers\/analyze/.test(comp));
  ok("zone : Claude n'est lancé qu'APRÈS le rangement, pour le propriétaire (crochet), une seule fois, et seulement s'il y a des lignes à analyser", /if \(withClaude && !r\.stopped && \(r\.added > 0 \|\| r\.known > 0\)\)/.test(comp) && (comp.match(/launchLinks\(\)/g) ?? []).length === 1 && comp.indexOf("launchLinks()") > comp.indexOf('"/api/offers/keep"'));
  ok("zone : session expirée (401) ou base pas à jour (409) arrêtent le rangement avec une phrase ; un lancement raté laisse les liens rangés et renvoie vers « Tout analyser »", /status === 401/.test(comp) && /status === 409/.test(comp) && /Tout analyser/.test(comp) && /Tes liens sont rangés/.test(comp));
  ok("zone : le rapport dit combien sont rangés, déjà là, déjà analysés, déjà dans le suivi, en échec ; le texte n'est vidé que si tout est passé", /déjà dans ta liste/.test(comp) && /déjà analysé/.test(comp) && /déjà dans ton suivi/.test(comp) && /en échec/.test(comp) && /if \(!r\.stopped && r\.failed === 0\) setText\(""\)/.test(comp));
  ok("zone : l'écran dit qu'aucun statut ne change et que rien n'est écarté, sans parler d'e-mail ni de « C'est lancé » ni de lien de session", /Aucun statut ne change et rien n'est écarté/.test(comp) && !/e-?mail/i.test(comp.replace(/messages entiers \(WhatsApp, e-mails\)/, "")) && !/C'est lancé|quelques minutes|session_url|claude\.ai\/code/.test(comp));
  ok("la page « Analyser une offre » pose la zone sous le formulaire (le gabarit serveur donne ou non le droit de lancer Claude)", /<BulkLinks \/>/.test(code("app/offres/nouvelle/page.tsx")) && /AskClaudeProvider/.test(read("app/offres/nouvelle/layout.tsx")));
  ok("le composant n'importe aucun module serveur (la construction casserait)", !/from "@\/lib\/(offer-keep|fetch-offer|supabase)/.test(comp) && /from "@\/lib\/bulk-links"/.test(comp));

  // --- la routine version 6
  const doc = read("docs/routine-du-matin.md");
  ok("la copie de la routine connaît DEMANDE_LIENS et le mode 5", doc.includes(LINKS_TEXT) && /MODE 5, « MES LIENS »/.test(doc) && /CINQ MODES/.test(doc));
  ok("mode 5 : ligne reliée par ligne_id, jamais écartée, aucun statut changé, aucune pièce, rapport par lien", /ligne_id = l'identifiant de la ligne/.test(doc) && /tu ne les écartes JAMAIS, tu ne changes AUCUN statut, tu ne rédiges aucune pièce/.test(doc) && /Rapport \(ton dernier message, lu dans la session\) : une ligne par lien/.test(doc) && !/il part par e-mail/.test(doc));
  ok("RÈGLE N° 2 : jamais d'offre écartée parce qu'illisible, lue en extrait ou non vérifiée ; seulement sur une preuve écrite", /RÈGLE N° 2/.test(doc) && /n'est JAMAIS écartée, abandonnée ni laissée de côté parce que tu n'as pas pu la lire/.test(doc) && /UN EXTRAIT NE FAIT JAMAIS ÉCARTER UNE OFFRE/.test(doc) && !/UN EXTRAIT NE SUFFIT JAMAIS À POSTULER/.test(doc));
  ok("un extrait sans violation est PROPOSÉ avec forcer: true et la mention « à confirmer sur l'annonce » (jamais pour un critère violé)", /N'utilise `forcer: true` QUE dans ce cas/.test(doc) && /Jamais `forcer` pour passer outre un critère violé/.test(doc) && !/elle ne passe pas « À postuler » sans le texte entier/.test(doc));
  ok("« Préparer ma journée » : les alertes e-mail ne sont lues que s'il manque des candidatures (le code de l'appli les range déjà dans le vivier), avec toutes les pages, et une offre d'alerte déjà au vivier est prise avec son reco_id", /2\) LES ALERTES E-MAIL, seulement s'il manque encore des candidatures après l'étape 1/.test(doc) && /b\) Alertes emploi \(mode 2 seulement, étape 2, et seulement s'il manque des candidatures\) : lister_courriers type alertes, jours 3/.test(doc) && /il_y_en_a_d_autres/.test(doc) && !/il_y_a_d_autres/.test(doc) && /avec son reco_id/.test(doc) && !/TOUJOURS lues en entier/.test(doc));
  ok("« Préparer ma journée » : trois sources dans l'ordre (déjà dans JobPilot : stock puis vivier de Recommandées ; alertes e-mail ; internet : tous les sites d'emploi ET les sites officiels des entreprises)", /Les TROIS SOURCES, dans CET ordre/.test(doc) && doc.indexOf("1) CE QUI EST DÉJÀ DANS JOBPILOT") > 0 && doc.indexOf("1) CE QUI EST DÉJÀ DANS JOBPILOT") < doc.indexOf("2) LES ALERTES E-MAIL") && doc.indexOf("2) LES ALERTES E-MAIL") < doc.indexOf("3) INTERNET : H") && /\(b\) G, le stock d'Offres & CV/.test(doc) && /\(c\) s'il en manque encore, LE VIVIER/.test(doc) && /TOUS les sites d'emploi ET les sites officiels des entreprises/.test(doc) && /\(b\) les SITES OFFICIELS DES ENTREPRISES/.test(doc));
  ok("la recherche couvre grands groupes, ESN, cabinets de recrutement, intérim, PME ; un site bloqué ne l'arrête pas", /CAC 40 et SBF 120/.test(doc) && /Michael Page, Robert Half, Hays/.test(doc) && /PME et ETI/.test(doc) && /domaines à autoriser/.test(doc) && /pages 1 à 5/.test(doc));
  ok("la copie ne contient ni jeton ni adresse de lancement", !/sk-ant|api\.anthropic\.com|trig_[A-Za-z0-9]{8,}/.test(doc));
  done();
}
main().catch((e) => { console.error(e); process.exit(1); });
