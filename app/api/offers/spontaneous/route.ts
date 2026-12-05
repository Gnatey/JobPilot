import { requireUser, HttpError } from "@/lib/supabase/server";
import { handle } from "@/lib/http";
import { getProfile } from "@/lib/profile";
import { readOfferWithReader } from "@/lib/fetch-offer";
import { cleanExtractedText } from "@/lib/clean-text";
import { rateLimit } from "@/lib/rate-limit";
import { MAX_TEXT, MIN_CONTEXT, readSpontaneous } from "@/lib/spontaneous";
import { createSpontaneous } from "@/lib/spontaneous-db";

export const maxDuration = 60;

/**
 * Candidature spontanée : crée l'offre et sa ligne « À postuler » à partir de ce que la personne dit (entreprise, poste visé, ce que l'entreprise dit d'elle).
 * Aucune IA, donc rien de dépensé sur le compteur du jour. Une page à lire (lien) est la seule requête vers l'extérieur.
 */
export async function POST(req: Request) {
  return handle(52_000, async () => {
    const { supabase, user } = await requireUser();
    await rateLimit(supabase, "spontaneous");
    const read = readSpontaneous(await req.json().catch(() => ({})));
    if (!read.ok) throw new HttpError(400, read.error);
    let input = read.input;

    // Un lien sans texte : on lit la page de l'entreprise. Illisible = on le dit (la personne colle le texte ou enlève le lien), jamais une candidature à moitié vide
    if (input.link && !input.text) {
      const page = await readOfferWithReader(input.link);
      const text = page.gone ? "" : cleanExtractedText(page.text ?? "").trim().slice(0, MAX_TEXT);
      if (text.length < MIN_CONTEXT) {
        throw new HttpError(422, "Je n'ai pas pu lire cette page (certains sites bloquent les robots). Colle le texte de sa présentation dans la case du dessous, ou enlève le lien.");
      }
      input = { ...input, text };
    }

    const profile = await getProfile(supabase, user);
    return await createSpontaneous(supabase, user, input, profile);
  });
}
