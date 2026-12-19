"use client";
import { createContext, useContext, useState } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { useFeedback } from "@/components/ui/feedback";
import { DEFAULT_MORE, MAX_MORE, MIN_MORE } from "@/lib/claude-run";

const Ctx = createContext(false);

/** Posé par le gabarit serveur de Recherche : vrai seulement pour le propriétaire ET quand le lancement est branché (deux variables dans Vercel). */
export function AskClaudeProvider({ available, children }: { available: boolean; children: React.ReactNode }) {
  return <Ctx.Provider value={available}>{children}</Ctx.Provider>;
}

const CHOICES = [5, 10, 15, 20, 30].filter((n) => n >= MIN_MORE && n <= MAX_MORE);

/** « Demander à Claude » : lance la routine de Claude pour N candidatures de plus (stock d'abord, puis recherche). Invisible pour tout autre compte. */
export function AskClaude() {
  const available = useContext(Ctx);
  const [n, setN] = useState(DEFAULT_MORE);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ n: number; url: string | null } | null>(null);
  const { toast } = useFeedback();
  if (!available) return null;

  async function launch() {
    setBusy(true);
    setSent(null);
    const r = (await fetch("/api/claude/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ n }),
    })
      .then((x) => x.json())
      .catch(() => ({ error: "Connexion interrompue, réessaie." }))) as { ok?: boolean; n?: number; session_url?: string | null; error?: string };
    setBusy(false);
    if (r.error || !r.ok) return toast(r.error ?? "Le lancement n'a pas abouti.", { tone: "err", ms: 9000 });
    setSent({ n: r.n ?? n, url: r.session_url ?? null });
  }

  return (
    <section className="mb-6 rounded-2xl border border-line bg-surface p-4 md:p-5" aria-label="Demander à Claude">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <div className="min-w-0">
          <p className="heading flex items-center gap-2"><Sparkles size={18} className="text-marigold-deep" /> Demander à Claude</p>
          <p className="mt-0.5 max-w-[60ch] text-sm text-muted">Prépare des candidatures de plus : il pioche d'abord dans le stock d'Offres &amp; CV, puis cherche si le stock est vide.</p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="ask-claude-n">Nombre de candidatures de plus</label>
          <select id="ask-claude-n" className="input w-auto" value={n} onChange={(e) => setN(Number(e.target.value))} disabled={busy}>
            {CHOICES.map((x) => <option key={x} value={x}>{x} de plus</option>)}
          </select>
          <button type="button" className="btn btn-primary btn-sm" onClick={launch} disabled={busy}>
            {busy ? <><Loader2 size={15} className="animate-spin" /> Lancement…</> : <>Lancer</>}
          </button>
        </div>
      </div>
      {sent && (
        <p className="mt-3 text-sm" role="status">
          C'est lancé : {sent.n} de plus. Le résultat arrive par e-mail et les offres apparaissent dans Offres &amp; CV.{" "}
          {sent.url && <a className="link" href={sent.url} target="_blank" rel="noopener noreferrer">Suivre la session (s'ouvre dans un nouvel onglet)</a>}
        </p>
      )}
    </section>
  );
}
