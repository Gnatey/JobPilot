/**
 * Remplace le lien d'une offre, côté base (3 décembre 2026) : l'offre, ses lignes d'Offres & CV / Suivi et sa recommandation d'origine prennent la nouvelle
 * adresse ensemble (le bouton « Annonce », « Vérifier les annonces » et la relecture de l'annonce lisent tous le même lien). Aucun appel d'IA ni de lecture
 * du site. Rejouable : seules les lignes dont l'adresse diffère sont écrites, donc un échec en cours de route se rattrape en enregistrant de nouveau.
 * Séparé de la route pour être testé avec une fausse base (tests/offer-link.test.ts).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { HttpError } from "./supabase/server";
import { readOfferLink, sameLink } from "./offer-link";
import { must } from "./db-must";

export type SavedLink = { url: string; changed: boolean; lines: number };

export async function saveLink(supabase: SupabaseClient, offerId: string, raw: unknown): Promise<SavedLink> {
  const read = readOfferLink(raw);
  if (!read.ok) throw new HttpError(400, read.error);
  const { data: offer } = await supabase.from("offers").select("id, url").eq("id", offerId).maybeSingle();
  if (!offer) throw new HttpError(404, "Offre introuvable");
  const before = (offer as { url: string | null }).url;
  const changed = !sameLink(before, read.url);
  const url = changed ? read.url : (before as string);

  if (changed) must(await supabase.from("offers").update({ url }).eq("id", offerId), "Le lien de l'offre");

  // Les lignes de CETTE offre (une candidature par offre, parfois plus) et la recommandation d'où elle vient : même adresse que l'offre
  let lines = 0;
  for (const table of ["applications", "recommendations"] as const) {
    const { data, error } = await supabase.from(table).select("id, url").eq("offer_id", offerId);
    if (error) throw error;
    for (const row of (data ?? []) as { id: string; url: string | null }[]) {
      if (row.url === url) continue;
      must(await supabase.from(table).update({ url }).eq("id", row.id), "Le lien de l'offre");
      lines++;
    }
  }
  return { url, changed, lines };
}
