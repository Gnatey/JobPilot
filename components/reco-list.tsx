"use client";
import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { Check, X, Undo2, ExternalLink, Sparkles, Eraser, Search, Loader2, EyeOff, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { ScorePill, isClose } from "./ui/score";
import { Empty } from "./ui/page-title";
import { ReasonChips } from "./reason-chips";
import { BulkDialog } from "./bulk-dialog";
import { checkedLabel, setMany, toggleId } from "@/lib/selection";
import { bulkDecision, useRecoDecision } from "./reco-actions";
import { useFeedback } from "./ui/feedback";
import { refreshBadges } from "./nav";
import { BULK_REASON, rejectLabel, rejectLabelInline } from "@/lib/types";
import { PRE_FILTERS } from "@/lib/quick-score";
import { fmtDate } from "@/lib/format";
import { WHEN_HELP, recoWhen, whenLabel } from "@/lib/posted";
import { fitLabel } from "@/lib/fit";
import { OLD_LABEL, OLD_REASON } from "@/lib/reco-age";
import { SORT_OPTIONS, sortRecos, type RecoSort } from "@/lib/reco-sort";
import { cannotBeChecked, checkCandidates } from "@/lib/reco-check";
import { CheckRecos } from "./check-recos";
import { GONE_REASON as GONE } from "@/lib/analyze-skips";

export type Reco = {
  id: string; title: string | null; company: string | null; location: string | null; url: string | null;
  source: string | null; origin: string | null; status: string; reject_reason: string | null;
  received_at: string | null; posted_at?: string | null; offer_id: string | null; score: number; ai: boolean; matched: string[];
  senior: boolean; years: number | null; penalties: string[]; read?: boolean; excerpt?: string;
};

const TABS = [
  { id: "todo", label: "À trier", match: (s: string) => s === "new" || s === "analyzed" },
  { id: "accepted", label: "Acceptées", match: (s: string) => s === "accepted" },
  { id: "rejected", label: "Écartées", match: (s: string) => s === "rejected" },
  { id: "hidden", label: "Masquées", match: (s: string) => s === "filtered" },
] as const;

/** Offres plus anciennes que celles chargées dans chaque onglet : comptées, mais pas affichées. */
export type RecoRest = { todo: number; todoFit: number; accepted: number; rejected: number; hidden: number };
const NO_REST: RecoRest = { todo: 0, todoFit: 0, accepted: 0, rejected: 0, hidden: 0 };

export function RecoList({ recos, rest = NO_REST, rules, decided, reasons }: { recos: Reco[]; rest?: RecoRest; rules: string[]; decided: number; reasons: Record<string, number> }) {
  const { toast, confirm } = useFeedback();
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("todo");
  const [fitOnly, setFitOnly] = useState(true);
  const [minScore, setMinScore] = useState(0);
  const [source, setSource] = useState("");
  const [sort, setSort] = useState<RecoSort>("date"); // le pré-score ne sépare presque rien (tout est entre 0 et 49) : par défaut, les plus récemment publiées d'abord
  const [q, setQ] = useState("");
  const [items, setItems] = useState(recos);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [diag, setDiag] = useState<string | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set()); // offres cochées (tri en lot)
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const router = useRouter();

  const patch = useCallback((id: string, p: Partial<Reco>) => setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...p } : x))), []);
  const undo = useCallback((id: string) => setItems((xs) => xs.map((x) => (x.id === id ? { ...x, status: x.offer_id ? "analyzed" : "new", reject_reason: null } : x))), []);
  const { decide, busy } = useRecoDecision(undo);

  const sources = useMemo(() => [...new Set(recos.map((r) => r.source).filter(Boolean))] as string[], [recos]);
  const t = TABS.find((x) => x.id === tab)!;
  const inTab = items.filter((r) => t.match(r.status));
  const matchesText = (r: Reco) => !q || `${r.title} ${r.company} ${r.location}`.toLowerCase().includes(q.toLowerCase());
  const base = inTab.filter((r) => (!source || r.source === source) && matchesText(r) && (tab !== "todo" || !fitOnly || !r.senior));
  const shown = base.filter((r) => tab !== "todo" || r.score >= minScore);
  const list = tab === "todo" ? sortRecos(shown, sort) : shown.sort((a, b) => (b.received_at ?? "").localeCompare(a.received_at ?? ""));
  /** Cases à cocher : À trier, Écartées et Masquées (une offre acceptée vit dans Offres & CV, qui a sa propre suppression en masse). */
  const selectable = tab !== "accepted";
  /** Seules les offres cochées ET affichées comptent : une offre cochée puis masquée par un filtre n'est jamais touchée. */
  const chosen = selectable ? list.filter((r) => picked.has(r.id)) : [];
  const indent = (r: Reco) => (r.ai || isClose(r.score) ? (selectable ? "md:pl-[8.4rem]" : "md:pl-[6.5rem]") : selectable ? "md:pl-[1.9rem]" : "");
  /** Offres à trier affichées dont on peut vérifier le lien (jamais analysées, avec une adresse) : « Vérifier les annonces ». */
  const checkList = tab === "todo" ? checkCandidates(list) : [];
  const hiddenSenior = inTab.filter((r) => r.senior).length;
  const belowMin = tab === "todo" && minScore > 0 ? base.filter((r) => r.score < minScore) : [];
  const todoCount = items.filter((r) => TABS[0].match(r.status) && (!fitOnly || !r.senior)).length;
  /** Offres de cet onglet plus anciennes que la liste chargée (comptées dans le chiffre de l'onglet, non affichées). */
  const older = (id: (typeof TABS)[number]["id"]) => (id === "todo" ? (fitOnly ? rest.todoFit : rest.todo) : rest[id]);
  const olderHere = older(tab);

  async function act(r: Reco, d: "accept" | "reject" | "restore", reason?: string) {
    const res = await decide(r, d, reason);
    if (!res) return;
    setRejecting(null);
    patch(r.id, { status: d === "accept" ? "accepted" : d === "reject" ? "rejected" : r.offer_id ? "analyzed" : "new", reject_reason: reason ?? null, offer_id: res.offer_id ?? r.offer_id });
  }

  /** « Garder » une offre masquée : elle revient dans À trier et le filtre ne la masque plus. */
  async function keep(r: Reco) {
    const res = await bulkDecision([r.id], "keep");
    if (!res.ok) return toast(res.error, { tone: "err" });
    patch(r.id, { status: "new", reject_reason: "garde" });
    refreshBadges();
    toast("Remise dans ta liste à trier.", { tone: "info" });
  }

  /** Lance la vraie analyse (IA) de l'offre, puis ouvre le diagnostic. Sans texte d'annonce, on propose de le coller. */
  async function diagnose(r: Reco) {
    setDiag(r.id);
    try {
      const res = await fetch(`/api/recommendations/${r.id}/diagnostic`, { method: "POST" });
      const j = await res.json().catch(() => ({}));
      if (res.ok && j.offer_id) { router.push(`/offres/${j.offer_id}`); return; }
      if (res.status === 410) { // annonce retirée : le serveur l'a déjà rangée dans les Écartées
        patch(r.id, { status: "rejected", reject_reason: "expiree" });
        refreshBadges();
        toast(j.error ?? "Cette offre n'est plus disponible.", { tone: "info", ms: 8000 });
        setDiag(null);
        return;
      }
      if (res.status === 422) { // pas de texte lisible (Indeed…) : on ouvre la page de collage, avec le lien déjà rempli pour retrouver l'annonce
        toast(j.error ?? "Il me faut le texte de l'annonce.", { tone: "info", ms: 7000 });
        setDiag(null);
        router.push(`/offres/nouvelle?reco=${r.id}&needtext=1${r.url ? `&url=${encodeURIComponent(r.url)}` : ""}`);
        return;
      }
      toast(j.error ?? "L'analyse a échoué, réessaie.", { tone: "err" });
    } catch {
      toast("Connexion interrompue, réessaie.", { tone: "err" });
    }
    setDiag(null);
  }

  async function clearBelow() {
    const ids = belowMin.map((r) => r.id);
    const ok = await confirm({ title: `Écarter ${ids.length} offre${ids.length > 1 ? "s" : ""} ${minScore >= 70 ? "hors bonnes pistes" : "peu probable" + (ids.length > 1 ? "s" : "")} ?`, body: "Elles passent dans les Écartées avec la raison « score trop bas ». Tu peux annuler juste après.", confirmLabel: "Écarter", danger: true });
    if (!ok) return;
    const r = await bulkDecision(ids, "reject");
    if (!r.ok) return toast(r.error, { tone: "err" });
    setItems((xs) => xs.map((x) => (ids.includes(x.id) ? { ...x, status: "rejected", reject_reason: "score_bas" } : x)));
    refreshBadges();
    toast(`${ids.length} offre${ids.length > 1 ? "s" : ""} écartée${ids.length > 1 ? "s" : ""}`, {
      action: { label: "Annuler", run: async () => { await bulkDecision(ids, "restore"); setItems((xs) => xs.map((x) => (ids.includes(x.id) ? { ...x, status: x.offer_id ? "analyzed" : "new", reject_reason: null } : x))); refreshBadges(); } },
    });
  }

  /** Les identifiants traités par un tri en lot : l'écran ne change que ceux-là, même si une requête a échoué au milieu. */
  const applyDone = (done: string[], p: (x: Reco) => Partial<Reco>) => {
    const set = new Set(done);
    setItems((xs) => xs.map((x) => (set.has(x.id) ? { ...x, ...p(x) } : x)));
    setPicked((s) => { const next = new Set(s); for (const id of done) next.delete(id); return next; });
  };
  const backTo = (x: Reco): Partial<Reco> => ({ status: x.offer_id ? "analyzed" : "new", reject_reason: null });

  /** « Écarter la sélection » : toutes les offres cochées passent dans Écartées, avec la raison choisie (sinon la raison neutre « en lot »). Annulable. */
  async function rejectChosen(reason?: string) {
    const ids = chosen.map((r) => r.id);
    if (!ids.length) return;
    const why = reason ?? BULK_REASON;
    setBulkBusy(true);
    const res = await bulkDecision(ids, "reject", why);
    setBulkBusy(false);
    setBulkOpen(false);
    if (res.done.length) { applyDone(res.done, () => ({ status: "rejected", reject_reason: why })); refreshBadges(); }
    if (!res.ok) return toast(`${res.done.length ? `${res.done.length} offre${res.done.length > 1 ? "s" : ""} écartée${res.done.length > 1 ? "s" : ""}, pas les autres : ` : ""}${res.error}`, { tone: "err" });
    const n = res.done.length;
    toast(`${n} offre${n > 1 ? "s" : ""} écartée${n > 1 ? "s" : ""}${reason ? ` (${rejectLabelInline(reason)})` : ""}`, {
      action: { label: "Annuler", run: async () => {
        const u = await bulkDecision(res.done, "restore");
        if (u.done.length) { setItems((xs) => xs.map((x) => (u.done.includes(x.id) ? { ...x, ...backTo(x) } : x))); refreshBadges(); }
        if (!u.ok) toast(u.error, { tone: "err" });
      } },
    });
  }

  /** « Remettre à trier » (Écartées) et « Garder dans ma liste » (Masquées), pour toute la sélection. */
  async function moveChosen(decision: "restore" | "keep") {
    const ids = chosen.map((r) => r.id);
    if (!ids.length) return;
    setBulkBusy(true);
    const res = await bulkDecision(ids, decision);
    setBulkBusy(false);
    if (res.done.length) {
      applyDone(res.done, decision === "keep" ? () => ({ status: "new", reject_reason: "garde" }) : backTo);
      refreshBadges();
    }
    const n = res.done.length;
    if (!res.ok) return toast(`${n ? `${n} offre${n > 1 ? "s" : ""} déplacée${n > 1 ? "s" : ""}, pas les autres : ` : ""}${res.error}`, { tone: "err" });
    toast(decision === "keep" ? `${n} offre${n > 1 ? "s remises" : " remise"} dans ta liste à trier.` : `${n} offre${n > 1 ? "s remises" : " remise"} à trier.`, { tone: "info" });
  }

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="grid w-full grid-cols-4 gap-1 rounded-full border border-line bg-surface p-1 sm:flex sm:w-auto" role="tablist">
          {TABS.map((x) => {
            const n = items.filter((r) => x.match(r.status) && (x.id !== "todo" || !fitOnly || !r.senior)).length + older(x.id); // même chiffre que le menu : sans les offres masquées, anciennes comprises
            return (
              <button key={x.id} role="tab" aria-selected={tab === x.id} onClick={() => { setTab(x.id); setPicked(new Set()); }}
                className={`rounded-full px-1 py-1.5 text-sm transition-colors sm:px-4 ${tab === x.id ? "bg-ink font-semibold text-paper" : "text-muted hover:text-ink"}`}>
                {x.label} <span className={`block sm:ml-0.5 sm:inline ${tab === x.id ? "opacity-70" : ""}`}>{n}</span>
              </button>
            );
          })}
        </div>
      </div>

      {olderHere > 0 && (
        <p className="mb-4 max-w-[70ch] text-sm text-muted">
          Les plus récentes sont affichées. {olderHere} offre{olderHere > 1 ? "s" : ""} plus ancienne{olderHere > 1 ? "s" : ""} {olderHere > 1 ? "sont gardées" : "est gardée"} mais pas listée{olderHere > 1 ? "s" : ""} ici
          {tab === "todo" ? " : la liste affiche d'abord les plus récentes." : "."}
        </p>
      )}

      {tab === "todo" && checkList.length > 0 && (
        <CheckRecos
          recos={checkList}
          onRejected={(ids) => setItems((xs) => xs.map((x) => (ids.includes(x.id) ? { ...x, status: "rejected", reject_reason: GONE } : x)))}
          onRestored={(ids) => setItems((xs) => xs.map((x) => (ids.includes(x.id) ? { ...x, status: x.offer_id ? "analyzed" : "new", reject_reason: null } : x)))}
          onPosted={(found) => setItems((xs) => xs.map((x) => { const f = found.find((p) => p.id === x.id); return f && !x.posted_at ? { ...x, posted_at: f.posted } : x; }))}
        />
      )}

      {tab === "todo" && (
        <div className="mb-5 grid gap-3 sm:grid-cols-[1fr_auto_auto_auto] sm:items-center">
          <label className="relative block">
            <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
            <input className="field !pl-10" placeholder="Filtrer par poste, entreprise, ville…" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
          <select className="field sm:w-48" aria-label="Source" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">Toutes les sources</option>
            {sources.map((s) => <option key={s}>{s}</option>)}
          </select>
          <select className="field sm:w-52" aria-label="Niveau minimum" value={minScore} onChange={(e) => setMinScore(Number(e.target.value))}>
            {PRE_FILTERS.map((f) => <option key={f.min} value={f.min}>{f.label}</option>)}
          </select>
          <select className="field sm:w-56" aria-label="Trier par" value={sort} onChange={(e) => setSort(e.target.value as RecoSort)}>
            {SORT_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          </select>
          <label className="flex items-start gap-2 text-sm sm:col-span-4">
            <input type="checkbox" checked={fitOnly} onChange={(e) => setFitOnly(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-marigold)]" />
            <span>
              Adaptées à mon expérience
              {fitOnly && hiddenSenior > 0 && <span className="text-muted"> : {hiddenSenior} offre{hiddenSenior > 1 ? "s" : ""} trop senior{hiddenSenior > 1 ? "s" : ""} masquée{hiddenSenior > 1 ? "s" : ""}</span>}
            </span>
          </label>
          {shown.length > 0 && (
            <p className="text-xs text-muted sm:col-span-4">
              {(() => {
                const n = { posted: 0, received: 0, added: 0 };
                for (const r of shown) { const w = recoWhen(r); if (w.at) n[w.kind]++; }
                const parts = [n.posted ? `${n.posted} publiée${n.posted > 1 ? "s" : ""} (date du site)` : "", n.received ? `${n.received} reçue${n.received > 1 ? "s" : ""} (date de l'e-mail d'alerte)` : "", n.added ? `${n.added} ajoutée${n.added > 1 ? "s" : ""} (date de la prise dans JobPilot)` : ""].filter(Boolean);
                return parts.length ? <>Dates : {parts.join(", ")}. Le tri se fait sur la date de publication quand le site la donne. « Vérifier les annonces » la relève sur les pages qui l'indiquent.</> : null;
              })()}
            </p>
          )}
          {belowMin.length > 0 && (
            <div className="sm:col-span-4">
              <button className="btn btn-sm" onClick={clearBelow}><Eraser size={15} /> Écarter les {belowMin.length} offres {minScore >= 70 ? "qui ne sont pas des bonnes pistes" : "peu probables"}</button>
            </div>
          )}
        </div>
      )}

      {tab === "hidden" && (
        <p className="mb-4 flex max-w-[70ch] items-start gap-2 text-sm text-muted">
          <EyeOff size={16} className="mt-0.5 shrink-0" />
          <span>Ces offres ne correspondent pas à ce que tu as demandé (stages et alternances si tu n'as pas coché ces contrats, métiers éloignés de tes postes visés), ou sont restées plus de 3 semaines sans décision. Rien n'est supprimé : « Garder dans ma liste » les remet à trier, et elles ne sont plus jamais rangées.</span>
        </p>
      )}
      {selectable && list.length > 0 && (
        <p className="mb-3 text-sm text-muted" role="status" aria-live="polite">
          {list.length} offre{list.length > 1 ? "s" : ""} affichée{list.length > 1 ? "s" : ""}.{" "}
          {chosen.length < list.length && <button type="button" className="link hit font-semibold" onClick={() => setPicked((s) => setMany(s, list.map((r) => r.id), true))}>Tout cocher ({list.length})</button>}
          {chosen.length > 0 && <>{chosen.length < list.length ? " · " : ""}<button type="button" className="link hit font-semibold" onClick={() => setPicked((s) => setMany(s, list.map((r) => r.id), false))}>Tout décocher</button></>}
        </p>
      )}
      {!list.length ? (
        <Empty icon={<Sparkles />}>
          {tab === "todo"
            ? q || source || minScore ? "Aucune offre ne correspond à ces filtres." : <>Rien à trier. <Link href="/recherche" className="link font-semibold text-ink">Sauvegarde une recherche</Link> : elle tournera chaque matin.</>
            : tab === "accepted" ? "Aucune offre acceptée pour l'instant." : tab === "hidden" ? "Aucune offre masquée : tout ce qui arrive correspond à ce que tu as demandé." : "Aucune offre écartée."}
        </Empty>
      ) : (
        <div className="@container">
        <ul className="list @4xl:grid @4xl:grid-cols-2 @4xl:gap-3 @4xl:!border-0 @4xl:!bg-transparent @4xl:!overflow-visible">
          {list.map((r) => (
            <li key={r.id} className="px-4 py-4 @4xl:rounded-2xl @4xl:border @4xl:border-line @4xl:bg-surface">
              <div className="flex items-start gap-3.5">
                {selectable && (
                  <input
                    type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-marigold)]" checked={picked.has(r.id)}
                    onChange={() => setPicked((s) => toggleId(s, r.id))} aria-label={`Cocher : ${r.title ?? "offre"}`}
                  />
                )}
                {(r.ai || isClose(r.score)) && (
                  <div className="w-[5.6rem] shrink-0 pt-0.5 text-center">
                    <ScorePill value={r.score} estimate={!r.ai} />
                    <p className="mt-0.5 text-[0.65rem] text-muted">{r.ai ? "analyse complète" : r.read ? "pré-tri, annonce lue" : "pré-tri, titre seul"}</p>
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-semibold leading-snug">{r.title}</p>
                  <p className="text-sm text-muted">{[r.company, r.location].filter(Boolean).join(", ")}</p>
                  <p className="mt-0.5 text-xs text-muted">
                    {r.source}{r.origin === "email" ? " (alerte email)" : ""}{(() => { const w = recoWhen(r); const label = whenLabel(w); return label ? <>, <span title={WHEN_HELP[w.kind]}>{label}</span> ({fmtDate(w.at)})</> : <>, {fmtDate(r.received_at)}</>; })()}
                    {r.years != null ? `, ${r.years === 0 ? "débutant accepté" : `${r.years} an${r.years > 1 ? "s" : ""} demandé${r.years > 1 ? "s" : ""}`}` : ""}
                  </p>
                  {r.matched.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {r.matched.map((m) => <span key={m} className="tag tag-good">{m}</span>)}
                    </div>
                  )}
                  {r.penalties.length > 0 && tab === "todo" && <p className="mt-1.5 text-xs text-bad">{r.penalties.join(" ; ")}</p>}
                  {tab === "todo" && cannotBeChecked(r.url) && (
                    <p className="mt-1.5"><span className="tag tag-warn" title="Indeed refuse la lecture automatique : JobPilot ne peut pas voir si l'annonce est encore en ligne ni les années demandées. Ouvre l'annonce pour le vérifier.">Non vérifiable (Indeed) : ouvre l'annonce</span></p>
                  )}
                  {r.status === "rejected" && <p className="mt-1.5 text-sm">Raison : {rejectLabel(r.reject_reason)}</p>}
                  {r.status === "filtered" && <p className="mt-1.5 text-sm text-muted">Masquée : {fitLabel(r.reject_reason) ?? (r.reject_reason === OLD_REASON ? OLD_LABEL : "ne correspond pas à ton profil")}</p>}
                </div>
              </div>

              <div className={`mt-3 flex flex-wrap gap-2 ${indent(r)}`}>
                {tab === "todo" && (
                  <>
                    <button className="btn btn-sm border-ink" disabled={busy === r.id} onClick={() => act(r, "accept")}><Check size={16} className="text-good" /> Je candidate</button>
                    <button className="btn btn-sm" onClick={() => setRejecting(rejecting === r.id ? null : r.id)}><X size={16} /> Pas pour moi</button>
                    {r.offer_id
                      ? <Link href={`/offres/${r.offer_id}`} className="btn btn-sm btn-ghost"><Sparkles size={16} /> Voir l'analyse</Link>
                      : <button className="btn btn-sm btn-ghost" disabled={diag === r.id} onClick={() => diagnose(r)}>
                          {diag === r.id ? <><Loader2 size={16} className="animate-spin" /> Analyse en cours…</> : <><Sparkles size={16} /> Voir le diagnostic</>}
                        </button>}
                  </>
                )}
                {tab === "accepted" && (r.offer_id
                  ? <Link href={`/offres/${r.offer_id}`} className="btn btn-sm">Ouvrir l'offre et le CV</Link>
                  : <Link href={`/offres/nouvelle?reco=${r.id}&then=cv${r.url ? `&url=${encodeURIComponent(r.url)}&auto=1` : "&needtext=1"}`} className="btn btn-sm btn-primary">Faire le CV</Link>)}
                {tab === "hidden" && <button className="btn btn-sm" onClick={() => keep(r)}><RotateCcw size={16} /> Garder dans ma liste</button>}
                {(tab === "accepted" || tab === "rejected") && <button className="btn btn-sm btn-ghost" onClick={() => act(r, "restore")}><Undo2 size={16} /> Remettre à trier</button>}
                {r.url && <a href={r.url} target="_blank" rel="noreferrer" className="btn btn-sm btn-ghost"><ExternalLink size={16} /> Annonce</a>}
              </div>

              {rejecting === r.id && (
                <div className={`rise mt-3 ${indent(r)}`}>
                  <p className="mb-1.5 text-sm text-muted">Pourquoi ? L'app s'en sert pour mieux trier les prochaines.</p>
                  <ReasonChips disabled={busy === r.id} onPick={(reason) => act(r, "reject", reason)} />
                </div>
              )}
            </li>
          ))}
        </ul>
        </div>
      )}

      {chosen.length > 0 && (
        <div
          className="no-print sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-20 mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface p-3 shadow-lift md:bottom-4"
          role="region" aria-label="Offres cochées"
        >
          <p className="min-w-0 flex-1 basis-32 text-sm font-semibold">{checkedLabel(chosen.length)}</p>
          {tab === "todo" && <button type="button" className="btn btn-primary btn-sm" disabled={bulkBusy} onClick={() => setBulkOpen(true)}><X size={15} aria-hidden /> Écarter la sélection</button>}
          {tab === "rejected" && <button type="button" className="btn btn-sm" disabled={bulkBusy} onClick={() => void moveChosen("restore")}><Undo2 size={15} aria-hidden /> Remettre à trier</button>}
          {tab === "hidden" && <button type="button" className="btn btn-sm" disabled={bulkBusy} onClick={() => void moveChosen("keep")}><RotateCcw size={15} aria-hidden /> Garder dans ma liste</button>}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPicked(new Set())} aria-label="Tout décocher" disabled={bulkBusy}><X size={15} aria-hidden /> Décocher</button>
        </div>
      )}
      <BulkDialog
        open={bulkOpen && chosen.length > 0}
        title={`Écarter ${chosen.length} offre${chosen.length > 1 ? "s" : ""} ?`}
        confirmLabel="Écarter sans préciser"
        busy={bulkBusy}
        onConfirm={(reason) => void rejectChosen(reason)}
        onClose={() => setBulkOpen(false)}
      >
        Elles passent dans l'onglet Écartées : rien n'est supprimé, tu pourras les remettre à trier, et « Annuler » reste proposé juste après. Sans raison, elles ne servent pas à apprendre tes goûts.
      </BulkDialog>

      <details className="mt-8 rounded-2xl border border-line p-4">
        <summary className="cursor-pointer font-semibold">Ce que l'app a appris de tes choix ({decided} offre{decided > 1 ? "s" : ""} triée{decided > 1 ? "s" : ""})</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">{rules.map((r) => <li key={r}>{r}</li>)}</ul>
        {Object.keys(reasons).length > 0 && (
          <p className="mt-3 text-sm">
            Raisons d'écart : {Object.entries(reasons).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${rejectLabelInline(k)} (${n})`).join(", ")}.
          </p>
        )}
        {decided < 10 && <p className="mt-2 text-sm text-muted">Les règles se précisent à partir d'une dizaine d'offres triées.</p>}
      </details>
    </>
  );
}
