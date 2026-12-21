import { NextResponse, after } from "next/server";
import { requireAdminApi } from "@/lib/admin-guard";
import { handle } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";
import { HttpError } from "@/lib/supabase/server";
import { readRunConfig, readMore, readMode, readPiece, pieceTarget, TARGET_TABLE, fireRequest, readFireResponse } from "@/lib/claude-run";
import { loadSyncWork, countLooseLines } from "@/lib/sync-work-db";
import { nothingToDo, stockIsEmpty, type SyncWork } from "@/lib/sync-work";
import { Deadline, withDeadline } from "@/lib/budget";
import { refillPool } from "@/lib/pool-db";
import { POOL_PAGES_LAUNCH, waitAtMost } from "@/lib/pool";

/** Temps accordé au remplissage du vivier avant de lancer Claude (la fonction dure 30 s au plus, l'appel à Anthropic jusqu'à 15 s) ; au-delà, il se termine après la réponse. */
const POOL_WAIT_MS = 9_000;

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
 * Lance la routine « JobPilot du matin » à la demande. Trois demandes, réservées au propriétaire :
 *  - « encore N » (1 à 30, 10 par défaut) : « Préparer ma journée ». Avant de lancer Claude, le VIVIER de Recommandées est rempli par le code s'il est sous 50 offres (sites d'offres, une page, sans IA ni jeton de Claude :
 *    lib/pool-db.ts) ; jamais bloquant : une panne ou un délai dépassé n'empêche pas le lancement ;
 *  - `mode: "links"` : « Plusieurs liens d'un coup » (Analyser une offre) : UNE session analyse les lignes « À analyser » que la personne vient de ranger ; rien n'est lancé s'il n'y en a aucune ;
 *  - `mode: "piece"` + `type` (cv, lettre, message, preparation, analyse) + UNE cible (`offre`, ou `ligne` / `reco` pour une analyse) : un bouton de la page d'une offre
 *    ou de « Analyser une offre ». La cible doit être celle de la personne (lue ici, avant la limite) ; la session reçoit seulement le type et l'identifiant,
 *    et rédige UNE pièce ou UNE analyse avec le connecteur ;
 *  - `mode: "sync"` : « Tout synchroniser », le STOCK seulement. On regarde d'abord s'il y a quelque chose à faire (stock, offres à trier, lignes « À postuler ») :
 *    sinon rien n'est lancé (`launched: false`) et le navigateur fait la synchro habituelle, en disant d'aller dans Recherche.
 * Une session de Claude par appel (compte dans son abonnement Claude), donc plafonné ici ; aucun jeton ni adresse n'est renvoyé ni journalisé. Pas de nouvelle tentative
 * automatique : l'appel n'est pas idempotent (un doublon lancerait une seconde session).
 */
export async function POST(request: Request) {
  return handle(25_000, async () => {
    const { supabase, user } = await requireAdminApi();
    const body = (await request.json().catch(() => ({}))) as { n?: unknown; mode?: unknown; type?: unknown; offre?: unknown; ligne?: unknown; reco?: unknown };
    const mode = readMode(body?.mode);
    if (mode === null) throw new HttpError(400, "Demande inconnue.");
    const sync = mode === "sync";
    const links = mode === "links";
    const piece = mode === "piece" ? readPiece(body?.type, body?.offre, body?.ligne, body?.reco) : null;
    if (mode === "piece" && !piece) throw new HttpError(400, "Demande inconnue : pièce, offre, ligne ou recommandation non reconnue.");
    const n = sync || links || piece ? 0 : readMore(body?.n);
    if (n === null) throw new HttpError(400, "Choisis un nombre entre 1 et 30.");
    const c = config();
    if (!c.ok) throw new HttpError(409, c.why === "absent" ? "Le lancement par bouton n'est pas encore branché : voir Administration › Clés." : "Le lancement par bouton est mal réglé : vérifie les deux variables dans Administration › Clés.");
    let work: SyncWork | null = null;
    if (sync) {
      work = await loadSyncWork(supabase, user.id);
      if (nothingToDo(work)) return { ok: true, launched: false, stock_empty: true, counts: work };
    }
    if (links) {
      // Rien à analyser = rien n'est lancé (aucune session consommée, la limite n'est pas touchée)
      const loose = await countLooseLines(supabase, user.id);
      if (loose === 0) return { ok: true, launched: false, loose: 0 };
    }
    if (piece) {
      // La cible (offre, ligne de Suivi ou recommandation) doit être la sienne : lue AVANT la limite (un identifiant faux ne consomme rien) et avant tout appel à Anthropic
      const target = pieceTarget(piece);
      const found = await supabase.from(TARGET_TABLE[target.kind]).select("id").eq("id", target.id).eq("user_id", user.id).maybeSingle();
      if (found.error) throw new HttpError(500, "Cette demande n'a pas pu être vérifiée : réessaie dans un instant.");
      if (!found.data) throw new HttpError(404, "Introuvable.");
      await rateLimit(supabase, "claudePiece");
    } else if (links) {
      await rateLimit(supabase, "claudePiece");
    } else {
      await rateLimit(supabase, "claudeRun");
    }
    if (!piece && !links && !sync) {
      // Le vivier d'abord : Claude prend ses candidates dans Recommandées, qu'il vaut mieux trouver pleine. Réservé au propriétaire (ce point d'entrée l'est déjà), sans effet au-dessus de 50 offres.
      const refill = withDeadline(Deadline.in(24_000), () => refillPool(supabase, user.id, { alerts: false, verify: false, pages: POOL_PAGES_LAUNCH, maxRequests: 6 })).catch(() => null);
      await waitAtMost(refill, POOL_WAIT_MS);
      after(() => refill); // si le délai est dépassé, le remplissage se termine après la réponse
    }
    const { url, init } = fireRequest(c, piece ?? (links ? "links" : sync ? "sync" : n));
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });
    } catch {
      throw new HttpError(502, "Claude n'a pas répondu : réessaie dans un instant.");
    }
    const json = await res.json().catch(() => null);
    const r = readFireResponse(res.status, json, res.headers.get("retry-after"));
    if (!r.ok) throw new HttpError(r.status, r.message);
    if (work) return { ok: true, launched: true, stock_empty: stockIsEmpty(work), counts: work, session_url: r.sessionUrl };
    if (piece) return { ok: true, piece, session_url: r.sessionUrl };
    if (links) return { ok: true, launched: true, session_url: r.sessionUrl };
    return { ok: true, n, session_url: r.sessionUrl };
  });
}
