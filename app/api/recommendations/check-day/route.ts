import { requireUser, HttpError } from "@/lib/supabase/server";
import { handle } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { readOffer, detectSource } from "@/lib/fetch-offer";
import { CHECK_BATCH, verdictOf, type CheckResult } from "@/lib/offer-check";
import { checkable, checkTarget, goneWhy } from "@/lib/offer-check-read";
import { rememberPosted } from "@/lib/posted-db";
import { getProfile } from "@/lib/profile";
import { activeCriteria } from "@/lib/day";
import { judgeText } from "@/lib/text-verdict";
import { applyEffect } from "@/lib/check-apply";
import { must } from "@/lib/db-must";

export const maxDuration = 60;

/**
 * Vérification des annonces AVEC EFFET, appelée seulement par « Préparer ma journée » (paquet 42, 11 décembre 2026 ; règle de Juliana : les offres récupérées passent par
 * « Vérifier les annonces » pour écarter celles qui ne sont plus disponibles, et le contenu lu est vérifié). Le bouton manuel de Recommandées (`../check`) n'écrit rien
 * et reste inchangé : c'est ici, et seulement ici, que l'écartement est automatique.
 * Mêmes règles de lecture que lui : SANS IA, 6 offres au plus par appel, adresses lues dans la base (jamais dans la requête), lecture directe (jamais le lecteur de secours),
 * même seau de limite (`checkAds`). Effet, sur les offres encore « À trier » seulement (jamais une offre déjà analysée ni déjà tranchée) :
 * - annonce disparue (preuve : 404/410 ou phrase de retrait) → Écartées, « Offre plus disponible » ;
 * - annonce lue qui demande plus d'années que la limite de la personne, ou qui contient une de ses phrases refusées → Masquées, avec le pourquoi.
 * Une annonce illisible (site qui bloque, pas de lien) n'est JAMAIS écartée : on ne juge pas sans preuve. Rien n'est supprimé, tout se remet depuis Écartées et Masquées.
 */
export async function POST(req: Request) {
  return handle(52_000, async () => {
    const { supabase, user } = await requireUser();
    await rateLimit(supabase, "checkAds");
    const body = (await req.json().catch(() => ({}))) as { ids?: unknown };
    const ids = [...new Set((Array.isArray(body.ids) ? body.ids : []).filter((x): x is string => typeof x === "string" && x.length > 0 && x.length < 60))].slice(0, CHECK_BATCH);
    if (!ids.length) throw new HttpError(400, "Aucune offre à vérifier.");
    const profile = await getProfile(supabase, user);
    const prefs = profile.preferences;
    // La même limite d'années que la liste du jour : celle des critères validés dans Recherche, à défaut celle de Réglages
    const maxYears = activeCriteria(profile).maxYears ?? prefs.max_years ?? null;
    const { data: recos } = await supabase.from("recommendations").select("id, url, title, status").in("id", ids).in("status", ["new", "analyzed"]);
    const results: CheckResult[] = await Promise.all(
      (recos ?? []).map(async (r): Promise<CheckResult> => {
        const url = (r.url as string | null) ?? null;
        const site = detectSource(url);
        if (!url || !checkable(url)) return { id: r.id as string, verdict: "skipped", site };
        const target = checkTarget(url);
        const read = await readOffer(target);
        if (read.posted) await rememberPosted(supabase, { id: r.id as string }, read.posted);
        const verdict = verdictOf(read);
        const effect = applyEffect({
          status: r.status as string,
          verdict,
          judged: verdict === "online" ? judgeText({ title: (r.title as string | null) ?? "", text: read.text, maxYears, phrases: prefs.refused_phrases }) : null,
        });
        // `.eq("status", "new")` : une offre tranchée ou analysée entre-temps n'est pas touchée
        if (effect) must(await supabase.from("recommendations").update({ status: effect.status, reject_reason: effect.reject_reason }).eq("id", r.id as string).eq("user_id", user.id).eq("status", "new"), "Tes offres");
        return { id: r.id as string, verdict, site, ...(read.gone ? { why: goneWhy(read.why, url, target) } : {}), ...(read.posted ? { posted: read.posted } : {}), ...(effect ? { hid: effect.hid, hidWhy: effect.why } : {}) };
      })
    );
    return { results };
  });
}
