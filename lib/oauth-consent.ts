/**
 * Connecteur Claude : la page de consentement (/oauth/consent) et sa route de décision (/api/oauth/decision). Logique pure, testée par tests/oauth-consent.test.ts.
 *
 * Supabase envoie la personne ici avec `?authorization_id=…` ; JobPilot montre qui demande l'accès et décide. Deux gardes AVANT d'afficher le bouton « Autoriser »,
 * refaites côté serveur par la route de décision (jamais confiance à ce que le navigateur envoie) :
 *   - le client est celui que la personne a enregistré (MCP_CLIENT_IDS) et revient chez Claude (adresse de retour exacte de lib/mcp/auth.ts) ;
 *   - la personne connectée est le propriétaire (OWNER_EMAILS) : les données des autres comptes restent confidentielles, le connecteur n'est pas ouvert aux amis.
 */
import { allowedClientIds, safeCallback } from "./mcp/auth";
import { isAdminEmail } from "./admin";

type Env = Record<string, string | undefined>;

/** Ce que Supabase rend pour une demande d'autorisation (seuls les champs lus ici). */
export type ConsentDetails = {
  authorization_id: string;
  redirect_uri: string;
  client: { id: string; name?: string | null; uri?: string | null };
  user: { id: string; email?: string | null };
  scope?: string | null;
};

export type ConsentView =
  | { kind: "ask"; authorizationId: string; clientName: string; callbackHost: string; scopes: string[] }
  | { kind: "refuse"; reason: "off" | "client" | "redirect" | "owner"; message: string; authorizationId: string };

/** Identifiant de demande : une chaîne simple et courte (jamais un chemin, une adresse ou du balisage). */
export const AUTH_ID = /^[A-Za-z0-9._~-]{8,200}$/;
export const validAuthorizationId = (v: unknown): v is string => typeof v === "string" && AUTH_ID.test(v);

const clean = (s: string | null | undefined, max: number) => (s ?? "").replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

export function judgeConsent(d: ConsentDetails, env: Env = process.env): ConsentView {
  const authorizationId = d.authorization_id;
  const refuse = (reason: "off" | "client" | "redirect" | "owner", message: string): ConsentView => ({ kind: "refuse", reason, message, authorizationId });
  // Le propriétaire d'abord : une autre personne ne voit jamais un détail de configuration (nom de variable, état du connecteur)
  if (!isAdminEmail(d.user?.email ?? "", env)) return refuse("owner", "Ce connecteur est réservé au propriétaire de JobPilot : tes données ne sont pas partagées.");
  const ids = allowedClientIds(env);
  if (ids.length === 0) return refuse("off", "Le connecteur est éteint : aucun client n'est déclaré dans MCP_CLIENT_IDS (Vercel).");
  if (!ids.includes(d.client?.id)) return refuse("client", "Cette demande ne vient pas du client que tu as enregistré pour Claude.");
  const back = safeCallback(d.redirect_uri);
  if (!back) return refuse("redirect", "Cette demande ne revient pas chez Claude : refusée.");
  return {
    kind: "ask",
    authorizationId,
    clientName: clean(d.client.name, 60) || "Claude",
    callbackHost: new URL(back).host,
    scopes: clean(d.scope, 200).split(" ").filter(Boolean).slice(0, 8),
  };
}

/** L'adresse de retour que Supabase renvoie après la décision n'est suivie que si elle revient chez Claude. */
export const decisionTarget = (redirectUrl: unknown): string | null => safeCallback(redirectUrl);

// ---------- Retour sur la page de consentement après la connexion ----------
/** Cookie court (10 minutes) posé quand une personne non connectée arrive sur la page de consentement : toute connexion finit sur « / », où il est consommé. */
export const CONSENT_COOKIE = "jp_oauth_next";
export const CONSENT_COOKIE_MAX_AGE = 600;
const CONSENT_PATH = /^\/oauth\/consent\?authorization_id=[A-Za-z0-9._~-]{8,200}$/;

/** Le seul retour permis : la page de consentement avec son identifiant de demande, rien d'autre (pas de redirection ouverte). */
export function consentReturn(pathname: string, search: string): string | null {
  if (pathname !== "/oauth/consent") return null;
  const params = new URLSearchParams(search);
  const id = params.get("authorization_id");
  if (!validAuthorizationId(id) || [...params.keys()].length !== 1) return null;
  return `/oauth/consent?authorization_id=${id}`;
}
/** Relit le cookie : même validation (un cookie modifié à la main ne mène nulle part ailleurs). */
export const readConsentReturn = (value: string | null | undefined): string | null => (typeof value === "string" && CONSENT_PATH.test(value) ? value : null);
