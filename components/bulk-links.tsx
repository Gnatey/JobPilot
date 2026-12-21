"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { Loader2, ListPlus } from "lucide-react";
import { parseLinks, MAX_LINKS } from "@/lib/bulk-links";
import { useClaudeLaunch, launchLinks } from "@/components/ask-claude";
import { useFeedback } from "@/components/ui/feedback";

type Report = { total: number; added: number; known: number; analyzed: number; tracked: number; failed: number; stopped: string | null; launched: "claude" | "failed" | "none"; note: string | null; url: string | null };

/**
 * « Plusieurs liens d'un coup » (paquet 69 ; Juliana : « pouvoir mettre des liens en masse pour les faire analyser par l'automate »). On colle n'importe quel texte qui contient des liens (messages
 * WhatsApp compris) ; chaque lien est rangé comme ligne « À analyser » d'Offres & CV par « Garder » (SANS IA, jamais de doublon : la route `keep` retrouve la ligne par son adresse), l'un après
 * l'autre. Pour le propriétaire dont la routine est branchée, UNE session de Claude analyse ensuite toutes ces lignes (rien d'autre : aucun statut ne change, rien n'est écarté) ; pour les autres
 * comptes, « Tout analyser » d'Offres & CV s'en charge avec l'IA gratuite.
 */
export function BulkLinks() {
  const withClaude = useClaudeLaunch();
  const { toast } = useFeedback();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const [report, setReport] = useState<Report | null>(null);
  const found = useMemo(() => parseLinks(text), [text]);

  async function run() {
    if (!found.links.length || busy) return;
    setBusy(true);
    setDone(0);
    setReport(null);
    const r: Report = { total: found.links.length, added: 0, known: 0, analyzed: 0, tracked: 0, failed: 0, stopped: null, launched: "none", note: null, url: null };
    for (const [i, l] of found.links.entries()) {
      setDone(i);
      const res = await fetch("/api/offers/keep", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: l.url, title: l.title || undefined, company: l.company || undefined }),
      }).catch(() => null);
      const j = res ? await res.json().catch(() => ({})) : {};
      if (res?.status === 401) { r.stopped = "Ta session a expiré : reconnecte-toi, puis recolle tes liens (ceux déjà rangés ne seront pas doublés)."; break; }
      if (res?.status === 409) { r.stopped = typeof j.error === "string" ? j.error : "Il faut d'abord mettre la base à jour."; break; }
      if (!res?.ok) { r.failed++; continue; }
      if (j.outcome === "kept") r.added++;
      else if (j.outcome === "exists") r.known++;
      else if (j.outcome === "analyzed") r.analyzed++;
      else if (j.outcome === "tracked") r.tracked++;
      else r.failed++;
    }
    setDone(found.links.length);
    // Claude analyse d'un coup toutes les lignes « À analyser » (celles qu'on vient de ranger et celles d'avant) ; seulement s'il y en a
    if (withClaude && !r.stopped && (r.added > 0 || r.known > 0)) {
      const l = await launchLinks();
      if (l.kind === "launched") { r.launched = "claude"; r.url = l.url; }
      else if (l.kind === "error") { r.launched = "failed"; r.note = `Le lancement automatique n'a pas abouti : ${l.error} Tes liens sont rangés : « Tout analyser » dans Offres & CV les analysera avec l'IA gratuite.`; toast(r.note, { tone: "info", ms: 8000 }); }
    }
    setBusy(false);
    setReport(r);
    if (!r.stopped && r.failed === 0) setText("");
  }

  const n = found.links.length;
  return (
    <section className="card mb-6 mt-8 max-w-2xl p-5" aria-labelledby="bulk-title">
      <h2 id="bulk-title" className="text-lg font-semibold">Plusieurs liens d'un coup</h2>
      <p className="mt-1 text-sm text-muted">
        Colle ici tout ce que tu as récupéré : des liens, ou des messages entiers (WhatsApp, e-mails) qui en contiennent. Je range chaque lien dans <Link href="/offres" className="link">Offres & CV</Link> sans doublon
        {withClaude ? ", puis je les analyse tous" : ", puis « Tout analyser » les analyse"}.
      </p>
      <label className="mt-3 block">
        <span className="sr-only">Liens ou messages à analyser</span>
        <textarea rows={6} className="field text-sm" value={text} onChange={(e) => setText(e.target.value)} disabled={busy}
          placeholder={"https://careers.keolis.com/…\nhttps://fr.indeed.com/viewjob?jk=…\nAnnonce transférée depuis Hellowork : …"} />
      </label>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" className="btn btn-primary" onClick={run} disabled={busy || n === 0}>
          {busy ? <><Loader2 size={17} className="animate-spin" /> {Math.min(done + 1, n)} / {n}</> : <><ListPlus size={17} /> {n > 0 ? `Ranger ${n} lien${n > 1 ? "s" : ""}${withClaude ? " et les faire analyser" : ""}` : "Ranger les liens"}</>}
        </button>
        {text.trim() && !busy && <span className="text-sm text-muted" aria-live="polite">{n === 0 ? "Aucun lien trouvé dans ce texte." : `${n} lien${n > 1 ? "s" : ""} trouvé${n > 1 ? "s" : ""}${found.over ? ` (les ${found.over} suivants sont ignorés : ${MAX_LINKS} au plus à la fois)` : ""}.`}</span>}
      </div>
      {report && (
        <div className="mt-4 rounded-xl border border-marigold/60 bg-marigold/10 p-3 text-sm" role="status">
          <p className="font-semibold">
            {report.added > 0 ? `${report.added} lien${report.added > 1 ? "s" : ""} rangé${report.added > 1 ? "s" : ""}` : "Aucun nouveau lien rangé"}
            {report.known > 0 ? `, ${report.known} déjà dans ta liste` : ""}
            {report.analyzed > 0 ? `, ${report.analyzed} déjà analysé${report.analyzed > 1 ? "s" : ""}` : ""}
            {report.tracked > 0 ? `, ${report.tracked} déjà dans ton suivi` : ""}
            {report.failed > 0 ? `, ${report.failed} en échec (recolle-les)` : ""}.
          </p>
          {report.stopped && <p className="mt-1 text-bad">{report.stopped}</p>}
          {report.launched === "claude" && (
            <p className="mt-1">Tes liens sont en cours d'analyse : les offres arrivent dans <Link href="/offres" className="link font-semibold">Offres & CV</Link> avec leur score. Aucun statut ne change et rien n'est écarté : les offres sont analysées, c'est tout.</p>
          )}
          {report.launched === "failed" && report.note && <p className="mt-1">{report.note}</p>}
          {report.launched === "none" && !report.stopped && (report.added > 0 || report.known > 0) && <p className="mt-1">Ils attendent dans <Link href="/offres" className="link font-semibold">Offres & CV</Link> : « Tout analyser » les analyse.</p>}
        </div>
      )}
    </section>
  );
}
