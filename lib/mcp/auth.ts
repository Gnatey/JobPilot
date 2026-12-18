/**
 * Connecteur Claude : qui a le droit d'appeler /api/mcp. Logique pure, testée par tests/mcp-auth.test.ts.
 *
 * Trois portes, dans cet ordre : (1) un jeton valide du serveur OAuth de Supabase (la signature est vérifiée par `getClaims`, hors de ce fichier) ;
 * (2) émis POUR un client déclaré (`MCP_CLIENT_IDS`) : un jeton d'un autre client OAuth, ou un jeton de session ordinaire (sans `client_id`), est refusé ;
 * (3) au nom d'un propriétaire (`OWNER_EMAILS`) : JobPilot est ouvert à des amis, le connecteur ne l'est pas, leurs données restent à eux.
 * Rien n'est lu dans la base avant ces trois portes, et la base elle-même ne montre que les lignes de la personne du jeton (sécurité par ligne).
 */
import { isAdminEmail } from "../admin";

type Env = Record<string, string | undefined>;

/** Adresses depuis lesquelles Claude appelle : un navigateur d'une autre origine n'a rien à faire ici (protection contre le rebond DNS). */
export const ALLOWED_ORIGINS: readonly string[] = ["https://claude.ai", "https://claude.com", "https://www.claude.ai", "https://www.claude.com"];

/** Retours acceptés après « Autoriser » : la page de rappel de Claude, rien d'autre (le serveur OAuth ne redirige que vers l'adresse enregistrée, ceci est une seconde serrure). */
export const CALLBACK_PREFIXES: readonly string[] = ["https://claude.ai/api/mcp/auth_callback", "https://claude.com/api/mcp/auth_callback"];

/** Le jeton, ou rien : « Bearer xxx » uniquement (jamais dans l'adresse ni un autre schéma). */
export function bearerToken(header: string | null | undefined): string | null {
  const m = /^Bearer[ \t]+([A-Za-z0-9\-._~+/]+=*)$/.exec((header ?? "").trim());
  return m ? m[1] : null;
}

/** Identifiants des clients OAuth autorisés (variable MCP_CLIENT_IDS, séparés par des virgules). Vide = connecteur éteint. */
export function allowedClientIds(env: Env = process.env): string[] {
  return (env.MCP_CLIENT_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}

/** Une requête de navigateur d'une autre origine est refusée ; sans en-tête Origin (Claude côté serveur, outils en ligne de commande), elle passe. */
export function originAllowed(origin: string | null | undefined): boolean {
  if (!origin) return true;
  return ALLOWED_ORIGINS.includes(origin.trim().toLowerCase());
}

export type Verdict =
  | { ok: true; userId: string; email: string; clientId: string }
  | { ok: false; status: 401 | 403 | 503; code: "off" | "invalid_token" | "wrong_client" | "not_owner"; message: string };

/** Les revendications lues dans le jeton (déjà vérifié) : acceptées ou refusées, avec la raison. */
export function judgeClaims(claims: Record<string, unknown> | null | undefined, env: Env = process.env, nowSec: number = Math.floor(Date.now() / 1000)): Verdict {
  const ids = allowedClientIds(env);
  if (!ids.length) return { ok: false, status: 503, code: "off", message: "Le connecteur n'est pas activé : MCP_CLIENT_IDS est vide." };
  const c = claims ?? {};
  const sub = typeof c.sub === "string" ? c.sub : "";
  if (!sub || c.is_anonymous === true || c.role !== "authenticated") return { ok: false, status: 401, code: "invalid_token", message: "Jeton invalide." };
  if (typeof c.exp === "number" && c.exp <= nowSec) return { ok: false, status: 401, code: "invalid_token", message: "Jeton expiré." };
  const clientId = typeof c.client_id === "string" ? c.client_id : "";
  if (!clientId || !ids.includes(clientId)) return { ok: false, status: 403, code: "wrong_client", message: "Ce jeton n'a pas été émis pour le connecteur JobPilot." };
  const email = typeof c.email === "string" ? c.email : "";
  if (!isAdminEmail(email, env)) return { ok: false, status: 403, code: "not_owner", message: "Ce connecteur est réservé au propriétaire de JobPilot." };
  return { ok: true, userId: sub, email, clientId };
}

/** En-tête qui dit à Claude où se connecter (sans lui, Claude ne lance pas la connexion). */
export function wwwAuthenticate(metadataUrl: string, error?: "invalid_token"): string {
  return `Bearer resource_metadata="${metadataUrl}"${error ? ', error="invalid_token"' : ""}`;
}

/** Adresse de la route MCP et de ses métadonnées, d'après l'adresse du site (`resource` doit être EXACTEMENT l'adresse que la personne saisit dans Claude). */
export const mcpUrl = (origin: string) => `${origin.replace(/\/+$/, "")}/api/mcp`;
export const metadataUrl = (origin: string) => `${origin.replace(/\/+$/, "")}/.well-known/oauth-protected-resource`;

/** Métadonnées de la ressource protégée (RFC 9728) : où Claude trouve le serveur d'autorisation (celui de Supabase). */
export function protectedResource(origin: string, supabaseUrl: string) {
  return {
    resource: mcpUrl(origin),
    authorization_servers: [`${supabaseUrl.replace(/\/+$/, "")}/auth/v1`],
    bearer_methods_supported: ["header"],
    resource_name: "JobPilot",
  };
}

/** Adresse de retour après un « Autoriser » : seulement celle de Claude. */
export function safeCallback(url: unknown): string | null {
  if (typeof url !== "string") return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.username || u.password) return null;
    return CALLBACK_PREFIXES.some((p) => `${u.origin}${u.pathname}` === p) ? u.toString() : null;
  } catch {
    return null;
  }
}
