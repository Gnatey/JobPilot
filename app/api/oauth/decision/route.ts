import { HttpError, requireUser } from "@/lib/supabase/server";
import { handle } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { decisionTarget, judgeConsent, validAuthorizationId, type ConsentDetails } from "@/lib/oauth-consent";

/**
 * Connecteur Claude : décision prise sur la page de consentement. POST `{ authorization_id, decision: "approve" | "deny" }` → `{ redirect_url }`.
 * Rien n'est cru de ce que le navigateur envoie : la demande est relue chez Supabase, les gardes de la page (client enregistré, retour chez Claude, propriétaire)
 * sont refaites ici, et l'adresse de retour que Supabase rend n'est suivie que si elle revient chez Claude. Un refus (« deny ») passe toujours.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const { supabase } = await requireUser();
    await rateLimit(supabase, "oauthDecision");
    const body = (await req.json().catch(() => ({}))) as { authorization_id?: unknown; decision?: unknown };
    if (!validAuthorizationId(body.authorization_id)) throw new HttpError(400, "Demande d'autorisation illisible.");
    if (body.decision !== "approve" && body.decision !== "deny") throw new HttpError(400, "Décision inconnue.");
    const id = body.authorization_id;

    const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(id);
    if (error || !data) throw new HttpError(404, "Cette demande n'existe plus ou a expiré : relance la connexion depuis Claude.");
    if (body.decision === "approve") {
      // Déjà autorisé avant : Supabase rend directement l'adresse de retour
      if (!("authorization_id" in data)) {
        const again = decisionTarget(data.redirect_url);
        if (!again) throw new HttpError(502, "Adresse de retour inattendue : refusée.");
        return { redirect_url: again };
      }
      const view = judgeConsent(data as unknown as ConsentDetails);
      if (view.kind !== "ask") throw new HttpError(403, view.message);
    } else if (!("authorization_id" in data)) {
      // Rien à refuser : la personne avait déjà autorisé ce client (elle peut retirer l'accès dans Réglages)
      throw new HttpError(409, "Ce client est déjà autorisé : retire son accès dans Réglages.");
    }

    const res = body.decision === "approve" ? await supabase.auth.oauth.approveAuthorization(id) : await supabase.auth.oauth.denyAuthorization(id);
    if (res.error || !res.data) throw new HttpError(502, "Supabase n'a pas pu enregistrer la décision : réessaie dans un instant.");
    const target = decisionTarget(res.data.redirect_url);
    // Un refus renvoie vers le client avec `error=access_denied` : seul le même retour chez Claude est suivi
    if (!target) throw new HttpError(502, "Adresse de retour inattendue : la décision est enregistrée, mais je ne te renvoie pas ailleurs que chez Claude.");
    return { redirect_url: target };
  });
}
