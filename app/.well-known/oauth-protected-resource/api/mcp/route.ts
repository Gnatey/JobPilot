import { protectedResource } from "@/lib/mcp/auth";
import { SAFE_SUPABASE_URL } from "@/lib/env";

/** Métadonnées de la ressource protégée (RFC 9728) : Claude les lit après le 401 de /api/mcp pour savoir quel serveur d'autorisation utiliser (celui de Supabase). Publiques, sans secret. */
export const dynamic = "force-dynamic";
export function GET(req: Request) {
  return Response.json(protectedResource(new URL(req.url).origin, SAFE_SUPABASE_URL), { headers: { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" } });
}
