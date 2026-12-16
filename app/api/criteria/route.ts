import { requireUser, HttpError } from "@/lib/supabase/server";
import { handle } from "@/lib/http";
import { getProfile, patchPreferences } from "@/lib/profile";
import { activeCriteria, dailyQuota, dayIsStale, sameCriteria, sanitizeSaved, toSearchCriteria } from "@/lib/day";
import { ensureFit } from "@/lib/fit-stock";
import { DEFAULT_DAILY_QUOTA, MAX_DAILY_QUOTA } from "@/lib/onboarding";
import { must } from "@/lib/db-must";
import { profileRoles } from "@/lib/profile-roles";
import { loadAppliedRoles } from "@/lib/applied-roles-db";

const SAVED_NAME = "Mes critères";

/**
 * Bouton 1 de la page Recherche : « Enregistrer mes critères ».
 * Le jeu enregistré remplace le précédent (hier « Data Analyst », aujourd'hui « Data BI »). La recherche automatique du matin
 * suit ces critères ; les anciennes recherches automatiques sont mises en pause (elles restent listées, réactivables).
 * Si les critères ou « Candidatures par jour » changent, la liste du jour est à refaire (`dayIsStale`).
 */
export async function POST(req: Request) {
  return handle(async () => {
    const { supabase, user } = await requireUser();
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const crit = sanitizeSaved(body);
    const quota = typeof body.daily_quota === "number" && Number.isFinite(body.daily_quota) ? Math.max(1, Math.min(MAX_DAILY_QUOTA, Math.round(body.daily_quota))) : DEFAULT_DAILY_QUOTA;

    const profile = await getProfile(supabase, user);
    // Aucun poste saisi (« rien en tête ») : la recherche suit ce que la personne a postulé puis les cibles du profil (`activeCriteria`) ; sans aucun poste nulle part, il n'y a rien à chercher
    const applied = crit.roles.length ? [] : await loadAppliedRoles(supabase, user.id);
    const fallback = crit.roles.length ? [] : profileRoles(profile, applied);
    if (!crit.roles.length && !fallback.length) throw new HttpError(400, "Aucun poste saisi et ton profil n'en a pas : écris un poste, ou ajoute une cible dans Profil.");
    const before = profile.preferences?.criteria ?? null;
    const changed = !sameCriteria(before, crit) && !(before == null && sameCriteria(activeCriteria(profile), crit));
    const reset = dayIsStale(changed, dailyQuota(profile), quota);
    // `max_years` suit « Adaptées à mon expérience » de Recherche (16 décembre 2026 : une seule place pour ce réglage, plus dans Réglages) : le pré-score « trop senior » et l'empreinte du tri l'ont toujours lu
    await patchPreferences(supabase, user.id, { criteria: crit, daily_quota: quota, max_years: crit.maxYears, ...(reset ? { day: null } : {}) });

    // Recherche du matin : une seule recherche gérée par l'app, les autres en pause
    const search = toSearchCriteria(fallback.length ? { ...crit, roles: fallback } : crit);
    const { data: mine } = await supabase.from("searches").select("id").eq("user_id", user.id).eq("name", SAVED_NAME).limit(1);
    let id = mine?.[0]?.id as string | undefined;
    if (id) must(await supabase.from("searches").update({ criteria: search, auto: true }).eq("id", id), "Ta recherche du matin");
    else id = must(await supabase.from("searches").insert({ name: SAVED_NAME, criteria: search, auto: true }).select("id").single(), "Ta recherche du matin").data?.id;
    const { data: paused } = id ? await supabase.from("searches").update({ auto: false }).eq("user_id", user.id).eq("auto", true).neq("id", id).select("id") : { data: [] };

    // Les offres déjà reçues sont revues avec les nouveaux postes
    const fresh = await getProfile(supabase, user);
    await ensureFit(supabase, user.id, fresh).catch(() => null);
    return { ok: true, changed, reset, paused: paused?.length ?? 0, saved_at: crit.saved_at, from_profile: fallback, applied };
  });
}
