import { NextRequest } from "next/server";
import { requireAdminApi } from "@/lib/admin-guard";
import { handle } from "@/lib/http";
import { HttpError } from "@/lib/supabase/server";
import { analysisStamp, countDocs } from "@/lib/claude-wait";

export const maxDuration = 15;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Où en est une demande faite à Claude ? Lecture seule, réservée au propriétaire (404 pour tout autre), deux petites requêtes sur SES lignes.
 *  - `?offre=<uuid>` : combien de documents de chaque genre et l'empreinte de l'analyse (voir lib/claude-wait.ts) ;
 *  - `?ligne=<uuid>` : l'offre à laquelle la ligne « À analyser » est reliée une fois analysée (`offer_id`), sinon null.
 * Aucune écriture, aucune IA, rien d'autre que des comptes et des identifiants. Pas de seau de limite : l'écran regarde toutes les 4 secondes pendant 15 minutes au plus.
 */
export async function GET(request: NextRequest) {
  return handle(async () => {
    const { supabase, user } = await requireAdminApi();
    const q = request.nextUrl.searchParams;
    const offre = q.get("offre");
    const ligne = q.get("ligne");
    if ((offre === null) === (ligne === null)) throw new HttpError(400, "Demande inconnue.");

    if (ligne !== null) {
      if (!UUID.test(ligne)) throw new HttpError(400, "Demande inconnue.");
      const r = await supabase.from("applications").select("offer_id").eq("id", ligne).eq("user_id", user.id).maybeSingle();
      if (r.error) throw new HttpError(500, "La ligne n'a pas pu être lue : réessaie dans un instant.");
      if (!r.data) throw new HttpError(404, "Introuvable.");
      return { offer_id: (r.data as { offer_id: string | null }).offer_id ?? null };
    }

    if (!UUID.test(offre!)) throw new HttpError(400, "Demande inconnue.");
    const [o, d] = await Promise.all([
      supabase.from("offers").select("analysis, score").eq("id", offre!).eq("user_id", user.id).maybeSingle(),
      supabase.from("documents").select("kind").eq("offer_id", offre!).eq("user_id", user.id),
    ]);
    if (o.error || d.error) throw new HttpError(500, "L'offre n'a pas pu être lue : réessaie dans un instant.");
    if (!o.data) throw new HttpError(404, "Introuvable.");
    const row = o.data as { analysis: unknown; score: unknown };
    return { docs: countDocs((d.data ?? []) as { kind: string }[]), stamp: analysisStamp(row.analysis, row.score) };
  });
}
