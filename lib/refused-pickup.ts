/**
 * Les notes « Autre » rejoignent directement la liste des phrases refusées (11 décembre 2026, paquet 43 ; Juliana : « relis aussi "Autre" à cette partie-là, ça récupère directement »).
 * Appelé quand la liste du jour est préparée (`app/api/day`) et quand Réglages s'ouvre : lit les notes « autre: texte » écrites en écartant des offres (recommandations ET offres),
 * ajoute à la liste celles qui ont deux mots au moins (`directPhrases`) et que la personne n'a pas déjà retirées (`refused_dismissed`). Un mot seul (« école ») reste une proposition à cliquer.
 * Rien d'autre n'est touché ; une phrase retirée à la main ne revient jamais. Les offres déjà lues sont réévaluées toutes seules au changement de la liste (`fitSignature`).
 * Au mieux : une lecture ou une écriture qui échoue ne casse jamais ce qui l'appelle.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Profile } from "./types";
import { fetchAll } from "./paged";
import { patchPreferences } from "./profile";
import { cleanPhrases, directPhrases, noteSuggestions } from "./refused-phrases";

type Row = { reject_reason: string | null };

/** Les notes « Autre » de la personne (recommandations et offres), lues page après page. */
export async function loadNotes(supabase: SupabaseClient, userId: string): Promise<{ notes: (string | null)[]; ok: boolean }> {
  const [recos, offers] = await Promise.all([
    fetchAll<Row>((a, b) => supabase.from("recommendations").select("reject_reason").eq("user_id", userId).like("reject_reason", "autre:%").order("id").range(a, b)),
    fetchAll<Row>((a, b) => supabase.from("offers").select("reject_reason").eq("user_id", userId).like("reject_reason", "autre:%").order("id").range(a, b)),
  ]);
  return { notes: [...recos.data, ...offers.data].map((r) => r.reject_reason), ok: !recos.error && !offers.error };
}

/** Ajoute à la liste les phrases des notes « Autre » qui peuvent entrer seules. Met aussi `profile` à jour en mémoire. Rend les phrases ajoutées. */
export async function pickUpNotes(supabase: SupabaseClient, userId: string, profile: Profile, loaded?: { notes: (string | null)[]; ok: boolean }): Promise<string[]> {
  try {
    const { notes, ok } = loaded ?? (await loadNotes(supabase, userId));
    if (!ok || !notes.length) return [];
    const current = profile.preferences.refused_phrases ?? [];
    const add = directPhrases(noteSuggestions(notes, current, 40, profile.preferences.refused_dismissed), current);
    if (!add.length) return [];
    const next = cleanPhrases([...current, ...add]);
    await patchPreferences(supabase, userId, { refused_phrases: next });
    profile.preferences.refused_phrases = next;
    return add;
  } catch (e) {
    console.error("Notes « Autre » non reprises", e instanceof Error ? e.message : e);
    return [];
  }
}
