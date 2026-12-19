"use client";
import { useState } from "react";
import { Loader2, ShieldCheck } from "lucide-react";

type Props = { authorizationId: string; clientName: string; callbackHost: string; scopes: string[] };

/** Ce que Claude pourra faire et ne pourra pas faire : écrit en dur, d'après lib/mcp/access.ts (une table de la base ne figure ici que si le verrou la laisse passer). */
const CAN = [
  "Lire tes candidatures, tes offres, tes documents (CV, lettres, messages), ton profil et tes statistiques.",
  "Chercher des offres pour toi, les analyser (score et écarts), les ranger dans Offres & CV ou les écarter.",
  "Rédiger un CV, une lettre ou un message pour une offre : ils sont rangés dans JobPilot, à relire avant d'envoyer.",
  "Ajouter une note ou un message au dossier d'une candidature, changer son étape, créer une candidature.",
];
const CANNOT = [
  "Lire tes e-mails de recruteurs ni ton accès Gmail, ni ta photo, ni le lien secret de ton agenda.",
  "Supprimer quoi que ce soit, ni modifier ton profil ou un document déjà rangé.",
  "Envoyer un e-mail, un message ou une candidature à ta place : ce qu'il prépare, c'est toi qui l'envoies.",
];

export function OauthConsent({ authorizationId, clientName, callbackHost, scopes }: Props) {
  const [busy, setBusy] = useState<"approve" | "deny" | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function decide(decision: "approve" | "deny") {
    setBusy(decision);
    setErr(null);
    try {
      const r = await fetch("/api/oauth/decision", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ authorization_id: authorizationId, decision }) });
      const j = (await r.json().catch(() => ({}))) as { redirect_url?: string; error?: string };
      if (!r.ok || !j.redirect_url) { setBusy(null); return setErr(j.error ?? "La décision n'a pas pu être enregistrée : réessaie dans un instant."); }
      window.location.assign(j.redirect_url);
    } catch {
      setBusy(null);
      setErr("Connexion impossible : vérifie ta connexion internet et réessaie.");
    }
  }

  return (
    <div className="w-full max-w-md">
      <h1 className="display text-[2rem]">Autoriser {clientName} à travailler dans JobPilot ?</h1>
      <p className="mt-2 text-muted">Tu es le seul à pouvoir donner cet accès : il ne vaut que pour tes données, jamais pour celles d'un autre compte.</p>
      <div className="mt-5 space-y-4 rounded-2xl border border-line p-4 text-sm">
        <div>
          <p className="font-semibold">{clientName} pourra</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">{CAN.map((c) => <li key={c}>{c}</li>)}</ul>
        </div>
        <div>
          <p className="font-semibold">{clientName} ne pourra pas</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">{CANNOT.map((c) => <li key={c}>{c}</li>)}</ul>
        </div>
        <p className="text-muted">Retour vers {callbackHost}{scopes.length ? ` · accès demandé : ${scopes.join(", ")}` : ""}. Tu peux retirer l'accès à tout moment dans Réglages.</p>
      </div>
      {err && <p className="mt-4 rounded-xl bg-bad/10 p-3 text-sm text-bad" role="alert">{err}</p>}
      <div className="mt-5 flex gap-3">
        <button className="btn btn-primary btn-xl flex-1" onClick={() => decide("approve")} disabled={busy !== null}>
          {busy === "approve" ? <Loader2 size={18} className="animate-spin" /> : <ShieldCheck size={18} />} Autoriser
        </button>
        <button className="btn btn-xl" onClick={() => decide("deny")} disabled={busy !== null}>
          {busy === "deny" ? <Loader2 size={18} className="animate-spin" /> : null} Refuser
        </button>
      </div>
    </div>
  );
}

/** Quand rien n'est à autoriser : message, et un bouton « Refuser » si une demande est encore ouverte (elle expire seule sinon). */
export function OauthRefused({ message, authorizationId }: { message: string; authorizationId?: string }) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  async function deny() {
    if (!authorizationId) return;
    setBusy(true);
    try {
      const r = await fetch("/api/oauth/decision", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ authorization_id: authorizationId, decision: "deny" }) });
      const j = (await r.json().catch(() => ({}))) as { redirect_url?: string };
      if (r.ok && j.redirect_url) return window.location.assign(j.redirect_url);
    } catch { /* la demande expire seule */ }
    setBusy(false);
    setDone(true);
  }
  return (
    <div className="w-full max-w-md">
      <h1 className="display text-[2rem]">Accès non accordé</h1>
      <p className="mt-3 rounded-xl bg-bad/10 p-3 text-sm text-bad" role="alert">{message}</p>
      {authorizationId && !done && <button className="btn mt-4" onClick={deny} disabled={busy}>{busy ? <Loader2 size={16} className="animate-spin" /> : null} Refuser la demande</button>}
      {done && <p className="mt-4 text-sm text-muted">La demande expirera toute seule dans quelques minutes.</p>}
    </div>
  );
}
