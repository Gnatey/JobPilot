// La synchro (tâche du matin et « Tout synchroniser ») ne tire plus d'offres des alertes emploi de Gmail (2 décembre 2026) :
// elle ne fait que ranger les e-mails de recruteurs et faire avancer le suivi. La lecture des alertes passera dans l'onglet Recherche.
import { readFileSync } from "node:fs";
import { ok, done } from "./helpers";

const read = (f: string) => readFileSync(f, "utf8");
const sync = read("lib/sync.ts");
const start = sync.indexOf("export async function syncGmail");
const end = sync.indexOf("const aiBusy");
const body = sync.slice(start, end);

ok("syncGmail est bien isolée dans lib/sync.ts", start > 0 && end > start);
ok("syncGmail n'appelle plus l'extraction des offres d'une alerte", !/extractAlertOffers/.test(body));
ok("syncGmail ne lit plus le corps des e-mails (fetchBody retiré)", !/fetchBody|format=full/.test(sync));
ok("syncGmail n'écrit plus aucune recommandation", !/from\("recommendations"\)/.test(body));
ok("syncGmail ne note plus d'offre (ni pré-score ni filtre « adapté »)", !/quickScore|fitCheck|computeLearning/.test(body));
ok("le bilan de syncGmail n'annonce plus d'offres recommandées", !/\brecommended\b/.test(body));
ok("un e-mail d'alerte est seulement rangé (store) puis passé, sans IA ni offre", /c\.category === "alerte_offres"\) \{\s*await store\(\);\s*continue;\s*\}/.test(body));

// Ce que la synchro faisait pour le suivi reste en place
ok("les e-mails de recruteurs rattachés à une candidature font toujours avancer son statut", /matchApplication\(apps \?\? \[\]/.test(body) && /applyEmail\(supabase, userId, m, c\.category, app\)/.test(body));
ok("les e-mails sont toujours classés par l'IA (catégories de suivi)", /classifyEmails\(batch, companies\)/.test(body));
ok("les mails envoyés par la personne sont toujours rangés sans IA", /isOwnMail\(m, own\)/.test(body));
ok("la date de dernière synchro n'avance que si tout est lu", /if \(!partial\) await supabase\.from\("gmail_accounts"\)\.update\(\{ last_sync_at/.test(body));

// 11 décembre 2026 (« le ménage et la synchro Gmail restent où ils sont ; ce qui alimentait Recommandées se déplace dans Recherche, juste raccorder ») :
// la tâche du matin et le bouton « Tout synchroniser » gardent Gmail (Suivi), la liste du jour et l'analyse, mais ne relancent plus les recherches d'offres.
const cron = read("app/api/cron/daily/route.ts");
ok("la tâche du matin lit toujours Gmail pour le Suivi (syncGmail)", /syncGmail\(admin, user_id\)/.test(cron));
ok("la tâche du matin ne relance plus les recherches d'offres (elles se lancent depuis Recherche)", !/runSavedSearches/.test(cron));
ok("la tâche du matin garde le ménage, la liste du jour, l'analyse et le récap", /mergeDuplicateApplications\(admin, user_id\)/.test(cron) && /healLines\(admin, user_id\)/.test(cron) && /refitStock\(admin, user_id\)/.test(cron) && /prepareDayAuto\(admin, user_id\)/.test(cron) && /autoPrepare\(admin, user_id\)/.test(cron) && /sendDailyRecap\(admin, user_id\)/.test(cron));
const sub = read("app/api/gmail/sync/route.ts");
ok("« Tout synchroniser » lit toujours Gmail (syncGmail) et prépare toujours les meilleures offres", /syncGmail\(/.test(sub) && /autoPrepare\(/.test(sub));
ok("« Tout synchroniser » ne relance plus les recherches d'offres", !/runSavedSearches/.test(sub));
// La lecture des alertes et la recherche sur les sites se lancent depuis Recherche, par le bouton 2 : alertes e-mail, puis sites, puis choix
const rech = read("app/recherche/page.tsx");
ok("Recherche (bouton 2) lit les alertes e-mail puis cherche sur les sites, dans cet ordre, et ne touche plus au Suivi", (() => {
  const j = rech.indexOf("await readMails(quota)"), k = rech.indexOf('fetch("/api/day"');
  return j > 0 && k > j && !/updateSuivi|\/api\/gmail\/sync/.test(rech);
})());
ok("la route de lecture des alertes existe et passe par lib/mail-offers.ts", /readAlertMails\(/.test(read("app/api/search/mails/route.ts")));
ok("le bouton « Tout synchroniser » ne compte plus d'offres venues de Gmail", !/gmail\?\.recommended/.test(read("components/sync-button.tsx")));

// Le futur écran de Recherche pourra relire les alertes : l'extraction reste disponible et l'e-mail reste rangé
ok("extractAlertOffers reste exportée (réutilisable par l'onglet Recherche)", /export async function extractAlertOffers/.test(read("lib/ai.ts")));

// Les textes ne promettent plus la lecture des alertes par la synchro
const reglages = read("app/parametres/page.tsx");
ok("Réglages ne dit plus que la synchro range les offres des alertes dans Recommandées", !/range les offres des alertes/.test(reglages));
ok("Recherche et Recommandées ne disent plus que les alertes Gmail alimentent la liste", !/alertes emploi lues dans Gmail/.test(read("app/recherche/page.tsx")) && !/Connecte Gmail<\/Link> pour lire tes alertes/.test(read("components/reco-list.tsx")) && !/dans tes alertes emploi/.test(read("app/recommandees/page.tsx")));

done();
