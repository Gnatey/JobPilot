import { requireUser } from "@/lib/supabase/server";
import { handle } from "@/lib/http";
import { getProfile } from "@/lib/profile";
import { ensureFit } from "@/lib/fit-stock";
import { buildDay } from "@/lib/day";
import { pickUpNotes } from "@/lib/refused-pickup";

export const maxDuration = 60;

/** Bouton 2 de la page Recherche : « Préparer ma journée » (et ses tours de complément : `refill`, `page`), puis « Voir d'autres offres du même type » (`more`). */
export async function POST(req: Request) {
  return handle(52_000, async () => {
    const { supabase, user } = await requireUser();
    const { more, page, refill } = (await req.json().catch(() => ({}))) as { more?: boolean; page?: unknown; refill?: boolean };
    const profile = await getProfile(supabase, user);
    // Les notes « Autre » rejoignent la liste des phrases refusées AVANT le contrôle (paquet 43) : le stock déjà reçu est réévalué avec elles
    await pickUpNotes(supabase, user.id, profile);
    await ensureFit(supabase, user.id, profile).catch(() => null);
    // `refill` : compléter la liste du jour avec la page suivante des sites, après la vérification des annonces (paquet 42)
    return buildDay(supabase, user, profile, { more: more === true, refill: refill === true, page: typeof page === "number" && Number.isFinite(page) ? page : 1 });
  });
}
