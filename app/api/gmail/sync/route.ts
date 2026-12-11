import { requireUser } from "@/lib/supabase/server";
import { handle } from "@/lib/http";
import { syncGmail, refitStock } from "@/lib/sync";
import { spendAi, AI_COST } from "@/lib/quota";
import { mergeDuplicateApplications } from "@/lib/offer-ops";
import { healLines } from "@/lib/line-fill-db";

export const maxDuration = 300;

/**
 * Mise à jour du SUIVI : lit les réponses de recruteurs dans Gmail et fait avancer les candidatures (aucune offre n'est tirée des e-mails ici).
 * Depuis le 11 décembre 2026 (décision de Juliana), les recherches d'offres et l'analyse des meilleures offres ne sont plus lancées par ce bouton : elles se font
 * depuis l'onglet Recherche. Si le temps ou l'IA manque, la route s'arrête proprement, renvoie ce qui est fait avec `partial: true`,
 * et un nouveau clic reprend là où elle s'était arrêtée (temps maximal : 270 s, sous la limite de 300 s).
 */
export async function POST() {
  return handle(270_000, async () => {
    const { supabase, user } = await requireUser();
    await spendAi(supabase, user, AI_COST.mailSync);
    await mergeDuplicateApplications(supabase, user.id).catch(() => null);
    await healLines(supabase, user.id).catch(() => null);
    await refitStock(supabase, user.id).catch(() => null);
    const gmail = await syncGmail(supabase, user.id);
    const partial = Boolean("partial" in gmail && gmail.partial);
    return { gmail, partial };
  });
}
