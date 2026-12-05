"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Loader2, Send } from "lucide-react";
import { useFeedback } from "@/components/ui/feedback";

export type SpontaneousInitial = { company: string; role: string; location: string; contract: string; contact: string; text: string; link: string };

const MIN_CONTEXT = 80;

/** Formulaire d'une candidature spontanée (lib/spontaneous.ts) : aucune IA à l'envoi, la fiche est écrite d'après ces champs. */
export function SpontaneousForm({ targets, initial, editing }: { targets: { id: string; title: string }[]; initial: SpontaneousInitial; editing: string | null }) {
  const router = useRouter();
  const { toast } = useFeedback();
  const [f, setF] = useState<SpontaneousInitial>(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof SpontaneousInitial) => (e: { target: { value: string } }) => setF((v) => ({ ...v, [k]: e.target.value }));

  const textShort = f.text.trim().length > 0 && f.text.trim().length < MIN_CONTEXT;
  const canSend = !busy && f.company.trim().length > 0 && f.role.trim().length > 0 && !textShort;

  async function send() {
    setBusy(true);
    setErr(null);
    const res = await fetch("/api/offers/spontaneous", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) }).catch(() => null);
    const j = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (!res?.ok || !j.id) return setErr(j.error ?? "Je n'ai pas pu enregistrer cette candidature, réessaie.");
    toast(j.existing ? "Candidature mise à jour." : "Candidature ajoutée à tes offres, dans « À postuler ».", { tone: "info" });
    router.push(`/offres/${j.id}`);
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); if (canSend) send(); }} className="max-w-2xl space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="label">Entreprise</span>
          <input className="field mt-1" value={f.company} onChange={set("company")} maxLength={120} autoComplete="off" required autoFocus={!f.company} readOnly={!!editing} />
        </label>
        <label className="block">
          <span className="label">Poste que tu vises</span>
          <input className="field mt-1" value={f.role} onChange={set("role")} maxLength={80} autoComplete="off" required list="spontanee-postes" placeholder="Data analyst" readOnly={!!editing} />
          <datalist id="spontanee-postes">{targets.map((t) => <option key={t.id} value={t.title} />)}</datalist>
          <span className="mt-1 block text-xs text-muted">{editing ? "Pour changer l'entreprise ou le poste, supprime cette candidature et crée-en une autre." : "Ce sera le titre de ton CV. Tes cibles de profil sont proposées."}</span>
        </label>
        <label className="block">
          <span className="label">Lieu <span className="font-normal text-muted">(facultatif)</span></span>
          <input className="field mt-1" value={f.location} onChange={set("location")} maxLength={80} autoComplete="off" />
        </label>
        <label className="block">
          <span className="label">Contrat visé <span className="font-normal text-muted">(facultatif)</span></span>
          <input className="field mt-1" value={f.contract} onChange={set("contract")} maxLength={40} autoComplete="off" list="spontanee-contrats" placeholder="CDI" />
          <datalist id="spontanee-contrats"><option value="CDI" /><option value="CDD" /><option value="Freelance" /><option value="Intérim" /></datalist>
        </label>
      </div>

      <label className="block">
        <span className="label">À l'attention de <span className="font-normal text-muted">(facultatif)</span></span>
        <input className="field mt-1" value={f.contact} onChange={set("contact")} maxLength={80} autoComplete="off" placeholder="Madame Dupont" />
        <span className="mt-1 block text-xs text-muted">Écris la civilité et le nom : « Madame Dupont », « Monsieur Martin ». Sans civilité, la lettre commence par « Madame, Monsieur, ».</span>
      </label>

      <label className="block">
        <span className="label">Ce que fait l'entreprise <span className="font-normal text-muted">(recommandé)</span></span>
        <textarea rows={7} className="field mt-1 text-sm" value={f.text} onChange={set("text")}
          placeholder="Colle un paragraphe de sa présentation : page « Qui sommes-nous », « Carrières », description sur LinkedIn…" />
        <span className={`mt-1 block text-xs ${textShort ? "text-bad" : "text-muted"}`}>
          {textShort
            ? `Encore ${MIN_CONTEXT - f.text.trim().length} signes, ou laisse la case vide.`
            : "La lettre n'écrit sur l'entreprise que ce qui est dans ce texte. Sans lui, elle n'aura pas de raison précise de lui écrire à elle."}
        </span>
      </label>

      <label className="block">
        <span className="label">Ou le lien de sa page de présentation <span className="font-normal text-muted">(facultatif)</span></span>
        <input className="field mt-1" type="url" inputMode="url" value={f.link} onChange={set("link")} placeholder="https://…" autoComplete="off" />
        <span className="mt-1 block text-xs text-muted">Je lis la page seulement si la case du dessus est vide. Certains sites la bloquent : colle alors son texte.</span>
      </label>

      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary btn-xl w-full sm:w-auto" disabled={!canSend}>
          {busy ? <><Loader2 size={18} className="animate-spin" /> Enregistrement…</> : <><Send size={18} /> {editing ? "Enregistrer" : "Préparer ma candidature"}</>}
        </button>
        <Link href={editing ? `/offres/${editing}` : "/offres"} className="btn btn-xl w-full sm:w-auto">Annuler</Link>
      </div>
      <p className="text-sm text-muted">Aucune action IA n'est utilisée ici. Tu génères ensuite le CV et la lettre depuis la page de la candidature, qui apparaît dans Offres & CV, « À postuler ».</p>
      {err && <p className="rounded-xl bg-bad/10 p-3 text-sm text-bad" role="alert">{err}</p>}
    </form>
  );
}
