import { requireUser } from "@/lib/supabase/server";
import { handle } from "@/lib/http";
import { computeStats } from "@/lib/stats";
import { getProfile } from "@/lib/profile";
import { generateInsights } from "@/lib/ai";
import { spendAi, AI_COST } from "@/lib/quota";
import { adviceDue } from "@/lib/weekly-advice";

export const maxDuration = 60;

/**
 * Le conseil de la semaine. Le bouton « Analyser mes résultats » l'appelle toujours ; l'ouverture de Bilan l'appelle avec `auto: true` quand l'écran le juge
 * dû : le serveur le revérifie (deux onglets, un clic en double) et, s'il ne l'est pas, ne dépense AUCUNE action d'IA (`skipped`).
 */
export async function POST(req: Request) {
  return handle(52_000, async () => {
    const { supabase, user } = await requireUser();
    const body = await req.json().catch(() => ({})) as { auto?: boolean };
    const [stats, profile, { data: last }] = await Promise.all([
      computeStats(supabase),
      getProfile(supabase, user),
      supabase.from("insights").select("content, created_at").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (body.auto === true) {
      const sample = (last?.content as { sample?: number } | undefined)?.sample;
      if (!adviceDue({ lastAt: last?.created_at ?? null, lastSample: typeof sample === "number" ? sample : null, sent: stats.totals.sent })) return { ok: true, skipped: true };
    }
    await spendAi(supabase, user, AI_COST.insights);
    const content = await generateInsights(stats, profile);
    await supabase.from("insights").insert({ user_id: user.id, content: { ...content, sample: stats.totals.sent } });
    return { ok: true };
  });
}
