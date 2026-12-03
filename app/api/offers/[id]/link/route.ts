import { requireUser } from "@/lib/supabase/server";
import { handle } from "@/lib/http";
import { saveLink } from "@/lib/offer-link-db";

/**
 * Remplace le lien de l'offre (par exemple le lien d'un agrégateur par celui du site officiel de l'entreprise). Corps : `{ url }`.
 * L'offre, ses lignes d'Offres & CV et de Suivi et sa recommandation d'origine prennent la nouvelle adresse. Aucun appel d'IA, aucune lecture du site :
 * « Lire l'annonce à ce lien » (POST /reanalyze, `source: "link"`) est une demande à part. Voir lib/offer-link.ts.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params;
    const { supabase } = await requireUser();
    const body = (await req.json().catch(() => ({}))) as { url?: unknown };
    return saveLink(supabase, id, body.url);
  });
}
