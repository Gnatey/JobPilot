"use client";
// Remplace lib/supabase/client.ts dans la COPIE du banc d'essai : base en mémoire propre au navigateur (mêmes données de départ que le serveur).
import type { SupabaseClient } from "@supabase/supabase-js";
import { fakeDb } from "../../bench/fake-db";
import { makeSeed } from "../../bench/seed";

let instance: SupabaseClient | null = null;

export function supabaseBrowser() {
  instance ??= fakeDb(makeSeed()).sb as unknown as SupabaseClient;
  return instance;
}

export async function myId(sb: SupabaseClient = supabaseBrowser()) {
  const { data } = await sb.auth.getSession();
  return data.session?.user.id ?? null;
}
