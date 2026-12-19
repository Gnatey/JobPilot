/**
 * Connecteur Claude : la porte HTTP de /api/mcp, sans dépendre de Next ni de Supabase (tout ce qui touche le réseau est INJECTÉ par `lib/mcp/server.ts`),
 * donc testée de bout en bout par tests/mcp-gateway.test.ts avec une fausse base et de faux jetons.
 *
 * Ordre des contrôles, du moins coûteux au plus coûteux, et rien n'est lu dans la base avant les quatre premiers :
 *  1. méthode (POST seulement : pas de flux serveur, pas de session) ;  2. origine du navigateur (rebond DNS) ;
 *  3. jeton présent et signature valide ;  4. jeton émis pour un client déclaré, au nom d'un propriétaire (lib/mcp/auth.ts) ;
 *  5. la base est verrouillée pour les jetons du connecteur (fonction `oauth_guard_ready`, mise à jour 10) : sinon on REFUSE de servir ;
 *  6. limite de requêtes ;  7. protocole.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { bearerToken, judgeClaims, metadataUrl, originAllowed, wwwAuthenticate } from "./auth";
import { handleMessage, parseBody, type CallLog } from "./protocol";
import { TOOLS, type McpCtx } from "./tools";

export type GatewayReq = { method: string; url: string; header: (name: string) => string | null; text: () => Promise<string> };
export type GatewayRes = { status: number; headers: Record<string, string>; body?: string };

export type GatewayDeps = {
  env: Record<string, string | undefined>;
  /** Les revendications d'un jeton dont la signature est valide, ou null (jeton invalide). Lève si le service d'authentification est injoignable. */
  verify: (token: string) => Promise<Record<string, unknown> | null>;
  /** Un client de base qui parle AU NOM du jeton (la sécurité par ligne et les politiques restrictives s'appliquent). */
  client: (token: string) => SupabaseClient;
  /** Les politiques restrictives de la mise à jour 10 existent-elles toutes ? Lève ou rend false sinon. */
  guardReady: (sb: SupabaseClient) => Promise<boolean>;
  /** Compte la demande ; lève une HttpError 429 au-delà de la limite. */
  rate: (sb: SupabaseClient) => Promise<void>;
  /** Écrit une ligne du journal (au mieux : ne lève jamais). */
  log: (sb: SupabaseClient, userId: string, entry: CallLog) => Promise<void>;
  now: () => Date;
  today: () => string;
};

const JSON_HEADERS = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
const json = (status: number, body: unknown, extra: Record<string, string> = {}): GatewayRes => ({ status, headers: { ...JSON_HEADERS, ...extra }, body: JSON.stringify(body) });

export async function handleHttp(req: GatewayReq, deps: GatewayDeps): Promise<GatewayRes> {
  if (req.method !== "POST") return json(405, { error: "Seule la méthode POST est acceptée." }, { Allow: "POST" });
  if (!originAllowed(req.header("origin"))) return json(403, { error: "Origine refusée." });

  const origin = new URL(req.url).origin;
  const meta = metadataUrl(origin);
  const token = bearerToken(req.header("authorization"));
  if (!token) return json(401, { error: "Connexion requise." }, { "WWW-Authenticate": wwwAuthenticate(meta) });

  let claims: Record<string, unknown> | null;
  try {
    claims = await deps.verify(token);
  } catch {
    return json(503, { error: "Le service d'authentification est injoignable : réessaie dans un instant." });
  }
  const verdict = judgeClaims(claims, deps.env, Math.floor(deps.now().getTime() / 1000)); // l'horloge injectée : l'expiration se teste sans attendre
  if (!verdict.ok) {
    return json(verdict.status, { error: verdict.message }, verdict.status === 401 ? { "WWW-Authenticate": wwwAuthenticate(meta, "invalid_token") } : {});
  }

  const sb = deps.client(token);
  let ready = false;
  try {
    ready = await deps.guardReady(sb);
  } catch {
    ready = false;
  }
  if (!ready) return json(503, { error: "Le connecteur reste verrouillé tant que la mise à jour 10 de la base n'est pas lancée (Administration › Installation)." });

  try {
    await deps.rate(sb);
  } catch (e) {
    const status = (e as { status?: number }).status;
    // le message d'une limite (429) est écrit pour la personne ; toute autre erreur reste générique (jamais le détail d'une panne)
    if (status === 429) return json(429, { error: e instanceof Error ? e.message : "Trop de demandes : réessaie dans un instant." }, { "Retry-After": "600" });
    return json(500, { error: "Le connecteur n'a pas pu traiter la demande : réessaie dans un instant." });
  }

  const parsed = parseBody(await req.text());
  const reply = parsed.ok ? await handleMessage<McpCtx>(parsed.value, TOOLS, { sb, userId: verdict.userId, email: verdict.email, today: deps.today(), now: deps.now() }, (c) => deps.log(sb, verdict.userId, c)) : parsed.reply;
  if (reply.status === 202) return { status: 202, headers: { "Cache-Control": "no-store" } };
  return json(200, reply.body);
}
