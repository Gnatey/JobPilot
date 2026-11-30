// Ce qui part vers Adzuna et Jooble pour des postes d'une famille de métiers (30 novembre, Juliana : « quand je recherche chef de projet il doit aussi prendre
// chargé de projet, assistant chef de projet etc… »). Avant : seuls les mots saisis partaient, tant qu'ils rendaient 25 offres ; une annonce « Chargé de projet »
// n'est jamais revenue d'une recherche « Chef de projet ». Sans réseau : les sources sont simulées. Limite : aucune vraie réponse n'est lue ici.
import { ok, done } from "./helpers";
import { planQueries, arrange, runPhased, FEW, VARIANT_SHARE } from "../lib/sources/query";

const ROLES = ["assistant chef de projet", "Chef de projet Data", "Chef de projet", "Chef de projet IT", "Product Owner"];

// ---------- Le plan ----------
{
  const p = planQueries(ROLES);
  ok("les postes saisis d'abord, les plus précis en premier ; « Chef de projet » nu et « assistant chef de projet » ferment la marche (les premiers coupés si le budget manque)",
    p.base.join("|") === "Chef de projet Data|Chef de projet IT|Product Owner|assistant chef de projet|Chef de projet", p.base.join("|"));
  ok("les titres voisins sont prêts, sans les postes saisis, et portent le domaine saisi", p.family.length > 0 && p.family[0] === "chargé de projet data" && !p.family.some((q) => ROLES.map((r) => r.toLowerCase()).includes(q.toLowerCase())), p.family.join("|"));
  ok("rien de plus pour ces postes (pas de variante de secours : ils n'ont ni « mots utiles » ni voisins fixes)", p.more.length === 0, p.more.join("|"));
  const none = planQueries(["Data Analyst"]);
  ok("un poste sans famille : aucun titre voisin, rien ne change pour lui", none.family.length === 0 && none.base.join() === "Data Analyst");
}

// ---------- Répartition tour par tour ----------
{
  const lists = [["a1", "a2", "a3"], ["b1"], ["c1", "c2"]];
  ok("le premier lieu de chaque intitulé d'abord, puis le deuxième de chacun : plus un seul intitulé ne prend tous les lieux", arrange(lists, 10).join() === "a1,b1,c1,a2,c2,a3");
  ok("la limite coupe la dernière tournée, jamais avant la première", arrange(lists, 4).join() === "a1,b1,c1,a2" && arrange(lists, 2).join() === "a1,b1" && arrange(lists, 0).length === 0);
}

// ---------- Le budget de requêtes ----------
type Job = { role: string; where: string };
const PLACES = ["Paris", "Seine-Saint-Denis", "Val-de-Marne"];
const mk = (max: number, places: string[], perCall: number, roles = ROLES) => {
  const batches: Job[][] = [];
  const tried: string[] = [];
  const done_ = runPhased<Job, number>({
    roles, max, tried,
    jobsFor: (qs) => qs.flatMap((role) => places.map((where) => ({ role, where }))),
    run: async (jobs) => { batches.push(jobs); return jobs.map(() => ({ status: "fulfilled", value: Array(perCall).fill(1) }) as PromiseFulfilledResult<number[]>); },
  });
  return { batches, tried, done: done_ };
};
{
  const t = mk(10, ["Paris"], 50); // chaque requête rend 50 offres : les mots saisis suffisent largement
  await t.done;
  const sent = t.batches.flat();
  ok(`même quand les mots saisis rendent beaucoup d'offres (≥ ${FEW}), les titres voisins partent : « chef de projet » en rend 50 dont aucune ne dit « chargé de projet »`, sent.some((j) => j.role === "chargé de projet data"), sent.map((j) => j.role).join("|"));
  ok("tout part en une seule vague (les requêtes se font en parallèle), 10 requêtes au total, jamais plus", t.batches.length === 1 && sent.length === 10, String(sent.length));
  ok("les 5 postes saisis sont tous cherchés ; les 5 autres requêtes sont des titres voisins", ROLES.every((r) => sent.some((j) => j.role === r)) && sent.length - ROLES.length === 5);
  ok("les titres voisins sont notés (pour le dire à la personne), jamais un poste saisi", t.tried.length === 5 && t.tried.every((q) => !ROLES.includes(q)), t.tried.join("|"));
  ok("chaque domaine saisi (data, it) a ses titres voisins, et « Product Owner » le sien", sent.some((j) => j.role === "chargé de projet it") && sent.some((j) => /^product manager|chef de produit$/.test(j.role)));
}
{
  const t = mk(10, PLACES, 5);
  await t.done;
  const sent = t.batches.flat();
  const typed = sent.filter((j) => ROLES.includes(j.role));
  ok("3 lieux, 10 requêtes : les postes saisis ont au moins 60 % du budget, et chacun est cherché dans le premier lieu avant qu'aucun passe au deuxième", typed.length >= 6 && ROLES.every((r) => typed.some((j) => j.role === r && j.where === "Paris")), JSON.stringify(typed.map((j) => `${j.role}@${j.where}`)));
  ok("les titres voisins n'ont que leur premier lieu (le budget reste aux mots saisis)", sent.filter((j) => !ROLES.includes(j.role)).every((j) => j.where === "Paris") && sent.length === 10);
  ok(`la part des titres voisins ne dépasse pas ${Math.round(VARIANT_SHARE * 100)} %`, sent.length - typed.length <= Math.floor(10 * VARIANT_SHARE));
}
{
  const t = mk(6, ["Paris"], 50); // la recherche du matin : 6 requêtes seulement
  await t.done;
  const sent = t.batches.flat();
  const typed = sent.filter((j) => ROLES.includes(j.role));
  ok("budget de 6 : jamais plus de 6 requêtes ; les postes les plus précis passent avant « Chef de projet » nu", sent.length === 6 && typed.length >= 4 && typed.some((j) => j.role === "Chef de projet Data") && typed.some((j) => j.role === "Chef de projet IT"), sent.map((j) => j.role).join("|"));
}
{
  const t = mk(10, ["Paris"], 3, ["Chef de projet Data"]); // peu d'offres : les variantes de secours (mots utiles, voisins fixes) partent aussi, s'il en existe
  await t.done;
  ok("un seul poste de famille : ses titres voisins (6 au plus) et seulement ceux-là", t.batches.flat().length === 1 + 6 && t.tried.length === 6 && t.tried.includes("responsable de projet data"), t.tried.join("|"));
}
{
  const t = mk(1, ["Paris"], 5); // test des sources (1 requête)
  await t.done;
  ok("un budget de 1 requête (test des sources) : le poste saisi, rien d'autre", t.batches.flat().length === 1 && t.batches.flat()[0].role === "Chef de projet Data");
}
{
  // Les variantes de secours (poste sans famille) gardent leur règle d'avant : seulement quand les mots saisis rendent peu
  const few = mk(10, ["Paris"], 2, ["gestionnaire de base de données"]);
  await few.done;
  const plenty = mk(10, ["Paris"], FEW, ["gestionnaire de base de données"]);
  await plenty.done;
  ok("hors famille : peu d'offres → variantes de secours ; assez d'offres → aucune", few.batches.length === 2 && plenty.batches.length === 1);
}
done();
