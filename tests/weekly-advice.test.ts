/** Le conseil de la semaine se refait tout seul (lib/weekly-advice.ts) : une action d'IA par semaine au plus, seulement s'il y a du nouveau. */
import { readFileSync } from "node:fs";
import { adviceDue, noAdviceText, MIN_SENT, ADVICE_EVERY_DAYS } from "../lib/weekly-advice";
import { ok, done } from "./helpers";

const now = new Date("2026-11-30T09:00:00Z");
const ago = (d: number) => new Date(now.getTime() - d * 864e5).toISOString();

ok("sous le minimum de candidatures envoyées : jamais dû (l'IA ne lirait que du bruit)", !adviceDue({ lastAt: null, lastSample: null, sent: MIN_SENT - 1, now }) && !adviceDue({ lastAt: ago(30), lastSample: 2, sent: MIN_SENT - 1, now }));
ok("aucun conseil encore et le minimum atteint : dû tout de suite", adviceDue({ lastAt: null, lastSample: null, sent: MIN_SENT, now }));
ok("un conseil de moins d'une semaine : pas dû, même si les chiffres ont bougé", !adviceDue({ lastAt: ago(ADVICE_EVERY_DAYS - 1), lastSample: 10, sent: 25, now }));
ok("une semaine et du nouveau : dû", adviceDue({ lastAt: ago(ADVICE_EVERY_DAYS), lastSample: 10, sent: 14, now }));
ok("une semaine mais rien de neuf (même nombre envoyé) : pas dû, aucune action d'IA dépensée pour relire les mêmes chiffres", !adviceDue({ lastAt: ago(20), lastSample: 14, sent: 14, now }));
ok("ancien conseil sans nombre connu : dû après une semaine", adviceDue({ lastAt: ago(8), lastSample: null, sent: 12, now }));
ok("date illisible : refait (plutôt qu'un conseil sans date)", adviceDue({ lastAt: "pas une date", lastSample: 12, sent: 12, now }));
ok("les textes disent les deux cas", /premier conseil/.test(noAdviceText(MIN_SENT)) && new RegExp(`dès ${MIN_SENT} candidatures`).test(noAdviceText(3)) && /tu en as 3/.test(noAdviceText(3)));

// ---------- Câblage ----------
{
  const route = readFileSync("app/api/insights/route.ts", "utf8");
  ok("la route vérifie elle-même que le conseil est dû AVANT de dépenser une action d'IA (deux onglets, un clic en double)", /adviceDue\(/.test(route) && route.indexOf("adviceDue(") < route.indexOf("spendAi("));
  ok("un appel automatique non dû ne dépense rien et ne génère rien", /skipped: true/.test(route));
  const page = readFileSync("app/stats/page.tsx", "utf8");
  ok("la page décide « dû » côté serveur et la donne au composant", /adviceDue\(/.test(page) && /<AutoAdvice /.test(page) && /title: "Bilan"/.test(page));
  const comp = readFileSync("components/auto-advice.tsx", "utf8");
  ok("le composant n'essaie qu'une fois par jour et par appareil (un échec ne se rejoue pas à chaque visite)", /localStorage/.test(comp) && /jp:advice-tried/.test(comp) && /auto: true/.test(comp));
  ok("le composant ne dit rien de bruyant si l'IA est saturée ou la limite atteinte (le bouton manuel reste)", !/tone: "err"/.test(comp));
}

done();
