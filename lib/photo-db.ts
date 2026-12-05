import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingTable } from "./db-missing";
import { HttpError } from "./supabase/server";
import { readPhotoData } from "./photo";

/** `missing` : la mise à jour 9 de la base (table `profile_photos`) n'est pas encore lancée. */
export type PhotoState = { photo: string | null; missing: boolean };

/** La photo de la personne connectée (la sécurité par ligne ne montre que la sienne). Jamais d'erreur : sans table ou en cas de panne, pas de photo. */
export async function loadPhoto(supabase: SupabaseClient): Promise<PhotoState> {
  const { data, error } = await supabase.from("profile_photos").select("data").maybeSingle();
  if (error) return { photo: null, missing: isMissingTable(error) };
  return { photo: readPhotoData((data as { data?: unknown } | null)?.data), missing: false };
}

/**
 * La personne a-t-elle une photo ? EXISTENCE seulement (un booléen) : l'image n'est pas lue. Sert au budget de page d'un CV généré
 * (`lib/cv-budget.ts` : la photo prend ~11 mm de plus en tête). Jamais d'erreur : sans table ou en cas de panne, « non ».
 */
export async function hasPhoto(supabase: SupabaseClient): Promise<boolean> {
  const { data, error } = await supabase.from("profile_photos").select("user_id").maybeSingle();
  return !error && !!data;
}

/** Range (ou remplace) la photo. Table ajoutée par une mise à jour : on lit l'erreur au lieu d'utiliser `must` (voir CLAUDE.md, « Écritures en base »). */
export async function savePhoto(supabase: SupabaseClient, userId: string, value: unknown): Promise<{ ok: true }> {
  const data = readPhotoData(value);
  if (!data) throw new HttpError(400, "Cette photo n'a pas pu être lue : choisis une image (JPEG, PNG ou WebP).");
  const { error } = await supabase.from("profile_photos").upsert({ user_id: userId, data, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) {
    if (isMissingTable(error)) throw new HttpError(409, "Il faut d'abord mettre la base à jour : Administration › Installation.");
    throw new HttpError(500, "Ta photo n'a pas pu être enregistrée : réessaie dans un instant.");
  }
  return { ok: true };
}

/** Retire la photo. Sans table, il n'y a rien à retirer. */
export async function removePhoto(supabase: SupabaseClient, userId: string): Promise<{ ok: true }> {
  const { error } = await supabase.from("profile_photos").delete().eq("user_id", userId);
  if (error && !isMissingTable(error)) throw new HttpError(500, "Ta photo n'a pas pu être retirée : réessaie dans un instant.");
  return { ok: true };
}
