import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAll } from "./paged";
import { appliedRoles } from "./applied-roles";

/**
 * Les postes auxquels la personne a postulé, lus dans ses candidatures (colonnes utiles seulement, page après page : jamais de `limit` qui cacherait les plus anciennes).
 * Sert à orienter une recherche SANS poste saisi (`profileRoles`) ; une lecture ratée ne bloque rien : liste vide, la recherche suit alors le profil seul.
 * `userId` : à donner côté serveur quand le client de base n'est pas celui de la personne (tâche du matin) ; dans le navigateur la sécurité par ligne suffit.
 */
export async function loadAppliedRoles(supabase: SupabaseClient, userId?: string): Promise<string[]> {
  try {
    const res = await fetchAll<{ title: string; status: string; applied_at: string | null; updated_at: string | null }>((a, b) => {
      const q = supabase.from("applications").select("title, status, applied_at, updated_at");
      return (userId ? q.eq("user_id", userId) : q).order("updated_at", { ascending: false }).order("id").range(a, b);
    });
    if (res.error) return [];
    return appliedRoles(res.data);
  } catch {
    return [];
  }
}
