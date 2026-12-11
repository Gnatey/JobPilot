import { requireUser } from "@/lib/supabase/server";
import { handle } from "@/lib/http";
import { getProfile } from "@/lib/profile";
import { ensureFit } from "@/lib/fit-stock";
import { buildDay, searchOffers } from "@/lib/day";

export const maxDuration = 60;

/**
 * Deux gestes de la page Recherche (11 décembre 2026 : « Préparer ma journée ne doit plus chercher d'offres ») :
 * - `search: true` + `want` : « Rechercher des offres », étape des sites d'emploi (les alertes e-mail passent par `/api/search/mails`) ;
 * - sinon « Préparer ma journée » (et « Voir d'autres offres du même type », `more`) : choisit parmi les offres DÉJÀ reçues, SANS aucune recherche.
 */
export async function POST(req: Request) {
  return handle(52_000, async () => {
    const { supabase, user } = await requireUser();
    const { more, search, want } = (await req.json().catch(() => ({}))) as { more?: boolean; search?: boolean; want?: number };
    const profile = await getProfile(supabase, user);
    if (search === true) return searchOffers(supabase, user, profile, { want: Number(want) || 1 });
    await ensureFit(supabase, user.id, profile).catch(() => null);
    return buildDay(supabase, user, profile, { more: more === true, noWeb: true });
  });
}
