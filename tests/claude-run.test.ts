import fs from "node:fs";
import { ok, done } from "./helpers";
import { cleanSecret, readRunConfig, readMore, readMode, askText, fireRequest, readFireResponse, SYNC_TEXT, DEFAULT_MORE, MAX_MORE, MIN_MORE } from "../lib/claude-run";

const URL_OK = "https://api.anthropic.com/v1/claude_code/routines/trig_01UPSCDtyt8YYqzunLswUTxJ/fire";
const TOKEN_OK = "sk-ant-oat01-" + "a".repeat(40);

// --- configuration
ok("cleanSecret : guillemets, espaces, « NOM= » et « Bearer » collés sont retirés", cleanSecret(`  "CLAUDE_ROUTINE_TOKEN=Bearer ${TOKEN_OK}"  `) === TOKEN_OK && cleanSecret(undefined) === "" && cleanSecret(`'${URL_OK}'`) === URL_OK);
ok("configuration valide : adresse et jeton lus", (() => { const c = readRunConfig({ url: URL_OK, token: TOKEN_OK }); return c.ok && c.url === URL_OK && c.token === TOKEN_OK; })());
ok("rien dans Vercel = absent (bouton caché, pas une erreur)", (() => { const c = readRunConfig({}); return !c.ok && c.why === "absent"; })() && (() => { const c = readRunConfig({ url: "", token: "  " }); return !c.ok && c.why === "absent"; })());
ok("une seule des deux variables = mal réglé, pas absent", (() => { const a = readRunConfig({ url: URL_OK }); const b = readRunConfig({ token: TOKEN_OK }); return !a.ok && a.why === "token" && !b.ok && b.why === "url"; })());
ok("l'adresse doit être EXACTEMENT celle d'Anthropic : jamais un autre serveur (le jeton n'y part pas)", [
  "https://evil.example/v1/claude_code/routines/trig_01UPSCDtyt8YYqzunLswUTxJ/fire",
  "http://api.anthropic.com/v1/claude_code/routines/trig_01UPSCDtyt8YYqzunLswUTxJ/fire",
  "https://api.anthropic.com.evil.example/v1/claude_code/routines/trig_01UPSCDtyt8YYqzunLswUTxJ/fire",
  "https://api.anthropic.com/v1/claude_code/routines/trig_01UPSCDtyt8YYqzunLswUTxJ/fire?x=1",
  "https://api.anthropic.com/v1/claude_code/routines/trig_01UPSCDtyt8YYqzunLswUTxJ/fire/../../x",
  "https://user:pw@api.anthropic.com/v1/claude_code/routines/trig_01UPSCDtyt8YYqzunLswUTxJ/fire",
  "https://api.anthropic.com/v1/claude_code/routines/routine_01UPSCDtyt8YYqzunLswUTxJ/fire",
  "https://api.anthropic.com/v1/messages",
].every((u) => { const c = readRunConfig({ url: u, token: TOKEN_OK }); return !c.ok && c.why === "url"; }));
ok("un jeton qui n'est pas celui d'une routine est refusé", ["sk-ant-api03-" + "a".repeat(40), "sk-ant-oat01-court", "oat01", "x".repeat(60)].every((t) => { const c = readRunConfig({ url: URL_OK, token: t }); return !c.ok && c.why === "token"; }));

// --- nombre demandé
ok("readMore : 10 par défaut, entiers de 1 à 30 seulement", readMore(undefined) === DEFAULT_MORE && readMore("") === DEFAULT_MORE && readMore(null) === DEFAULT_MORE && readMore(5) === 5 && readMore("12") === 12 && readMore(MIN_MORE) === MIN_MORE && readMore(MAX_MORE) === MAX_MORE);
ok("readMore : hors bornes, décimal, texte ou objet = refusé (jamais arrondi en silence)", [0, -3, 31, 1000, 2.5, "abc", "5; rm", "１２", {}, [], NaN, Infinity, true].every((v) => readMore(v) === null));

// --- ce qui part chez Anthropic
const req = fireRequest({ url: URL_OK, token: TOKEN_OK }, 15);
const body = JSON.parse(String(req.init.body));
ok("la requête : POST vers l'adresse, jeton en Bearer, version d'API, corps JSON", req.url === URL_OK && req.init.method === "POST" && (req.init.headers as Record<string, string>).Authorization === `Bearer ${TOKEN_OK}` && (req.init.headers as Record<string, string>)["anthropic-version"] === "2026-10-21" && (req.init.headers as Record<string, string>)["Content-Type"] === "application/json");
ok("une redirection n'est jamais suivie (le jeton ne suit pas ailleurs)", req.init.redirect === "error");
ok("le texte transmis ne porte qu'un nombre, rien de libre", body.text === askText(15) && /^DEMANDE_A_LA_DEMANDE encore=\d{1,2}$/.test(body.text) && Object.keys(body).join() === "text");
ok("le corps ne contient ni jeton ni adresse de la personne", !JSON.stringify(body).includes("sk-ant") && !/@|https?:/.test(JSON.stringify(body)));

// --- « Tout synchroniser » : une seule demande normalisée, sans nombre ni texte libre
const syncReq = fireRequest({ url: URL_OK, token: TOKEN_OK }, "sync");
const syncBody = JSON.parse(String(syncReq.init.body));
ok("« synchro » : le texte transmis est exactement DEMANDE_SYNCHRO, rien d'autre", syncBody.text === SYNC_TEXT && SYNC_TEXT === "DEMANDE_SYNCHRO" && Object.keys(syncBody).join() === "text" && syncReq.init.redirect === "error");
ok("« synchro » : même adresse, même jeton, mêmes en-têtes que « Préparer ma journée »", syncReq.url === URL_OK && JSON.stringify(syncReq.init.headers) === JSON.stringify(req.init.headers));
ok("readMode : « sync » ou rien ; tout autre texte est refusé", readMode("sync") === "sync" && readMode(undefined) === "ask" && readMode(null) === "ask" && readMode("") === "ask" && ["SYNC", "ask", "sync ", "x", 1, true, {}, []].every((v) => readMode(v) === null));

// --- réponses d'Anthropic
const good = readFireResponse(200, { type: "routine_fire", claude_code_session_id: "session_01ABC", claude_code_session_url: "https://claude.ai/code/session_01ABC" });
ok("200 : lien de la session rendu", good.ok && good.sessionUrl === "https://claude.ai/code/session_01ABC");
ok("200 avec un lien qui n'est pas claude.ai : on ne l'affiche pas", (() => { const r = readFireResponse(200, { claude_code_session_url: "https://evil.example/x" }); return r.ok && r.sessionUrl === null; })() && (() => { const r = readFireResponse(200, { claude_code_session_url: "javascript:alert(1)" }); return r.ok && r.sessionUrl === null; })() && (() => { const r = readFireResponse(200, null); return r.ok && r.sessionUrl === null; })());
ok("401 : phrase claire qui dit de régénérer le jeton, sans le citer", (() => { const r = readFireResponse(401, { error: { message: `bad token ${TOKEN_OK}` } }); return !r.ok && /nouveau/.test(r.message) && !r.message.includes("sk-ant") && !r.message.includes("bad token"); })());
ok("403, 404, 400, 500, 503 : phrases claires, jamais le corps brut", [403, 404, 400, 500, 503].every((s) => { const r = readFireResponse(s, { error: { message: "secret interne trig_01UPSCDtyt8YYqzunLswUTxJ" } }); return !r.ok && r.message.length > 20 && !r.message.includes("trig_") && !r.message.includes("secret interne"); }));
ok("429 : dit quand réessayer (Retry-After), reste un 429", (() => { const a = readFireResponse(429, null, "90"); const b = readFireResponse(429, null, "600"); const c = readFireResponse(429, null, null); return !a.ok && a.status === 429 && /90 secondes/.test(a.message) && !b.ok && /10 minutes/.test(b.message) && !c.ok && /plus tard/.test(c.message); })());
ok("statut inattendu : phrase générique", (() => { const r = readFireResponse(418, {}); return !r.ok && r.status === 502; })());

// --- câblage : lu dans le source (la route ne peut exporter que GET / POST)
const route = fs.readFileSync("app/api/claude/run/route.ts", "utf8");
const layout = fs.readFileSync("app/recherche/layout.tsx", "utf8");
const page = fs.readFileSync("app/recherche/page.tsx", "utf8");
const keys = fs.readFileSync("lib/admin-keys.ts", "utf8");
const limits = fs.readFileSync("lib/rate-limit.ts", "utf8");
const comp = fs.readFileSync("components/ask-claude.tsx", "utf8");
ok("page Recherche : la description et le message de lancement disent l'ordre stock d'Offres & CV, Recommandées (le vivier), alertes e-mail, internet (sites d'emploi ET sites officiels des entreprises), et que seules les offres retenues sont analysées", /ton stock d'Offres &amp; CV, tes offres de Recommandées \(les plus pertinentes d'abord\), tes alertes e-mail, puis internet/.test(page) && /je choisis les plus pertinentes parmi tes offres déjà reçues \(ton stock d'Offres &amp; CV, puis Recommandées, que JobPilot garde remplie autour de 100 offres\), puis dans tes alertes e-mail, puis sur internet \(tous les sites d'emploi et les sites officiels des entreprises\)/.test(page) && /Seules les offres retenues sont analysées/.test(page));
ok("route : propriétaire seulement (GET et POST), limite de requêtes avant tout appel à Anthropic", (route.match(/requireAdminApi\(\)/g) ?? []).length === 2 && route.lastIndexOf("requireAdminApi()") < route.indexOf('rateLimit(supabase, "claudeRun")') && route.indexOf('rateLimit(supabase, "claudeRun")') < route.indexOf("fireRequest("));
ok("route : adresse et jeton lus par readRunConfig, jamais renvoyés ni journalisés", /readRunConfig\(/.test(route) && !/console\.(log|error|warn)/.test(route) && /return \{ ok: true, n, session_url: r\.sessionUrl \}/.test(route) && !/c\.token|c\.url/.test(route.replace(/fireRequest\(c, n\)/, "")));
ok("route : pas de nouvelle tentative automatique (l'appel n'est pas idempotent)", !/for \(|while \(|setTimeout|attempt|tentative\(/.test(route.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "")));
ok("route : la réponse passe par readFireResponse, le corps brut d'Anthropic n'est jamais recopié", /readFireResponse\(res\.status/.test(route) && !/json\(\{[^}]*json/.test(route));
ok("les deux variables sont déclarées (Administration › Clés) et le seau existe", /name: "CLAUDE_ROUTINE_URL"/.test(keys) && /name: "CLAUDE_ROUTINE_TOKEN"/.test(keys) && /claudeRun:\s*\{/.test(limits));
ok("ni l'adresse ni le jeton ne sont dans SHOWN (valeurs jamais affichées)", !/SHOWN[^\n]*CLAUDE_ROUTINE/.test(keys));
ok("le gabarit de Recherche ne montre le bouton qu'au propriétaire, config valide", /isAdminViewer\(\)/.test(layout) && /readRunConfig\(/.test(layout) && /AskClaudeProvider/.test(layout));
ok("le gabarit n'envoie au navigateur qu'un booléen (jamais la config)", /available=\{available\}/.test(layout) && !/token=|url=\{/.test(layout));
const pageCode = page.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
ok("plus de carte « Demander à Claude » : un seul bouton, « Préparer ma journée »", !/<AskClaude\b/.test(page) && !/export function AskClaude\(/.test(comp) && /Préparer ma journée \(\{quota\}\)/.test(page));
ok("sans autorisation le crochet rend faux (autre compte, ou routine non branchée) : la préparation habituelle", /useContext\(Ctx\)/.test(comp) && /createContext\(false\)/.test(comp));
ok("la page ne lance Claude que dans « Préparer ma journée », jamais pour « Voir d'autres offres du même type » (more)", /if \(!more && withClaude\)/.test(pageCode) && (pageCode.match(/launchClaude\(/g) ?? []).length === 1);
ok("le nombre demandé est borné à ce que la route accepte (30), le nombre visé s'affiche si on le réduit", /Math\.min\(quota, MAX_MORE\)/.test(pageCode) && /claudeSent\.asked > claudeSent\.n/.test(pageCode));
ok("lancement raté : rien n'est parti, la préparation habituelle prend le relais (pas de return après l'échec) et le message le dit", (() => { const i = pageCode.indexOf("if (l.ok)"); const j = pageCode.indexOf("lines.push(`Le lancement automatique n'a pas"); return i > 0 && j > i && !/return[^;]*;\s*lines\.push\(`Le lancement/.test(pageCode); })());
ok("l'enregistrement des critères et du nombre par jour passe AVANT le lancement", pageCode.indexOf("saveCriteria(true)") > 0 && pageCode.indexOf("saveCriteria(true)") < pageCode.indexOf("launchClaude("));
ok("le composant n'appelle que notre route, jamais Anthropic ; aucun lien de session ni mention d'e-mail à l'écran", /fetch\("\/api\/claude\/run"/.test(comp) && !/anthropic/.test(comp.replace(/\/\*[\s\S]*?\*\//g, "")) && !/claudeSent\.url|claude\.ai\/code|par e-?mail|e-?mail te/i.test(page));
ok("la page n'a ni adresse ni jeton : seulement un booléen venu du gabarit", !/CLAUDE_ROUTINE|sk-ant|api\.anthropic/.test(page));

done();
