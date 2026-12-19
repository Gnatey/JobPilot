import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-guard";
import { handle } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { HttpError } from "@/lib/supabase/server";
import { readRunConfig, readMore, fireRequest, readFireResponse } from "@/lib/claude-run";

export const maxDuration = 30;

const config = () => readRunConfig({ url: process.env.CLAUDE_ROUTINE_URL, token: process.env.CLAUDE_ROUTINE_TOKEN });

/** Le bouton existe-t-il ? Réservé au propriétaire (404 pour tout autre) ; ne rend ni l'adresse ni le jeton. */
export async function GET() {
  return handle(async () => {
    await requireAdminApi();
    const c = config();
    return { available: c.ok, problem: c.ok ? null : c.why === "absent" ? null : c.why };
  });
}

/**
 * Lance la routine « JobPilot du matin » à la demande : « encore N » (1 à 30, 10 par défaut). Réservé au propriétaire, une session de Claude par appel
 * (compte dans son abonnement Claude), donc plafonné ici ; aucun jeton ni adresse n'est renvoyé ni journalisé. Pas de nouvelle tentative automatique :
 * l'appel n'est pas idempotent (un doublon lancerait une seconde session).
 */
export async function POST(request: Request) {
  return handle(25_000, async () => {
    const { supabase } = await requireAdminApi();
    await rateLimit(supabase, "claudeRun");
    const body = (await request.json().catch(() => ({}))) as { n?: unknown };
    const n = readMore(body?.n);
    if (n === null) throw new HttpError(400, "Choisis un nombre entre 1 et 30.");
    const c = config();
    if (!c.ok) throw new HttpError(409, c.why === "absent" ? "Le lancement par bouton n'est pas encore branché : voir Administration › Clés." : "Le lancement par bouton est mal réglé : vérifie les deux variables dans Administration › Clés.");
    const { url, init } = fireRequest(c, n);
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
    } catch {
      throw new HttpError(502, "Claude n'a pas répondu : réessaie dans un instant.");
    }
    const json = await res.json().catch(() => null);
    const r = readFireResponse(res.status, json, res.headers.get("retry-after"));
    if (!r.ok) throw new HttpError(r.status, r.message);
    return { ok: true, n, session_url: r.sessionUrl };
  });
}
