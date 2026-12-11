"use client";
/**
 * Réglages › « Phrases refusées » (11 décembre 2026, paquet 42 ; logique : lib/refused-phrases.ts). La liste est CELLE DE LA PERSONNE : rien n'y entre sans un clic sur « Ajouter » ou sur une proposition.
 * Les propositions viennent des notes « Autre » qu'elle a déjà écrites en écartant des offres (lues côté serveur par app/parametres/page.tsx).
 * Enregistrement comme `Prefs` (profil dans la base de la personne, sécurité par ligne) ; la liste agit seulement sur les annonces que l'app peut lire en entier.
 */
import { useMemo, useState } from "react";
import { Plus, X } from "lucide-react";
import { supabaseBrowser, myId } from "@/lib/supabase/client";
import { useFeedback } from "@/components/ui/feedback";
import { useT } from "@/components/i18n";
import { cleanPhrases, fold, MAX_DISMISSED, MAX_PHRASES, MAX_PHRASE_LENGTH } from "@/lib/refused-phrases";
import type { Profile } from "@/lib/types";

export function RefusedPhrases({ phrases, dismissed, pickedUp, suggestions }: { phrases: string[]; dismissed: string[]; pickedUp: string[]; suggestions: { phrase: string; count: number }[] }) {
  const t = useT();
  const sb = useMemo(() => supabaseBrowser(), []);
  const { toast } = useFeedback();
  const [list, setList] = useState<string[]>(cleanPhrases(phrases));
  const [gone, setGone] = useState<string[]>(cleanPhrases(dismissed, MAX_DISMISSED)); // phrases retirées à la main : jamais reprises toutes seules depuis les notes « Autre »
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const proposed = suggestions.filter((s) => !list.some((p) => fold(p) === fold(s.phrase)));

  async function save(next: string[], nextGone: string[]): Promise<boolean> {
    setBusy(true);
    const id = await myId(sb);
    const { data } = await sb.from("profiles").select("data").maybeSingle();
    const p = (data?.data ?? {}) as Partial<Profile>;
    const { error } = await sb.from("profiles").upsert({ user_id: id, data: { ...p, preferences: { ...p.preferences, refused_phrases: next, refused_dismissed: nextGone } }, updated_at: new Date().toISOString() });
    setBusy(false);
    toast(error ? t("Réglage non enregistré.") : t("Enregistré."), { tone: error ? "err" : "ok", ms: 1800 });
    return !error;
  }
  async function add(raw: string) {
    const next = cleanPhrases([...list, raw]);
    if (next.length === list.length) return toast(next.length >= MAX_PHRASES ? t("La liste est pleine : retire une phrase d'abord.") : t("Cette phrase est déjà dans la liste, ou trop courte."), { tone: "err", ms: 2500 });
    const nextGone = gone.filter((g) => fold(g) !== fold(raw)); // une phrase remise à la main n'est plus « retirée »
    if (await save(next, nextGone)) { setList(next); setGone(nextGone); setText(""); }
  }
  async function remove(phrase: string) {
    const next = list.filter((p) => p !== phrase);
    const nextGone = cleanPhrases([...gone, phrase], MAX_DISMISSED);
    if (await save(next, nextGone)) { setList(next); setGone(nextGone); }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-soft">{t("Une offre dont l'annonce contient une de ces phrases est masquée, avec la phrase affichée comme raison. Cela ne marche que sur les annonces que l'app peut lire en entier.")}</p>
      <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void add(text); }}>
        <input className="field min-w-0 flex-1" aria-label={t("Ajouter une phrase refusée")} placeholder={t("Par exemple : anglais courant")} maxLength={MAX_PHRASE_LENGTH} value={text} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className="btn btn-sm" disabled={busy || !text.trim()}><Plus size={14} aria-hidden /> {t("Ajouter")}</button>
      </form>
      {pickedUp.length > 0 && <p className="text-sm" role="status">{t("Reprises directement de tes notes « Autre » : {1}.", [pickedUp.join(", ")])}</p>}
      {list.length === 0 ? (
        <p className="text-sm text-ink-soft">{t("Aucune phrase pour l'instant : aucune offre n'est masquée pour ça.")}</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {list.map((p) => (
            <li key={p} className="inline-flex items-center gap-1 rounded-full bg-surface px-3 py-1 text-sm">
              <span>{p}</span>
              <button type="button" className="hit rounded-full p-0.5 hover:bg-line" aria-label={t("Retirer « {1} »", [p])} disabled={busy} onClick={() => void remove(p)}><X size={14} aria-hidden /></button>
            </li>
          ))}
        </ul>
      )}
      {proposed.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm text-ink-soft">{t("Mots seuls tirés de tes notes « Autre » (trop courants pour être repris tout seuls : clique pour ajouter) :")}</p>
          <ul className="flex flex-wrap gap-2">
            {proposed.map((s) => (
              <li key={s.phrase}>
                <button type="button" className="btn btn-sm" disabled={busy} onClick={() => void add(s.phrase)}><Plus size={12} aria-hidden /> {s.phrase}{s.count > 1 ? ` (${s.count}×)` : ""}</button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
