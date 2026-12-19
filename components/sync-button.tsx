"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { useFeedback } from "@/components/ui/feedback";
import { refreshBadges } from "@/components/nav";
import { isExpiredMessage } from "@/lib/gmail-errors";
import { launchSync, useClaudeLaunch } from "@/components/ask-claude";
import { EMPTY_STOCK_HINT, launchedMessage } from "@/lib/sync-work";

type Result = {
  gmail?: { scanned?: number; updated?: number; left?: number; skipped?: string; partial?: boolean; stopped?: string };
  prep?: { prepared: number; stopped?: string };
  partial?: boolean;
  error?: string;
};

const MAX_PASSES = 3;

/**
 * Lit les réponses de recruteurs dans Gmail (suivi), analyse les meilleures offres. Les recherches d'offres se lancent depuis l'onglet Recherche. Si le temps manque, reprend tout seul là où ça s'est arrêté.
 * Pour le propriétaire dont la routine de Claude est branchée (`useClaudeLaunch`), le clic lance d'abord Claude sur le STOCK seulement (jamais de recherche sur internet) : il trie, rédige les pièces
 * et met le Suivi à jour, le bilan arrive par e-mail. Rien à faire (stock vide, rien à trier, aucune ligne « À postuler ») ou lancement raté : la synchro habituelle ci-dessous prend le relais, et le message le dit.
 */
export function SyncButton({ label = "Tout synchroniser", primary = false }: { label?: string; primary?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [pass, setPass] = useState(1);
  const router = useRouter();
  const { toast } = useFeedback();
  const withClaude = useClaudeLaunch();
  async function run() {
    setBusy(true);
    let lead = "";
    if (withClaude) {
      const l = await launchSync();
      if (l.kind === "launched") {
        setBusy(false);
        toast(launchedMessage(l.counts), { tone: "ok", ms: 14000, ...(l.url ? { action: { label: "Voir la session", run: () => { window.open(l.url!, "_blank", "noopener,noreferrer"); } } } : {}) });
        return;
      }
      lead = l.kind === "nothing" ? `${EMPTY_STOCK_HINT} ` : `Claude n'a pas pu être lancé (${l.error.replace(/\.$/, "")}) : je lis tes e-mails comme d'habitude. `;
    }
    let scanned = 0, updated = 0, prepared = 0, skipped = false, last: Result = {};
    for (let i = 1; i <= MAX_PASSES; i++) {
      setPass(i);
      const r = (await fetch("/api/gmail/sync", { method: "POST" }).then((r) => r.json()).catch(() => ({ error: "Connexion interrompue, réessaie." }))) as Result;
      last = r;
      if (r.error) {
        if (i === 1) {
          setBusy(false);
          // Accès Gmail perdu : le message seul ne mène nulle part, on propose d'aller le reconnecter
          return toast(r.error, { tone: "err", ...(isExpiredMessage(r.error) ? { ms: 12000, action: { label: "Reconnecter", run: () => router.push("/parametres#gmail") } } : {}) });
        }
        break; // un passage précédent a déjà avancé : on garde le bilan
      }
      skipped = skipped || Boolean(r.gmail?.skipped);
      scanned += r.gmail?.scanned ?? 0; updated += r.gmail?.updated ?? 0;
      prepared += r.prep?.prepared ?? 0;
      const ia = r.gmail?.stopped === "ia" || r.prep?.stopped === "ia" || r.prep?.stopped === "quota"; // inutile de reprendre si l'IA ne répond plus
      if (!r.partial || ia) break;
    }
    setBusy(false);
    const parts = [];
    if (skipped) parts.push("Gmail n'est pas connecté");
    else parts.push(`${scanned} emails lus, ${updated} statuts mis à jour`);
    if (prepared) parts.push(`${prepared} analysée${prepared > 1 ? "s" : ""}`);
    let msg = lead + parts.join(", ") + ".";
    // Combien d'e-mails restent à lire, et dans quel ordre : sans cela « 36 lus, 0 mis à jour » ne dit pas si la réponse attendue a été vue
    const left = last.gmail?.left ?? 0;
    const more = !skipped && !last.error && left > 0 ? ` ${left} e-mail${left > 1 ? "s" : ""} restent à lire (ceux qui citent une entreprise de ton Suivi passent en premier).` : "";
    const iaStopped = last.gmail?.stopped === "ia" || last.prep?.stopped === "ia";
    if (last.error) msg += ` ${last.error}`;
    else if (last.partial) msg += iaStopped ? `${more} Les IA gratuites sont à leur limite : relance dans quelques minutes, ça reprendra là où c'est resté.` : more ? `${more} Relance pour continuer.` : " Il en reste : relance pour continuer.";
    else msg += more;
    toast(msg, { tone: skipped ? "info" : last.error || last.partial ? "info" : "ok", ms: 10000 });
    refreshBadges();
    router.refresh();
  }
  return (
    <button className={`btn ${primary ? "btn-primary" : ""}`} onClick={run} disabled={busy}>
      <RefreshCw size={16} className={busy ? "animate-spin" : ""} /> {busy ? (pass > 1 ? `Synchronisation… (suite ${pass}/${MAX_PASSES})` : "Synchronisation…") : label}
    </button>
  );
}
