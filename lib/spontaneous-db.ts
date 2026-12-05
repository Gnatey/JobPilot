/**
 * Candidature spontanée, côté base : crée l'offre (source « Candidature spontanée », sans lien, sans analyse, sans score) et sa ligne « À postuler » dans Suivi.
 * Séparé de la route pour être testé avec une fausse base (tests/spontaneous-db.test.ts). AUCUN appel d'IA : la fiche est écrite par le code (lib/spontaneous.ts).
 *
 * Le lien de la page de l'entreprise n'est PAS rangé dans `offers.url` : « Vérifier les annonces » lit ce champ et déclarerait « disparue » une page d'entreprise
 * qui change, puis proposerait de supprimer la candidature. Il vit dans la fiche (`extracted.spontaneous.page`).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { ensureApplication } from "./offer-ops";
import { fetchAll } from "./paged";
import { must } from "./db-must";
import { SPONTANEOUS_SOURCE, buildSpontaneousExtract, findSpontaneous, refillExtract, type SpontaneousInput } from "./spontaneous";
import type { Profile } from "./types";

type User = { id: string; email?: string | null };
export type SpontaneousResult = { id: string; appId: string; existing: boolean };

export async function createSpontaneous(
  supabase: SupabaseClient,
  user: User,
  input: SpontaneousInput,
  profile: Pick<Profile, "targets" | "skills">,
): Promise<SpontaneousResult> {
  // Une candidature spontanée par poste et par entreprise : on rouvre celle qui existe (jamais de doublon)
  const listed = await fetchAll<{ id: string; company: string | null; title: string | null }>((a, b) =>
    supabase.from("offers").select("id, company, title").eq("source", SPONTANEOUS_SOURCE).order("id").range(a, b),
  );
  must(listed); // une lecture ratée ne doit pas créer un doublon
  const found = findSpontaneous(listed.data, input.company, input.role);

  const fresh = buildSpontaneousExtract(input, profile);
  let extracted = fresh;
  let id = found;
  if (id) {
    // Déjà là : ce que la personne vient de dire complète la fiche (le texte laissé vide garde l'ancien) ; le poste et l'entreprise restent ceux de la ligne
    const { data: prev } = await supabase.from("offers").select("title, company, extracted, raw_text").eq("id", id).maybeSingle();
    const old = prev as { title?: string | null; company?: string | null; extracted?: unknown; raw_text?: string | null } | null;
    extracted = { ...refillExtract(old?.extracted, fresh), title: old?.title || fresh.title, company: old?.company || fresh.company };
    const fields = { location: extracted.location, contract: extracted.contract, raw_text: input.text || old?.raw_text || null, extracted };
    must(await supabase.from("offers").update(fields).eq("id", id), "Cette candidature spontanée");
  } else {
    const { data, error } = await supabase
      .from("offers")
      .insert({
        user_id: user.id, url: null, source: SPONTANEOUS_SOURCE, external_id: null,
        title: extracted.title, company: extracted.company, location: extracted.location, contract: extracted.contract,
        raw_text: input.text || null, extracted, analysis: null, score: null, decision: "accepted",
      })
      .select("id")
      .single();
    if (error) throw error;
    id = data.id as string;
  }

  const appId = await ensureApplication(supabase, user, {
    offer_id: id, company: extracted.company, title: extracted.title, url: null, location: extracted.location || null, contract: extracted.contract || null,
    channel: SPONTANEOUS_SOURCE, score: null, cv_variant: extracted.spontaneous?.variant ?? null,
  }, "a_postuler");
  return { id, appId, existing: !!found };
}
