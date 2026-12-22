// Le vivier de Recommandées (paquet 72) : branchements (tâche de nuit, lancement de Claude), garde-fous (propriétaire seulement, jamais d'IA de Claude ni d'analyse dans le code du vivier,
// jamais bloquant) et texte de la routine version 10 (trier n'est pas analyser). Lecture du source : la logique et les cas de bout en bout sont dans tests/pool.test.ts.
import { readFileSync } from "node:fs";
import { ok, done } from "./helpers";

const read = (f: string) => readFileSync(f, "utf8");
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const cron = read("app/api/cron/daily/route.ts");
const run = read("app/api/claude/run/route.ts");
const poolDb = strip(read("lib/pool-db.ts"));
const poolPure = strip(read("lib/pool.ts"));
const doc = read("docs/routine-du-matin.md");

// ---------- tâche de nuit ----------
const cronCode = strip(cron);
ok("tâche de nuit : le vivier est rempli APRÈS la synchro Gmail (les alertes sont rangées) et AVANT la liste du jour", cronCode.indexOf("syncGmail(admin, user_id)") > 0 && cronCode.indexOf("refillPool(admin, user_id") > cronCode.indexOf("syncGmail(admin, user_id)") && cronCode.indexOf("refillPool(admin, user_id") < cronCode.indexOf("prepareDayAuto(admin, user_id)"));
ok("tâche de nuit : réservé au propriétaire (isOwnerId), les autres comptes gardent exactement l'ancien déroulé", /isOwnerId\(admin, user_id\)\) \? refillPool\(/.test(cronCode) && /skipped: "pas propriétaire"/.test(cronCode));
ok("tâche de nuit : alertes e-mail lues seulement si l'IA gratuite répond, annonces lues, trois pages au plus", /alerts: !aiDown, verify: true, pages: POOL_PAGES_NIGHT/.test(cronCode) && /POOL_PAGES_NIGHT = 3/.test(poolPure));
ok("tâche de nuit : le remplissage a sa part de temps et ne mange pas celle de la liste du jour, de l'analyse ni du récap", /withDeadline\(sync\.slice\(Math\.max\(30_000, sync\.left\(\) \* 0\.35\)\)/.test(cronCode) && /report\[user_id\] = \{ gmail, pool, day, prep, recap \}/.test(cronCode));
ok("tâche de nuit : elle ne relance toujours pas les recherches enregistrées", !/runSavedSearches/.test(cronCode));
ok("tâche de nuit : une étape en échec n'arrête pas les autres (step), le vivier aussi", /const pool = await step\(/.test(cronCode));

// ---------- lancement de Claude ----------
const runCode = strip(run);
ok("lancement : le vivier est rempli seulement pour « Préparer ma journée » (ni pièce, ni liens, ni synchro)", /if \(!piece && !links && !sync\) \{[\s\S]*refillPool\(supabase, user\.id/.test(runCode));
ok("lancement : après la limite de requêtes, avant l'appel à Anthropic, sans alertes ni lecture des pages (une page de résultats, vite)", runCode.indexOf('rateLimit(supabase, "claudeRun")') < runCode.indexOf("refillPool(") && runCode.indexOf("refillPool(") < runCode.indexOf("fireRequest(") && /alerts: false, verify: false, pages: POOL_PAGES_LAUNCH/.test(runCode) && /POOL_PAGES_LAUNCH = 1/.test(poolPure));
ok("lancement : jamais bloquant (attente bornée, échec avalé) et le remplissage se termine après la réponse (after)", /\.catch\(\(\) => null\)/.test(runCode) && /await waitAtMost\(refill, POOL_WAIT_MS\)/.test(runCode) && /after\(\(\) => refill\)/.test(runCode) && /POOL_WAIT_MS = 9_000/.test(read("app/api/claude/run/route.ts")));
ok("lancement : le temps total reste sous la durée de la fonction (30 s) : 9 s d'attente + 15 s d'appel à Anthropic", /maxDuration = 30/.test(run) && /AbortSignal\.timeout\(15_000\)/.test(run) && /POOL_WAIT_MS = 9_000/.test(run));
ok("lancement : le point d'entrée reste réservé au propriétaire", (run.match(/requireAdminApi\(\)/g) ?? []).length === 2);

// ---------- le code du vivier n'analyse rien et n'appelle aucune IA de Claude ----------
ok("lib/pool-db : aucune IA ni analyse (ni lib/ai, ni lib/llm, ni analyzeOffer / extractOffer / generate…)", !/from "\.\/ai"|from "\.\/llm"|analyzeOffer|extractOffer|generateCv|generateLetter|structured\(/.test(poolDb));
ok("lib/pool-db : aucune offre créée (pas d'écriture dans offers ni documents) et aucune suppression d'offre reçue", !/from\("offers"\)|from\("documents"\)|\.delete\(\)/.test(poolDb));
ok("lib/pool-db : aucune clé de service, aucun jeton, aucune adresse en dur ; la seule lecture avec la clé de service passée est l'adresse e-mail du compte", !/SERVICE_ROLE|process\.env|sk-ant|https?:\/\//.test(poolDb) && /auth\.admin\.getUserById/.test(poolDb));
ok("lib/pool-db : toute écriture passe par must(…), jamais d'erreur ignorée", (poolDb.match(/\.update\(/g) ?? []).length === (poolDb.match(/must\(await supabase/g) ?? []).length);
ok("lib/pool-db : une annonce n'est jugée que quand sa page est lue (texte ou preuve de retrait) ; un site qui bloque est sauté avant toute lecture", /!checkable\(url\)\) return/.test(poolDb) && /!read\.text && !read\.gone\)\) return/.test(poolDb));
ok("lib/pool-db : une offre déjà tranchée ou analysée entre-temps n'est jamais touchée (.eq(\"status\", \"new\"))", /\.eq\("id", r\.id as string\)\.eq\("user_id", userId\)\.eq\("status", "new"\)/.test(poolDb));
ok("lib/pool : logique pure (aucun import de base, de réseau ni d'IA)", !/supabase|fetch\(|from "\.\/ai"|from "\.\/llm"|process\.env/.test(poolPure.replace(/waitAtMost[\s\S]*$/, "")));

// ---------- texte de la routine, version 10 ----------
ok("routine version 10", /version 10/.test(doc.split("\n")[0]));
ok("RÈGLE N° 3 : trier n'est pas analyser ; le vivier est rempli par le code ; l'analyse seulement pour les offres proposées", /RÈGLE N° 3/.test(doc) && /TRIER N'EST PAS ANALYSER/.test(doc) && /Recommandées est le VIVIER/.test(doc) && /que le CODE de JobPilot remplit tout seul/.test(doc) && /n'écris ni fiche ni score/.test(doc) && /QUE pour les offres que tu vas proposer à Juliana/.test(doc));
ok("mode 1 : aucune analyse de Recommandées, aucune recherche sur internet, alertes non lues (l'appli les range)", /E tri de Recommandées \(écarter sur preuve, AUCUNE analyse\)/.test(doc) && /tu ne lis PAS les alertes Gmail/.test(doc) && /tu n'analyses AUCUNE offre de Recommandées/.test(doc) && /Tu ne fais JAMAIS de recherche sur internet dans ce mode/.test(doc));
ok("mode 2 : le vivier est pris par ordre de pertinence, chaque offre retenue est lue en entier puis analysée puis proposée, les autres restent au chaud", /\(c\) s'il en manque encore, LE VIVIER : lister_offres_a_trier, dans l'ordre du pré-score/.test(doc) && /analyse-la \(partie J, avec reco_id\) puis decider_offre postuler/.test(doc) && /Les offres du vivier que tu n'as pas retenues ne sont PAS analysées/.test(doc));
ok("mode 2 : alertes seulement s'il manque des candidatures, une offre déjà au vivier est prise avec son reco_id ; internet couvre sites d'emploi ET sites officiels, sans analyser ce qui n'est pas proposé", /2\) LES ALERTES E-MAIL, seulement s'il manque encore des candidatures/.test(doc) && /c'est celle-là que tu prends, avec son reco_id/.test(doc) && /3\) INTERNET : H/.test(doc) && /TOUS les sites d'emploi ET les sites officiels des entreprises/.test(doc) && /Tu n'analyses PAS ce que tu ne proposes pas/.test(doc));
ok("mode 3 : stock d'offres déjà analysées, Recommandées triée mais jamais analysée, « stock vide : va dans Recherche »", /Recommandées est triée \(E\) mais jamais analysée/.test(doc) && /stock vide : va dans Recherche/.test(doc));
ok("les anciennes règles qui analysaient tout sont retirées (toutes les valables, sans plafond de nombre, alertes toujours lues, « Recommandées n'est PAS une étape à part »)", !/analyse \(partie J, avec lien\) toutes les offres valables/.test(doc) && !/TOUJOURS lues en entier/.test(doc) && !/Recommandées n'est PAS une étape à part/.test(doc) && !/tri puis analyse, sans plafond de nombre/.test(doc) && !/sans plafond de nombre, même s'il y en a plus de 10/.test(doc));
ok("le lot par passage ne fait jamais d'analyse « pour classer » (12 au plus, N + 5 en mode 2, seulement des offres proposées)", /au plus 12 analyses par passage/.test(doc) && /jamais pour « classer » : seulement des offres que tu proposes/.test(doc));
ok("les critères, la RÈGLE N° 2 et l'absence de seuil de score sont conservés", /RÈGLE N° 2/.test(doc) && /Aucun seuil de score : le score classe, il n'écarte jamais/.test(doc) && /Tu n'abaisses JAMAIS les critères de la partie A/.test(doc) && /« confirmé » seul compte comme 3 ans et n'écarte pas/.test(doc));
ok("aucune clé, adresse de lancement ni jeton dans la copie", !/sk-ant|api\.anthropic\.com|trig_[A-Za-z0-9]{8,}/.test(doc));
ok("lire_annonce : route n° 2 de la partie K (avant WebFetch), pour une offre du vivier par reco_id, secours pour Indeed / LinkedIn / Glassdoor, page illisible = ne prouve rien", /2\. LECTURE PAR LE SERVEUR DE JOBPILOT : `lire_annonce`/.test(doc) && doc.indexOf("2. LECTURE PAR LE SERVEUR DE JOBPILOT") < doc.indexOf("3. WebFetch sur le lien") && /`secours: true`/.test(doc) && /Page illisible = ça ne prouve RIEN/.test(doc) && /avec `lire_annonce` \(reco_id/.test(doc) && /routes 2 à 7 : lire_annonce d'abord/.test(doc));
ok("la route du lien direct est la 7e, les routes de la partie K sont numérotées sans trou", /7\. LE LIEN DIRECT/.test(doc) && !/6\. LE LIEN DIRECT/.test(doc) && ["1. Offre déjà", "2. LECTURE", "3. WebFetch", "4. Indeed", "5. La recherche web", "6. Si un navigateur", "7. LE LIEN"].every((x) => doc.includes(x)));

done();
