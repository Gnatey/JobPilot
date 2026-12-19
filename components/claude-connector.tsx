"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Loader2, Plug, TriangleAlert } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { fmtDateTime } from "@/lib/format";

export type McpLogRow = { id: string; at: string; tool: string; ok: boolean; detail: string | null };
type Grant = { client: { id: string; name?: string | null }; scopes: string[]; granted_at: string };
type Props = { url: string; configured: boolean; guard: "ok" | "absent" | "inconnu"; work: "ok" | "absent" | "inconnu"; mail: "ok" | "absent" | "inconnu"; log: McpLogRow[] | null };

/**
 * Réglages › Connecteur Claude (propriétaire seulement) : l'adresse à donner à Claude, l'état des deux verrous (client déclaré dans Vercel, politiques de la base),
 * les accès accordés (retirables) et le journal des derniers appels. Texte en français seulement : cette section n'est jamais montrée aux autres comptes.
 */
export function ClaudeConnector({ url, configured, guard, work, mail, log }: Props) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const [grants, setGrants] = useState<Grant[] | null>(null);
  const [grantsErr, setGrantsErr] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const { data, error } = await supabaseBrowser().auth.oauth.listGrants();
      if (error) throw error;
      setGrants((data ?? []) as Grant[]);
      setGrantsErr(null);
    } catch {
      setGrants(null);
      setGrantsErr("Les accès accordés ne se lisent pas encore : le serveur OAuth de Supabase n'est probablement pas activé (Authentication › OAuth Server).");
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function copy() {
    try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setMsg("Copie impossible : sélectionne l'adresse à la main."); }
  }
  async function revoke(clientId: string) {
    setBusy(clientId);
    setMsg(null);
    try {
      const { error } = await supabaseBrowser().auth.oauth.revokeGrant({ clientId });
      if (error) throw error;
      setMsg("Accès retiré. Un jeton déjà donné à Claude peut rester valable jusqu'à une heure ; ensuite, il faudra repasser par la page d'autorisation.");
      setConfirm(null);
      await load();
      router.refresh();
    } catch {
      setMsg("Le retrait n'a pas pu être enregistré : réessaie dans un instant.");
    } finally {
      setBusy(null);
    }
  }

  const ready = configured && guard === "ok";
  return (
    <div className="max-w-[70ch]">
      <p className="text-muted">Claude peut lire ton Suivi, tes offres, tes documents et ton profil ; chercher des offres, les analyser (score et écarts), les ranger dans Offres & CV ou les écarter, et rédiger CV, lettres et messages ; ajouter une note au dossier, changer une étape, créer une candidature. Tout ce qu'il écrit se retrouve dans l'appli et se corrige à la main. Il peut aussi lire ta boîte Gmail, en lecture seule, pour traiter tes alertes emploi et les réponses de recruteurs (les e-mails qu'il lit passent par Claude). Il ne lit ni ta photo ni le lien de ton agenda, n'efface rien, ne modifie pas ton profil et n'envoie jamais rien à ta place. Réservé à ton compte : les autres comptes n'y ont pas accès.</p>

      <ul className="mt-4 space-y-1.5 text-sm" aria-label="État du connecteur">
        <Status ok={configured} yes="Client déclaré dans Vercel (MCP_CLIENT_IDS)." no="Client non déclaré : ajoute l'identifiant du client dans MCP_CLIENT_IDS (Vercel), puis redéploie. Le connecteur répond « non activé » d'ici là." />
        <Status ok={guard === "ok"} warn={guard === "inconnu"} yes="Verrou de la base actif : un jeton de Claude ne peut rien lire ni écrire en dehors de ce qui est listé ci-dessus." no="Verrou de la base absent : lance le script de mise à jour (Administration › Installation). Le connecteur refuse de répondre tant qu'il manque." unknown="État du verrou illisible : réessaie dans un instant." state={guard} />
        <Status ok={work === "ok"} warn={work === "inconnu"} yes="Droits de travail actifs (mise à jour 11) : Claude peut ranger ses analyses, ses décisions et ses documents." no="Droits de travail absents : lance le script de mise à jour 11 (Administration › Installation › « Copier le script »). Sans lui, Claude ne peut ni analyser, ni classer, ni rédiger pour toi (il te le dit)." unknown="État illisible : réessaie dans un instant." state={work} />
        <Status ok={mail === "ok"} warn={mail === "inconnu"} yes="Lecture de Gmail active (mise à jour 12) : Claude peut lister et lire tes e-mails d'alerte et de recruteurs, sans rien modifier dans ta boîte." no="Lecture de Gmail absente : lance le script de mise à jour 12 (Administration › Installation › « Copier le script »). Sans lui, Claude ne voit pas tes e-mails (il te le dit)." unknown="État illisible : réessaie dans un instant." state={mail} />
      </ul>

      <div className="mt-4">
        <label className="text-sm font-medium" htmlFor="mcp-url">Adresse à ajouter dans Claude</label>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <input id="mcp-url" readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="field min-w-0 flex-1 font-mono text-sm" />
          <button type="button" className="btn btn-sm" onClick={copy}>{copied ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />} {copied ? "Copiée" : "Copier"}</button>
        </div>
        <p className="mt-2 text-sm text-muted">Dans Claude : Paramètres › Connecteurs › Ajouter un connecteur personnalisé, puis colle cette adresse et, dans les options avancées, l'identifiant et le secret du client enregistré dans Supabase (jamais dans le chat).{!ready && " Le connecteur n'est pas prêt : voir les deux points ci-dessus."}</p>
      </div>

      <h3 className="heading mt-6">Accès accordés</h3>
      {grants === null && !grantsErr && <p className="mt-2 flex items-center gap-2 text-sm text-muted" role="status"><Loader2 size={14} className="animate-spin" aria-hidden /> Lecture…</p>}
      {grantsErr && <p className="mt-2 text-sm text-muted">{grantsErr}</p>}
      {grants && grants.length === 0 && <p className="mt-2 text-sm text-muted">Aucun accès accordé pour l'instant.</p>}
      {grants && grants.length > 0 && (
        <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
          {grants.map((g) => (
            <li key={g.client.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <span><Plug size={14} className="mr-1.5 inline" aria-hidden /><strong>{g.client.name || "Claude"}</strong> <span className="text-muted">· depuis le {fmtDateTime(g.granted_at)}</span></span>
              {confirm === g.client.id ? (
                <span className="flex gap-2">
                  <button type="button" className="btn btn-sm" onClick={() => setConfirm(null)} disabled={busy !== null}>Annuler</button>
                  <button type="button" className="btn btn-sm btn-danger" onClick={() => revoke(g.client.id)} disabled={busy !== null}>{busy === g.client.id ? <Loader2 size={14} className="animate-spin" aria-hidden /> : null} Retirer l'accès</button>
                </span>
              ) : (
                <button type="button" className="btn btn-sm hit" onClick={() => setConfirm(g.client.id)}>Retirer…</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {msg && <p className="mt-2 text-sm" role="status">{msg}</p>}

      <details className="mt-6">
        <summary className="cursor-pointer text-sm font-medium">Derniers appels de Claude ({log ? log.length : "journal indisponible"})</summary>
        {log === null ? (
          <p className="mt-2 text-sm text-muted">Le journal n'existe pas encore : il arrive avec la mise à jour 10 de la base.</p>
        ) : log.length === 0 ? (
          <p className="mt-2 text-sm text-muted">Aucun appel enregistré pour l'instant.</p>
        ) : (
          <>
            <ul className="mt-2 divide-y divide-line rounded-xl border border-line text-sm">
              {log.map((r) => (
                <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 p-2.5">
                  <span className="text-muted tabular-nums">{fmtDateTime(r.at)}</span>
                  <code className="text-xs">{r.tool}</code>
                  {!r.ok && <span className="inline-flex items-center gap-1 text-bad"><TriangleAlert size={13} aria-hidden /> échec</span>}
                  {r.detail && <span className="min-w-0 break-words">{r.detail}</span>}
                </li>
              ))}
            </ul>
            <p className="mt-2 text-sm text-muted">Chaque appel est noté sans le contenu de tes textes. Les lignes de plus de 60 jours sont supprimées à l'ouverture de cette page.</p>
          </>
        )}
      </details>
    </div>
  );
}

function Status({ ok, warn, yes, no, unknown, state }: { ok: boolean; warn?: boolean; yes: string; no: string; unknown?: string; state?: string }) {
  if (ok) return <li className="flex gap-2"><Check size={16} className="mt-0.5 shrink-0 text-good" aria-hidden /> <span>{yes}</span></li>;
  return <li className="flex gap-2"><TriangleAlert size={16} className={`mt-0.5 shrink-0 ${warn ? "text-muted" : "text-bad"}`} aria-hidden /> <span>{state === "inconnu" ? unknown : no}</span></li>;
}
