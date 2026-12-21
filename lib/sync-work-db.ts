/** Lit, pour « Tout synchroniser » (mode Claude), ce qu'il y a à faire : stock, offres à trier, lignes « À postuler ». Lecture seule, aucune IA. */
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAll } from "./paged";
import { archiveOld } from "./reco-age-db";
import { HttpError } from "./supabase/server";
import { countStock, type SyncWork } from "./sync-work";

const unreadable = () => new HttpError(500, "Ton stock d'offres n'a pas pu être lu : réessaie dans un instant.");

/**
 * Les lignes « À analyser » : « À postuler » SANS offre analysée (celles que « Garder » range, avec leur lien ou leur texte). Sert à « Plusieurs liens d'un coup » : rien n'est lancé
 * quand il n'y en a aucune. Lecture seule, aucune IA.
 */
export async function countLooseLines(supabase: SupabaseClient, userId: string): Promise<number> {
  const r = await supabase.from("applications").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("status", "a_postuler").is("offer_id", null);
  if (r.error) throw new HttpError(500, "Tes lignes à analyser n'ont pas pu être lues : réessaie dans un instant.");
  return r.count ?? 0;
}

export async function loadSyncWork(supabase: SupabaseClient, userId: string): Promise<SyncWork> {
  // Les offres « À trier » de plus de 3 semaines sont rangées en Masquées partout où la liste se lit : elles ne comptent donc pas ici (jamais d'erreur, rien n'est supprimé)
  await archiveOld(supabase, userId);
  const [offers, linked, toSort, lines] = await Promise.all([
    fetchAll<{ id: string }>((from, to) => supabase.from("offers").select("id").eq("user_id", userId).is("decision", null).order("id").range(from, to)),
    fetchAll<{ offer_id: string | null }>((from, to) => supabase.from("applications").select("offer_id").eq("user_id", userId).not("offer_id", "is", null).order("id").range(from, to)),
    supabase.from("recommendations").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("status", "new"),
    supabase.from("applications").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("status", "a_postuler"),
  ]);
  if (offers.error || linked.error || toSort.error || lines.error) throw unreadable();
  return {
    stock: countStock(offers.data.map((o) => o.id), linked.data.map((l) => l.offer_id)),
    toSort: toSort.count ?? 0,
    lines: lines.count ?? 0,
  };
}
