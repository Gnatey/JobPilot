/**
 * Colonne `applications.client` (mise à jour 13 de la base) : le CLIENT FINAL d'une candidature qui passe par un cabinet ou une ESN (« Predicteam » pour « Jeety »).
 * Les e-mails qui citent ce client sont rangés dans le même dossier (lib/email-match.ts, lib/dossier-db.ts). Même démarche que lib/interview-kind-db.ts :
 * lire ou écrire une colonne absente fait échouer toute la requête ; on la sonde une fois (gardée 10 minutes si elle existe, 30 secondes si elle manque)
 * et on ne la demande qu'une fois sûr qu'elle est là. Sans elle, tout marche comme avant et le champ répond « il faut d'abord mettre la base à jour ».
 */
import type { SupabaseClient } from "@supabase/supabase-js";

type Err = { message?: string; code?: string } | null | undefined;

export const NEED_CLIENT_COL = "Pour enregistrer le client, il faut d'abord mettre la base à jour : Administration › Installation.";

/** Postgres répond 42703 (« column … does not exist »), PostgREST PGRST204 (« Could not find the 'client' column … in the schema cache »). */
export function isMissingClientColumn(error: Err): boolean {
  if (!error) return false;
  const msg = error.message ?? "";
  if (error.code === "42703" || error.code === "PGRST204") return /client/i.test(msg) || !msg;
  return /\bclient\b/i.test(msg) && /does not exist|could not find|schema cache|unknown column/i.test(msg);
}

const TTL_OK = 10 * 60_000;
const TTL_MISSING = 30_000;
let cache: { ok: boolean; at: number } | null = null;

/** Pour les tests : oublie le résultat gardé en mémoire. */
export const resetClientCache = () => { cache = null; };

/** La colonne `client` existe-t-elle ? Un échec autre que « colonne absente » (réseau…) répond non, sans être gardé en mémoire. */
export async function hasClientColumn(supabase: SupabaseClient, now: number = Date.now()): Promise<boolean> {
  if (cache && now - cache.at < (cache.ok ? TTL_OK : TTL_MISSING)) return cache.ok;
  try {
    const { error } = await supabase.from("applications").select("client").limit(1);
    if (!error) { cache = { ok: true, at: now }; return true; }
    if (isMissingClientColumn(error)) { cache = { ok: false, at: now }; return false; }
  } catch { /* échec de réseau : on ne conclut rien */ }
  return false;
}

/** Ajoute `client` à une liste de colonnes quand la colonne existe. */
export async function withClient(supabase: SupabaseClient, cols: string): Promise<string> {
  return (await hasClientColumn(supabase)) ? `${cols}, client` : cols;
}

/**
 * Le mot cherché dans les e-mails déjà rangés pour un client : lettres, chiffres et espaces seulement (jamais de virgule, parenthèse ni « % » dans un filtre),
 * 3 signes au moins ; null sinon (le dossier ne montre alors que ses propres e-mails).
 */
export function clientSearchWord(client: string | null | undefined): string | null {
  const w = (client ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  return w.length >= 3 ? w.slice(0, 60) : null;
}
