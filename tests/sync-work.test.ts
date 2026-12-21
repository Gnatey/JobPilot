// « Tout synchroniser » en mode Claude (propriétaire seulement) : le bouton lance la routine sur le STOCK (DEMANDE_SYNCHRO), jamais de recherche sur internet,
// et il regarde d'abord s'il y a quelque chose à faire (une session consomme l'abonnement Claude). Logique pure, lecture en base (fausse base), route et écran lus dans le source.
import fs from "node:fs";
import { ok, done } from "./helpers";
import { fakeSupabase, type Row } from "./fake-supabase";
import { stockIsEmpty, nothingToDo, countStock, launchedMessage, EMPTY_STOCK_HINT } from "../lib/sync-work";
import { loadSyncWork } from "../lib/sync-work-db";
import { handleMessage } from "../lib/mcp/protocol";
import { TOOLS, type McpCtx } from "../lib/mcp/tools";
import { SYNC_TEXT, askText } from "../lib/claude-run";

const read = (f: string) => fs.readFileSync(f, "utf8");
const code = (f: string) => read(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

// ---------- logique pure
ok("stock vide : ni stock ni offre à trier ; une ligne « À postuler » ne compte pas dans le stock", stockIsEmpty({ stock: 0, toSort: 0, lines: 4 }) && !stockIsEmpty({ stock: 1, toSort: 0, lines: 0 }) && !stockIsEmpty({ stock: 0, toSort: 2, lines: 0 }));
ok("rien à faire : stock vide ET aucune ligne « À postuler » (rien n'est lancé, la synchro habituelle prend le relais)", nothingToDo({ stock: 0, toSort: 0, lines: 0 }) && !nothingToDo({ stock: 0, toSort: 0, lines: 1 }) && !nothingToDo({ stock: 3, toSort: 0, lines: 0 }));
ok("countStock : une offre qui a une ligne de Suivi n'est pas dans le stock ; les liens vides ou absents ne comptent pas", countStock(["a", "b", "c"], ["b", null, undefined, ""]) === 2 && countStock([], ["a"]) === 0 && countStock(["a"], []) === 1);
const msgFull = launchedMessage({ stock: 3, toSort: 2, lines: 4 });
const msgEmpty = launchedMessage({ stock: 0, toSort: 0, lines: 4 });
ok("message de lancement (stock non vide) : dit ce qui est en cours et où arrivent les candidatures, sans parler d'e-mail ni de « lancé », et ne dit pas « stock vide »", /Tri de 5 offres/.test(msgFull) && !/Claude/.test(msgFull) && /5 offres/.test(msgFull) && /Offres & CV/.test(msgFull) && !/e-?mail|C'est lancé|quelques minutes/i.test(msgFull) && !/stock d'offres est vide/.test(msgFull));
ok("message de lancement (stock vide) : les lignes sont vérifiées ET on dit d'aller dans Recherche", /Vérification de tes lignes/.test(msgEmpty) && !/Claude/.test(msgEmpty) && !/e-?mail/i.test(msgEmpty) && msgEmpty.includes(EMPTY_STOCK_HINT) && /Recherche/.test(EMPTY_STOCK_HINT) && /Préparer ma journée/.test(EMPTY_STOCK_HINT));
ok("« 1 offre » au singulier", /Tri de 1 offre \(/.test(launchedMessage({ stock: 1, toSort: 0, lines: 0 })));

// ---------- lecture en base (fausse base)
const U = "user-1", OTHER = "user-2";
const NOW = new Date("2026-12-19T10:00:00Z");
const day = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();
const O = (n: number) => `bbbbbbbb-bbbb-4bbb-8bbb-${String(n).padStart(12, "0")}`;
const seed = (): Record<string, Row[]> => ({
  offers: [
    { id: O(1), user_id: U, title: "Liée au Suivi", company: "A", score: 80, decision: null, created_at: day(2) },
    { id: O(2), user_id: U, title: "Stock 1", company: "B", score: 90, decision: null, created_at: day(1) },
    { id: O(3), user_id: U, title: "Stock 2", company: "C", score: 72, decision: null, created_at: day(9) },
    { id: O(4), user_id: U, title: "Déjà acceptée", company: "D", score: 85, decision: "accepted", created_at: day(3) },
    { id: O(5), user_id: OTHER, title: "D'une autre personne", company: "E", score: 99, decision: null, created_at: day(1) },
  ],
  applications: [
    { id: "ap1", user_id: U, status: "a_postuler", offer_id: O(1), company: "A", title: "Liée au Suivi" },
    { id: "ap2", user_id: U, status: "a_postuler", offer_id: null, company: "F", title: "À analyser" },
    { id: "ap3", user_id: U, status: "postule", offer_id: O(4), company: "D", title: "Postulée" },
    { id: "ap4", user_id: OTHER, status: "a_postuler", offer_id: null, company: "G", title: "Autre" },
  ],
  recommendations: [
    { id: "r1", user_id: U, status: "new", title: "À trier récente", received_at: day(2) },
    { id: "r2", user_id: U, status: "new", title: "À trier ancienne (3 semaines et plus)", received_at: day(30) },
    { id: "r3", user_id: U, status: "analyzed", title: "Déjà analysée", received_at: day(2), offer_id: O(2) },
    { id: "r4", user_id: U, status: "rejected", title: "Écartée", received_at: day(2) },
    { id: "r5", user_id: OTHER, status: "new", title: "D'une autre personne", received_at: day(1) },
  ],
});

async function main() {
  const f = fakeSupabase(seed());
  const w = await loadSyncWork(f.sb, U);
  ok("stock = offres analysées sans décision et sans ligne de Suivi, à elle seule (2 sur 5)", w.stock === 2, JSON.stringify(w));
  ok("à trier = Recommandées « new » à elle seule ; la plus vieille (plus de 3 semaines) est rangée en Masquées et ne compte pas", w.toSort === 1 && (f.tables.recommendations.find((r) => r.id === "r2") as Row).status === "filtered", JSON.stringify(w));
  ok("lignes « À postuler » : les siennes seulement (2), pas les lignes déjà postulées ni celles d'une autre personne", w.lines === 2);
  ok("lecture seule sur les offres et les candidatures : rien d'écrit ailleurs que le rangement des offres anciennes", !f.log.some((l) => /^(insert|upsert|delete) /.test(l) && !/recommendations/.test(l)) && !f.log.some((l) => /^update (offers|applications)/.test(l)));

  // même définition du stock que l'outil `lister_offres_en_stock` du connecteur : si l'une change, ce test casse
  const g = fakeSupabase(seed());
  const ctx: McpCtx = { sb: g.sb, userId: U, today: "2026-12-19", now: NOW };
  const r = await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "lister_offres_en_stock", arguments: {} } }, TOOLS, ctx, async () => {});
  const tool = JSON.parse((r as { body: { result: { content: { text: string }[] } } }).body.result.content[0].text);
  ok("le stock compté par le bouton = le total de l'outil « lister_offres_en_stock » de Claude", tool.total_en_stock === w.stock, `${tool.total_en_stock} / ${w.stock}`);

  const empty = fakeSupabase({ offers: [], applications: [], recommendations: [] });
  const e = await loadSyncWork(empty.sb, U);
  ok("compte vide : tout à zéro, rien à faire", e.stock === 0 && e.toSort === 0 && e.lines === 0 && nothingToDo(e) && stockIsEmpty(e));

  const bad = fakeSupabase(seed(), {}, { missing: ["offers"] });
  const msg = await loadSyncWork(bad.sb, U).then(() => "", (x: Error) => x.message);
  ok("lecture impossible : message clair pour la personne (le bouton retombe sur la synchro habituelle), jamais un code de base", /stock d'offres n'a pas pu être lu/.test(msg) && !/PGRST|public\./.test(msg), msg);

  // ---------- route
  const route = read("app/api/claude/run/route.ts");
  const rc = code("app/api/claude/run/route.ts");
  ok("route : le stock est lu AVANT la limite de lancements (cliquer sur un stock vide ne consomme pas l'un des 6 lancements de l'heure)", rc.indexOf("loadSyncWork(") > 0 && rc.indexOf("loadSyncWork(") < rc.indexOf('rateLimit(supabase, "claudeRun")'));
  ok("route : rien à faire = rien n'est lancé (launched: false), avant tout appel à Anthropic", /nothingToDo\(work\)\) return \{ ok: true, launched: false/.test(rc) && rc.indexOf("launched: false") < rc.indexOf("fireRequest("));
  ok("route : le mode « sync » envoie « sync » à fireRequest (jamais un nombre), « Préparer ma journée » garde son nombre", /fireRequest\(c, piece \?\? \(links \? "links" : sync \? "sync" : n\)\)/.test(rc) && /return \{ ok: true, n, session_url: r\.sessionUrl \}/.test(rc));
  ok("route : un mode inconnu est refusé (400) ; le corps brut d'Anthropic, le jeton et l'adresse ne sont jamais renvoyés", /readMode\(body\?\.mode\)/.test(rc) && /mode === null\) throw new HttpError\(400/.test(rc) && !/console\./.test(rc) && !/\bc\.(token|url)\b|\.token\b/.test(rc));
  ok("route : propriétaire seulement, comme avant (GET et POST)", (route.match(/requireAdminApi\(\)/g) ?? []).length === 2);

  // ---------- écrans
  const btn = read("components/sync-button.tsx");
  const btnCode = code("components/sync-button.tsx");
  ok("le bouton ne lance Claude que si le gabarit l'autorise (useClaudeLaunch) : un autre compte, ou la routine non branchée, garde la synchro habituelle", /const withClaude = useClaudeLaunch\(\)/.test(btnCode) && /if \(withClaude\)/.test(btnCode) && (btnCode.match(/launchSync\(/g) ?? []).length === 1);
  ok("lancement raté ou rien à faire : pas de return, la synchro habituelle prend le relais et le message dit pourquoi", (() => { const i = btnCode.indexOf('if (l.kind === "launched")'); const j = btnCode.indexOf("lead = l.kind"); const k = btnCode.indexOf("let scanned"); return i > 0 && j > i && k > j && !/return[^;]*;\s*lead =/.test(btnCode); })());
  ok("le message de la synchro habituelle reprend ce qui a été dit (stock vide / lancement raté)", /let msg = lead \+/.test(btnCode) && /EMPTY_STOCK_HINT/.test(btnCode));
  ok("le lien de la session s'ouvre sans référent", /window\.open\(l\.url!, "_blank", "noopener,noreferrer"\)/.test(btn));
  const comp = read("components/ask-claude.tsx");
  ok("l'écran n'appelle que notre route avec « sync », jamais Anthropic", /JSON\.stringify\(\{ mode: "sync" \}\)/.test(comp) && !/anthropic/.test(code("components/ask-claude.tsx")));
  const home = read("app/page.tsx");
  const params = read("app/parametres/page.tsx");
  ok("accueil : le bouton est enveloppé pour le propriétaire seulement, config valide ; un simple booléen part au navigateur", /<AskClaudeProvider available=\{isAdminEmail\(user\.email\) && readRunConfig\(\{ url: process\.env\.CLAUDE_ROUTINE_URL, token: process\.env\.CLAUDE_ROUTINE_TOKEN \}\)\.ok\}>\s*<SyncButton \/>/.test(home));
  ok("Réglages › « Lire mes emails maintenant » ne change pas (pas de fournisseur : la synchro habituelle)", !/AskClaudeProvider/.test(params) && /<SyncButton label=/.test(params));

  // ---------- contrat avec le texte de la routine
  const doc = read("docs/routine-du-matin.md");
  ok("la copie du texte de la routine connaît les deux lignes de départ envoyées par l'appli", doc.includes(SYNC_TEXT) && doc.includes(askText(7).replace("7", "N")) && /MODE 3/.test(doc) && /MODE 2/.test(doc));
  ok("la copie du texte de la routine ne contient ni jeton ni adresse de lancement", !/sk-ant|api\.anthropic\.com|trig_[A-Za-z0-9]{8,}/.test(doc));
  ok("mode 3 dans la routine : aucune recherche sur internet, « stock vide : va dans Recherche » en première ligne, règle des 10", /SANS aucune recherche sur internet/.test(doc) && /stock vide : va dans Recherche/.test(doc) && /RÈGLE DES 10/.test(doc));

  done();
}
main().catch((e) => { console.error(e); process.exit(1); });
