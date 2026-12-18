/**
 * Connecteur Claude : le branchement réel de lib/mcp/gateway.ts (Supabase, limite de requêtes, journal). Seul fichier du connecteur qui parle au réseau.
 *
 * JAMAIS la clé de service ici : le client de base est construit avec la clé publique ET le jeton du connecteur, donc chaque requête passe par la sécurité par ligne
 * et par les politiques restrictives de la mise à jour 10. tests/mcp-source.test.ts le lit dans le code.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SAFE_SUPABASE_KEY, SAFE_SUPABASE_URL } from "../env";
import { rateLimit } from "../rate-limit";
import { today } from "../format";
import type { GatewayDeps } from "./gateway";

const authOpts = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } } as const;

/** Vérification positive gardée une minute par instance : la mise à jour 10 ne disparaît pas d'une minute à l'autre, et la requête coûte un aller-retour. */
let readyUntil = 0;

export function realDeps(): GatewayDeps {
  return {
    env: process.env,
    async verify(token) {
      const anon = createClient(SAFE_SUPABASE_URL, SAFE_SUPABASE_KEY, authOpts);
      const { data, error } = await anon.auth.getClaims(token);
      if (error) {
        const e = error as { name?: string; status?: number };
        if (e.name === "AuthRetryableFetchError" || (typeof e.status === "number" && e.status >= 500)) throw error;
        return null;
      }
      return (data?.claims as Record<string, unknown> | undefined) ?? null;
    },
    client: (token) => createClient(SAFE_SUPABASE_URL, SAFE_SUPABASE_KEY, { ...authOpts, global: { headers: { Authorization: `Bearer ${token}` } } }),
    async guardReady(sb: SupabaseClient) {
      if (Date.now() < readyUntil) return true;
      const { data, error } = await sb.rpc("oauth_guard_ready");
      if (error || data !== true) return false;
      readyUntil = Date.now() + 60_000;
      return true;
    },
    rate: (sb) => rateLimit(sb, "mcp"),
    async log(sb, userId, entry) {
      const { error } = await sb.from("mcp_log").insert({ user_id: userId, tool: entry.tool, ok: entry.ok, detail: entry.detail || null });
      if (error) console.error("[mcp] journal non écrit", error.code ?? "");
    },
    now: () => new Date(),
    today,
  };
}
