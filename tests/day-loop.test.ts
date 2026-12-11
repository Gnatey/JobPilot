// « Préparer ma journée » complète la liste jusqu'au nombre demandé : Gmail d'abord (avant la boucle), puis les sites page après page, avec vérification des annonces à chaque tour.
import { prepareLoop, shortfallNote, MAX_ROUNDS, type DayCall, type DayCheck, type DayReply } from "../lib/day-loop";
import type { CheckResult } from "../lib/offer-check";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ok, done } from "./helpers";

const src = (f: string) => readFileSync(join(process.cwd(), f), "utf8");

/** Une fausse liste du jour : chaque tour ajoute `batches[n]` offres ; `bad` = les identifiants que la vérification écarte. */
function world(o: { quota: number; batches: number[]; bad?: string[]; exhaustedAt?: number; unreadable?: string[]; checkStops?: number }) {
  const calls: { page: number; refill: boolean; more: boolean }[] = [];
  const checked: string[][] = [];
  const hidden = new Set<string>();
  let all: string[] = [];
  let n = 0;
  const callDay: DayCall = async (c) => {
    calls.push({ page: c.page, refill: c.refill, more: c.more });
    const count = o.batches[c.round - 1] ?? 0;
    const added = Array.from({ length: count }, () => `o${n++}`);
    all = [...all, ...added];
    const left = all.filter((id) => !hidden.has(id)).length;
    const r: DayReply = { ids: all, added: added.length, addedIds: added, left, quota: o.quota, web: { searched: true }, ...(o.exhaustedAt === c.round ? { exhausted: true } : {}) };
    return r;
  };
  const check: DayCheck = async (ids, round) => {
    checked.push(ids);
    const results: CheckResult[] = ids.map((id) => {
      if (o.unreadable?.includes(id)) return { id, verdict: "unknown", site: "x" };
      if (o.bad?.includes(id)) { hidden.add(id); return { id, verdict: "gone", site: "x", hid: "gone" }; }
      return { id, verdict: "online", site: "x" };
    });
    return { results, stopped: o.checkStops === round ? "Trop de vérifications en peu de temps : réessaie dans un moment." : null };
  };
  return { calls, checked, callDay, check, hiddenCount: () => hidden.size };
}

// ---------- 14 demandées, 14 trouvées, aucune écartée : un seul tour ----------
{
  const w = world({ quota: 14, batches: [14] });
  const r = await prepareLoop({ quota: 14, more: false, callDay: w.callDay, check: w.check });
  ok("liste pleine du premier coup : un seul tour, fin « full »", r.rounds === 1 && r.end === "full" && r.left === 14 && w.calls.length === 1);
  ok("les offres ajoutées passent toutes par la vérification des annonces", w.checked.length === 1 && w.checked[0].length === 14 && r.tally.checked === 14 && r.tally.online === 14);
  ok("aucune note de manque quand la liste est pleine", shortfallNote(r, 14) === "");
}

// ---------- 14 demandées, 3 écartées par la vérification : on cherche les 3 autres ----------
{
  const w = world({ quota: 14, batches: [14, 3], bad: ["o0", "o1", "o2"] });
  const r = await prepareLoop({ quota: 14, more: false, callDay: w.callDay, check: w.check });
  ok("3 écartées sur 14 : un deuxième tour complète la liste", r.rounds === 2 && r.left === 14 && r.end === "full");
  ok("le deuxième tour est un « complément » avec la PAGE SUIVANTE des sites", !w.calls[0].refill && w.calls[0].page === 1 && w.calls[1].refill && w.calls[1].page === 2);
  ok("seules les offres ajoutées sont vérifiées à chaque tour (pas deux fois les mêmes)", w.checked[0].length === 14 && w.checked[1].length === 3 && !w.checked[1].some((id) => w.checked[0].includes(id)));
  ok("le bilan compte les écartées", r.tally.gone === 3 && r.tally.checked === 17);
}

// ---------- 11 trouvées sur 14 : on continue sur les pages suivantes jusqu'à les avoir ----------
{
  const w = world({ quota: 14, batches: [11, 2, 1] });
  const r = await prepareLoop({ quota: 14, more: false, callDay: w.callDay, check: w.check });
  ok("11, puis 2, puis 1 : trois tours, les 14 sont atteintes", r.rounds === 3 && r.left === 14 && r.end === "full" && w.calls.map((c) => c.page).join(",") === "1,2,3");
}

// ---------- les sites n'ont plus rien ----------
{
  const w = world({ quota: 14, batches: [11, 0], exhaustedAt: 2 });
  const r = await prepareLoop({ quota: 14, more: false, callDay: w.callDay, check: w.check });
  ok("sites épuisés : on s'arrête avec ce qu'on a, sans boucler", r.end === "exhausted" && r.left === 11 && r.rounds === 2);
  ok("et on le dit, en nombre vérifié, avec les raisons données par la liste du jour", /Après vérification des annonces, il reste 11 offres sur 14\./.test(shortfallNote(r, 14)) && /Les sites n'ont plus rien/.test(shortfallNote(r, 14)) && /Les sources ont renvoyé 48 offres/.test(shortfallNote(r, 14, "Les sources ont renvoyé 48 offres : 6 écartées d'office.")));
}
// ---------- limite de tours ----------
{
  const w = world({ quota: 14, batches: [1, 1, 1, 1, 1, 1, 1, 1] });
  const r = await prepareLoop({ quota: 14, more: false, callDay: w.callDay, check: w.check });
  ok(`au plus ${MAX_ROUNDS} tours (pages) : on ne boucle pas sans fin`, r.rounds === MAX_ROUNDS && r.end === "rounds" && w.calls.length === MAX_ROUNDS && r.left === MAX_ROUNDS);
  ok("la note parle de la limite des sources gratuites", /limite des sources gratuites/.test(shortfallNote(r, 14)));
}
// ---------- temps ----------
{
  const w = world({ quota: 14, batches: [5, 5, 5] });
  let t = 0;
  const r = await prepareLoop({ quota: 14, more: false, callDay: w.callDay, check: w.check, budgetMs: 100, now: () => (t += 60) });
  ok("le temps accordé est limité : on s'arrête, sans perdre ce qui est déjà trouvé", r.end === "time" && r.left > 0 && r.rounds < MAX_ROUNDS);
  ok("la note dit de relancer", /relance/.test(shortfallNote(r, 14)));
}
// ---------- vérification interrompue ----------
{
  const w = world({ quota: 14, batches: [10, 4], checkStops: 1 });
  const r = await prepareLoop({ quota: 14, more: false, callDay: w.callDay, check: w.check });
  ok("vérification interrompue (limite, session) : on s'arrête, on ne continue pas à chercher sans contrôle", r.end === "interrupted" && r.rounds === 1 && /Trop de vérifications/.test(shortfallNote(r, 14)));
}
// ---------- annonces illisibles : gardées ----------
{
  const w = world({ quota: 4, batches: [4], unreadable: ["o0", "o1"] });
  const r = await prepareLoop({ quota: 4, more: false, callDay: w.callDay, check: w.check });
  ok("une annonce impossible à lire n'est jamais écartée : elle compte dans la liste", r.left === 4 && r.tally.unclear === 2 && r.end === "full");
}
// ---------- rien trouvé : pas de « après vérification » ----------
{
  const w = world({ quota: 14, batches: [0], exhaustedAt: 1 });
  const r = await prepareLoop({ quota: 14, more: false, callDay: w.callDay, check: w.check });
  ok("aucune offre trouvée : rien à vérifier, la note ne parle pas de vérification", r.end === "exhausted" && w.checked.length === 0 && !/vérification/.test(shortfallNote(r, 14)) && /^Il y a 0 offre sur 14\./.test(shortfallNote(r, 14)));
}
// ---------- liste déjà prête ----------
{
  const calls: unknown[] = [];
  const r = await prepareLoop({
    quota: 14, more: false,
    callDay: async () => ({ ids: ["a", "b"], added: 0, addedIds: [], resumed: true, left: 9, quota: 14 }),
    check: async (ids) => { calls.push(ids); return { results: [], stopped: null }; },
  });
  ok("liste du jour déjà prête : reprise telle quelle, rien n'est vérifié ni complété", r.end === "resumed" && r.left === 9 && r.rounds === 1 && calls.length === 0 && shortfallNote(r, 14) === "");
}
// ---------- « Voir d'autres offres du même type » ----------
{
  const w = world({ quota: 14, batches: [6] });
  const r = await prepareLoop({ quota: 14, more: true, callDay: w.callDay, check: w.check });
  ok("« d'autres offres » : un seul tour (vérifié), sans complément automatique", r.end === "single" && r.rounds === 1 && w.calls[0].more === true && w.checked.length === 1 && shortfallNote(r, 14) === "");
}
// ---------- erreurs ----------
{
  const r = await prepareLoop({ quota: 14, more: false, callDay: async () => ({ error: "Connexion interrompue, réessaie." } as DayReply), check: async () => ({ results: [], stopped: null }) });
  ok("première réponse en erreur : l'erreur remonte, rien d'autre", r.end === "error" && r.error === "Connexion interrompue, réessaie." && r.last === null);
}
{
  let n = 0;
  const w = world({ quota: 14, batches: [8, 3] });
  const r = await prepareLoop({ quota: 14, more: false, check: w.check, callDay: async (c) => (++n === 2 ? ({ error: "Recherche impossible." } as DayReply) : w.callDay(c)) });
  ok("erreur au deuxième tour : ce qui est déjà trouvé est gardé et compté", r.end === "error" && r.error === "Recherche impossible." && r.left === 8 && r.last !== null && r.tally.checked === 8);
}
// ---------- câblage ----------
{
  const page = src("app/recherche/page.tsx");
  ok("l'écran lit d'abord les alertes Gmail, UNE fois, avant la boucle", /readMails\(quota\)[\s\S]{0,400}prepareLoop\(/.test(page) && (page.match(/readMails\(quota\)/g) ?? []).length === 1);
  ok("l'écran vérifie avec la route dédiée (effet), jamais celle du bouton manuel", /check-day/.test(page) && !/api\/recommendations\/check["'`]/.test(page));
  const day = src("lib/day.ts");
  ok("buildDay complète ce qui manque (quota moins offres encore valables) avec la page demandée", /target = quota - have/.test(day) && /searchAll\(\{ \.\.\.toSearchCriteria\(crit\), page \}/.test(day) && /picked\.slice\(0, target\)/.test(day));
  ok("un tour de complément ne reprend pas la liste « déjà prête »", /!opts\.more && !refill && day\.ids\.length/.test(day));
}
done();
