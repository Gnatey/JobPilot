import { handleHttp } from "@/lib/mcp/gateway";
import { realDeps } from "@/lib/mcp/server";
import { Deadline, withDeadline } from "@/lib/budget";

/**
 * Connecteur « JobPilot dans Claude » (serveur MCP à distance, protocole 2025-11-25, transport HTTP sans état). Réservé au propriétaire : le jeton doit venir du
 * serveur OAuth de Supabase pour le client enregistré (MCP_CLIENT_IDS), au nom d'une adresse de OWNER_EMAILS. Toute la logique est dans lib/mcp/gateway.ts (testée) ;
 * ce fichier ne fait que passer la requête. JAMAIS la clé de service ici (tests/mcp-source.test.ts).
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function run(req: Request) {
  // Les outils qui appellent l'IA (analyser, rédiger) s'arrêtent proprement avant la limite de la fonction : l'échéance est lue par lib/llm.ts (`timeLeft`)
  const res = await withDeadline(Deadline.in(52_000), () => handleHttp({ method: req.method, url: req.url, header: (n) => req.headers.get(n), text: () => req.text() }, realDeps()));
  return new Response(res.body ?? null, { status: res.status, headers: res.headers });
}
export const POST = run;
export const GET = run;
export const DELETE = run;
export const PUT = run;
