// Suppression en masse (5 décembre 2026) : Offres & CV supprime vraiment, Recommandées écarte en lot (réversible, jamais de suppression définitive).
import { readFileSync } from "node:fs";
import { chunk, deleteBody, deleteSummary, deleteUrl, deletionMessage, pickRows, runDeletion, type BulkRow, type Send } from "../lib/bulk-delete";
import { BULK_REASON, NEUTRAL_REASONS, rejectLabel } from "../lib/types";
import { ok, done } from "./helpers";

const rows: BulkRow[] = [
  { key: "a1", kind: "app", title: "Analyste BI", cv: 0 },
  { key: "o1", kind: "offer", title: "DBA", cv: 2 },
  { key: "o2", kind: "offer", title: "Data analyst", cv: 0 },
  { key: "a2", kind: "app", title: "Chef de projet", cv: 0 },
];

// ---------- Choix des lignes ----------
ok("pickRows garde l'ordre de la liste et ignore une ligne disparue", pickRows(["o2", "a1", "zzz"], rows).map((r) => r.key).join() === "a1,o2");
ok("rien de coché : rien à supprimer", pickRows([], rows).length === 0);

// ---------- Ce que la fenêtre annonce ----------
const d = deleteSummary(rows);
ok("comptes : lignes « À analyser », offres analysées, CV perdus", d.apps === 2 && d.offers === 2 && d.cv === 2 && d.offersWithCv === 1);
const body = deleteBody(rows);
ok("le texte nomme les deux sortes de lignes", body.includes("2 lignes « À analyser »") && body.includes("2 offres analysées"));
ok("il dit ce qui part avec une offre analysée : analyse, CV, ligne de Suivi", body.includes("l'analyse") && body.includes("CV") && body.includes("Suivi"));
ok("il annonce le nombre de CV perdus", body.includes("2 CV ou lettres générés pour 1 offre"));
ok("il dit que c'est définitif et qu'une candidature envoyée est protégée", body.includes("définitive") && body.includes("candidature déjà envoyée n'est jamais supprimée"));
ok("une seule ligne « À analyser » : singulier, pas de phrase sur les offres", deleteBody([rows[0]]).includes("1 ligne « À analyser »") && !deleteBody([rows[0]]).includes("analysée"));
ok("une seule offre sans CV : « avec elle », pas de décompte de CV", (() => { const t = deleteBody([rows[2]]); return t.includes("avec elle") && !t.includes("CV ou lettre"); })());

// ---------- Mêmes routes que la corbeille d'une ligne ----------
ok("une offre analysée part par /api/offers/:id", deleteUrl(rows[1]) === "/api/offers/o1");
ok("une ligne « À analyser » part par /api/applications/:id", deleteUrl(rows[0]) === "/api/applications/a1");

// ---------- Exécution ----------
function fake(statuses: Record<string, number | null>) {
  const calls: { url: string; body: { reason?: string } }[] = [];
  const send: Send = async (url, body) => {
    calls.push({ url, body });
    const id = url.split("/").pop()!;
    const s = statuses[id];
    return s === null ? null : { status: s ?? 200 };
  };
  return { calls, send };
}

{
  const f = fake({});
  const steps: number[] = [];
  const r = await runDeletion(rows, undefined, f.send, (n) => steps.push(n));
  ok("tout passe : tout est supprimé, une requête par ligne, dans l'ordre", r.deleted.join() === "a1,o1,o2,a2" && f.calls.length === 4 && f.calls[0].url === "/api/applications/a1");
  ok("le compteur avance ligne par ligne", steps.join() === "1,2,3,4");
  ok("sans raison, le corps est vide (comme « Supprimer sans préciser »)", f.calls.every((c) => c.body.reason === undefined));
  ok("message : 4 lignes supprimées", deletionMessage(r) === "4 lignes supprimées.");
}
{
  const f = fake({});
  await runDeletion(rows.slice(0, 2), "trop_senior", f.send);
  ok("la raison choisie part avec chaque ligne", f.calls.length === 2 && f.calls.every((c) => c.body.reason === "trop_senior"));
}
{
  const f = fake({ o1: 409 });
  const r = await runDeletion(rows, undefined, f.send);
  ok("409 : une candidature déjà envoyée est gardée, jamais comptée en échec, les autres partent", r.kept === 1 && r.failed === 0 && r.deleted.join() === "a1,o2,a2");
  ok("message : dit qu'elle est gardée et où la gérer", deletionMessage(r).includes("1 gardée : candidature déjà envoyée, à gérer dans Suivi"));
}
{
  const f = fake({ o2: 404 });
  const r = await runDeletion(rows, undefined, f.send);
  ok("404 : la ligne est déjà partie, le but est atteint", r.deleted.includes("o2") && r.failed === 0);
}
{
  const f = fake({ o1: 500, a2: null });
  const r = await runDeletion(rows, undefined, f.send);
  ok("une erreur serveur ou une coupure n'arrête pas les suivantes et reste comptée", r.failed === 2 && r.deleted.join() === "a1,o2" && f.calls.length === 4);
  ok("message : dit que les lignes restent cochées", deletionMessage(r).includes("2 n'ont pas pu l'être") && deletionMessage(r).includes("elles restent cochées"));
}
{
  const f = fake({ o1: 401 });
  const r = await runDeletion(rows, undefined, f.send);
  ok("401 : on s'arrête tout de suite, le reste n'est pas tenté mais compté", f.calls.length === 2 && r.signedOut && r.failed === 3 && r.deleted.join() === "a1");
  ok("message : session expirée, le reste est resté coché", deletionMessage(r).includes("session expirée") && deletionMessage(r).includes("resté coché"));
}
ok("rien n'est parti : « Rien n'a été supprimé. »", deletionMessage({ deleted: [], kept: 0, failed: 0, signedOut: false }) === "Rien n'a été supprimé.");

// ---------- Paquets ----------
ok("chunk : 250 identifiants font 100 + 100 + 50", chunk(Array.from({ length: 250 }, (_, i) => i), 100).map((c) => c.length).join() === "100,100,50");
ok("chunk : liste vide = aucun paquet, taille absurde = 1", chunk([], 100).length === 0 && chunk([1, 2], 0).length === 2);

// ---------- Recommandées : écarter en lot sans rien perdre ----------
ok("la raison « en lot » est neutre : elle n'apprend aucun goût", BULK_REASON === "en_lot" && NEUTRAL_REASONS.includes(BULK_REASON));
ok("elle a un libellé lisible dans l'onglet Écartées", rejectLabel(BULK_REASON) === "Écartée en lot");

const src = (p: string) => readFileSync(p, "utf8");
const ws = src("components/offers-workspace.tsx");
ok("Offres & CV : bouton « Supprimer », fenêtre et suppression par runDeletion", ws.includes("Supprimer") && ws.includes("runDeletion(") && ws.includes("<BulkDialog") && ws.includes("deleteBody("));
ok("Offres & CV : la sélection est disponible dès qu'il y a une ligne (pas seulement les « À analyser »)", ws.includes("selection={items.length > 0 ? selection : undefined}"));
ok("Offres & CV : « Analyser » et « Vérifier » ne reçoivent que les lignes qui s'y prêtent", ws.includes("analyze.current?.start(analyzable)") && ws.includes("check.current?.start(checkable)"));
ok("Offres & CV : une ligne gardée ou en échec reste cochée (seules celles parties sont décochées)", ws.includes("res.deleted"));

const list = src("components/offers-list.tsx");
ok("Offres & CV : la case est posée sur chaque ligne dès qu'il y a une sélection, sans condition sur le genre de ligne", list.includes("{selection && (") && !list.includes('selection && it.kind === "app" && (') && list.includes("Cocher : ${it.title}"));
ok("Offres & CV : « Tout cocher » porte sur toutes les lignes de la recherche", list.includes("Tout cocher (") && list.includes("everyKey"));

const reco = src("components/reco-list.tsx");
ok("Recommandées : écarter la sélection passe par bulkDecision « reject », jamais par une suppression", reco.includes('bulkDecision(ids, "reject", why)') && !reco.includes('method: "DELETE"'));
ok("Recommandées : sans raison choisie, la raison neutre « en lot » est écrite", reco.includes("reason ?? BULK_REASON"));
ok("Recommandées : « Annuler » remet les offres à trier", reco.includes('label: "Annuler"') && reco.includes('bulkDecision(res.done, "restore")'));
ok("Recommandées : pas de case sur l'onglet Acceptées", reco.includes('tab !== "accepted"'));
ok("Recommandées : Écartées → « Remettre à trier », Masquées → « Garder dans ma liste »", reco.includes("Remettre à trier") && reco.includes('moveChosen("keep")') && reco.includes('moveChosen("restore")'));
ok("Recommandées : seules les offres cochées ET affichées sont touchées", reco.includes("list.filter((r) => picked.has(r.id))"));

const actions = src("components/reco-actions.ts");
ok("Recommandées : le tri en lot part par paquets de 100 et rend les identifiants réellement traités", actions.includes("BULK_CHUNK = 100") && actions.includes("chunk(ids, BULK_CHUNK)") && actions.includes("done"));

done();
