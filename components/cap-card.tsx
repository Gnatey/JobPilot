"use client";
import { useCallback, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, CalendarClock, ExternalLink, FileText, Mail, Plane, Sparkles, Star, X, Clock } from "lucide-react";
import type { CapData, CapReco, Stub } from "@/lib/cap";
import { isClose } from "@/components/ui/score";
import { ReasonChips } from "@/components/reason-chips";
import { useRecoDecision } from "@/components/reco-actions";
import { FollowupButton } from "@/components/followup-button";
import { MarkSentButton } from "@/components/app-actions";

/** Billet : corps (ce qu'il y a à faire) et talon (un repère : le score, le délai, l'état du CV). */
function Ticket({ children, stub }: { children: React.ReactNode; stub: React.ReactNode }) {
  return (
    <div className="ticket">
      <div className="ticket-main">{children}</div>
      <div className="ticket-stub">{stub}</div>
    </div>
  );
}
const StubText = ({ stub }: { stub: Stub }) => (
  <>
    <span className="display text-[2.1rem] leading-none">{stub.big}</span>
    <span className="text-[0.78rem] text-chrome-ink">{stub.small}</span>
  </>
);

function RecoStub({ r }: { r: CapReco }) {
  if (r.ai) return <><span className="display text-[2.4rem] leading-none">{r.score}<span className="text-[1.1rem]">%</span></span><span className="text-[0.78rem] text-chrome-ink">compatibilité</span></>;
  if (isClose(r.score)) return <><Star size={30} fill="currentColor" aria-hidden className="text-marigold" /><span className="text-[0.78rem] text-chrome-ink">très proche de ton profil</span></>;
  return <><Plane size={28} aria-hidden className="text-chrome-ink" /><span className="text-[0.78rem] text-chrome-ink">à trier</span></>;
}

/** Les offres à trier, une à une, avec « Je candidate » / « Pas pour moi » / « Plus tard » sur place (aucun rechargement : la carte ne change pas de nature en cours de tri). */
function TriageCap({ cap }: { cap: Extract<CapData, { kind: "triage" }> }) {
  const [queue, setQueue] = useState<string[]>(() => cap.recos.map((r) => r.id));
  const [handled, setHandled] = useState(0);
  const [rejecting, setRejecting] = useState(false);
  const undo = useCallback((id: string) => { setQueue((q) => [id, ...q.filter((x) => x !== id)]); setHandled((n) => Math.max(0, n - 1)); }, []);
  const { decide, busy } = useRecoDecision(undo);
  const byId = new Map(cap.recos.map((r) => [r.id, r]));
  const current = queue.length ? byId.get(queue[0]) ?? null : null;
  const left = Math.max(0, cap.total - handled);

  async function act(r: CapReco, d: "accept" | "reject", reason?: string) {
    const res = await decide(r, d, reason);
    if (!res) return;
    setQueue((q) => q.filter((x) => x !== r.id));
    setHandled((n) => n + 1);
    setRejecting(false);
  }

  if (!current)
    return (
      <div className="rounded-[20px] border border-dashed border-line bg-surface px-5 py-7 text-center">
        <Sparkles className="mx-auto mb-2 text-action" aria-hidden />
        <p className="heading text-xl">{left > 0 ? `${handled} offre${handled > 1 ? "s" : ""} triée${handled > 1 ? "s" : ""}. Il en reste ${left}.` : "Tout est trié. Bien joué."}</p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          {left > 0 && <Link href="/recommandees/tri" className="btn btn-primary">Continuer le tri <ArrowRight size={16} /></Link>}
          <Link href="/recommandees" className="btn">Voir la liste</Link>
        </div>
      </div>
    );

  const r = current;
  const position = handled + 1;
  return (
    <div>
      <Ticket stub={<RecoStub r={r} />}>
        <div className="flex items-start justify-between gap-3">
          <p className="text-sm text-muted" aria-live="polite">Offre {position} sur {cap.recos.length}{cap.total > cap.recos.length ? `, les meilleures des ${cap.total}` : ""}</p>
          {r.url && <a href={r.url} target="_blank" rel="noreferrer" className="hit -mr-1 inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-ink"><ExternalLink size={15} aria-hidden />Annonce<span className="sr-only"> (s'ouvre dans un nouvel onglet)</span></a>}
        </div>
        <h3 className="display mt-1.5 break-words text-[1.7rem] md:text-[2rem]">{r.title}</h3>
        <p className="mt-1.5 text-muted">{[r.company, r.location, r.source].filter(Boolean).join(", ")}</p>
        {r.matched.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Compétences de ton profil trouvées dans l'annonce">
            {r.matched.slice(0, 5).map((m) => <li key={m} className="tag tag-good">{m}</li>)}
          </ul>
        )}
      </Ticket>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button className="btn btn-primary btn-xl" disabled={busy === r.id} onClick={() => act(r, "accept")}><Check size={18} aria-hidden /> Je candidate</button>
        <button className="btn btn-xl" disabled={busy === r.id} aria-expanded={rejecting} onClick={() => setRejecting((v) => !v)}><X size={18} aria-hidden /> Pas pour moi</button>
        {queue.length > 1 && <button className="btn btn-ghost" onClick={() => { setQueue((q) => [...q.slice(1), q[0]]); setRejecting(false); }}><Clock size={16} aria-hidden /> Plus tard</button>}
        <Link href="/recommandees/tri" className="link ml-auto text-sm font-semibold text-muted hover:text-ink">Tri rapide</Link>
      </div>
      {rejecting && (
        <div className="rise mt-3 rounded-2xl border border-line bg-surface p-3.5">
          <p className="mb-2 text-sm text-muted">Pourquoi pas ? Ça m'apprend ce que tu cherches.</p>
          <ReasonChips disabled={busy === r.id} onPick={(reason) => act(r, "reject", reason)} />
        </div>
      )}
    </div>
  );
}

/** « Ta priorité du jour » : ce qu'il y a à faire en premier, avec de quoi le faire sur place. */
export function CapCard({ cap }: { cap: CapData }) {
  return (
    <section aria-labelledby="cap-titre" className="mb-8">
      <h2 id="cap-titre" className="heading mb-4 max-w-[34ch] text-[1.45rem] leading-snug md:text-[1.8rem]">{cap.headline}</h2>

      {cap.kind === "triage" && <TriageCap cap={cap} />}

      {cap.kind === "interview" && (
        <>
          <Ticket stub={<StubText stub={cap.stub} />}>
            <p className="flex items-center gap-2 text-sm text-muted"><CalendarClock size={17} aria-hidden className="text-marigold-deep" />{cap.whenText ?? "Date à fixer"}</p>
            <h3 className="display mt-1.5 text-[1.7rem] md:text-[2rem]">{cap.title}</h3>
            <p className="mt-1.5 text-muted">{cap.company}</p>
          </Ticket>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Link href={cap.href} className="btn btn-primary btn-xl">Préparer l'entretien <ArrowRight size={18} aria-hidden /></Link>
            {cap.others > 0 && <span className="text-sm text-muted">+ {cap.others} autre{cap.others > 1 ? "s" : ""} à préparer plus bas</span>}
          </div>
        </>
      )}

      {cap.kind === "relance" && (
        <>
          <Ticket stub={<StubText stub={cap.stub} />}>
            <p className="flex items-center gap-2 text-sm text-muted"><Mail size={17} aria-hidden />{cap.test ? "Épreuve" : "Entretien"} {cap.since}, sans nouvelles</p>
            <h3 className="display mt-1.5 text-[1.7rem] md:text-[2rem]">{cap.title}</h3>
            <p className="mt-1.5 text-muted">{cap.company}</p>
          </Ticket>
          <div className="mt-3 flex flex-wrap items-start gap-3">
            <FollowupButton id={cap.id} contact={cap.contact} />
            {cap.others > 0 && <span className="self-center text-sm text-muted">+ {cap.others} autre{cap.others > 1 ? "s" : ""} plus bas</span>}
          </div>
        </>
      )}

      {cap.kind === "send" && (
        <>
          <Ticket stub={<StubText stub={cap.stub} />}>
            <p className="flex items-center gap-2 text-sm text-muted"><FileText size={17} aria-hidden />{cap.hasCv ? "CV prêt, il reste à l'envoyer" : "Pas encore de CV pour cette offre"}</p>
            <h3 className="display mt-1.5 text-[1.7rem] md:text-[2rem]">{cap.title}</h3>
            <p className="mt-1.5 text-muted">{cap.company}</p>
          </Ticket>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {cap.hasCv ? (
              <>
                <Link href={cap.href} className="btn btn-xl">Ouvrir le CV</Link>
                <MarkSentButton id={cap.id} label="C'est envoyé" primary />
              </>
            ) : (
              <Link href={cap.href} className="btn btn-primary btn-xl">Faire le CV <ArrowRight size={18} aria-hidden /></Link>
            )}
            {cap.others > 0 && <span className="text-sm text-muted">+ {cap.others} autre{cap.others > 1 ? "s" : ""} à envoyer plus bas</span>}
          </div>
        </>
      )}

      {cap.kind === "empty" && (
        <div className="flex flex-wrap items-center gap-3">
          <Link href="/recherche" className="btn btn-primary btn-xl">Lancer une recherche <ArrowRight size={18} aria-hidden /></Link>
        </div>
      )}
    </section>
  );
}
