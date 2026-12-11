import { requireUser } from "@/lib/supabase/server";
import { handle } from "@/lib/http";
import { spendAi, AI_COST } from "@/lib/quota";
import { readAlertMails } from "@/lib/mail-offers";

export const maxDuration = 60;

/**
 * Étape « mes e-mails » de la page Recherche : lit les alertes emploi rangées par la synchro Gmail (les plus récentes d'abord) et en tire les offres,
 * jusqu'à en avoir `want` nouvelles (le nombre que la personne a demandé). Une action d'IA du quota par e-mail lu ; l'IA saturée ou le quota atteint arrête
 * la lecture, rien n'est perdu (les e-mails non lus restent à lire). La page rappelle la route tant qu'il reste des alertes et qu'il manque des offres.
 */
export async function POST(req: Request) {
  return handle(52_000, async () => {
    const { supabase, user } = await requireUser();
    const { want } = (await req.json().catch(() => ({}))) as { want?: number };
    return readAlertMails(supabase, user.id, { want: Number(want) || 10, spend: () => spendAi(supabase, user, AI_COST.alertMail) });
  });
}
