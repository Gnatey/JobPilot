import { requireUser, HttpError } from "@/lib/supabase/server";
import { handle } from "@/lib/http";
import { getProfile, patchPreferences } from "@/lib/profile";
import { ALERT_SITES, alertKey, sanitizeMade, toggleMade, type AlertSite } from "@/lib/alerts";

/**
 * Recherche › Alertes : « Créée » coché ou décoché pour une alerte et un site (Indeed, LinkedIn). JobPilot ne crée rien sur ces sites : il retient seulement
 * ce que la personne dit avoir fait, dans `preferences.alerts_made` (aucune migration, aucune IA).
 */
export async function POST(req: Request) {
  return handle(async () => {
    const { supabase, user } = await requireUser();
    const body = (await req.json().catch(() => ({}))) as { key?: unknown; site?: unknown; made?: unknown };
    const key = typeof body.key === "string" ? body.key.trim() : "";
    const site = ALERT_SITES.find((s) => s === body.site) as AlertSite | undefined;
    if (!key || key !== alertKey(key) || !site || typeof body.made !== "boolean") throw new HttpError(400, "Alerte inconnue.");
    const profile = await getProfile(supabase, user);
    const made = toggleMade(sanitizeMade(profile.preferences.alerts_made), key, site, body.made);
    await patchPreferences(supabase, user.id, { alerts_made: made });
    return { ok: true, made };
  });
}
