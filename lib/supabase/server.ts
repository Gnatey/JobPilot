// Remplace lib/supabase/server.ts dans la COPIE du banc d'essai : une seule personne connectée (fictive) et une base en mémoire partagée par toutes les routes.
import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fakeDb } from "../../bench/fake-db";
import { makeSeed } from "../../bench/seed";

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export type AuthUser = { id: string; email: string | null };

type Db = ReturnType<typeof fakeDb>;
const g = globalThis as unknown as { __benchDb?: Db };
const db = () => (g.__benchDb ??= fakeDb(makeSeed(new Date(), process.env.BENCH_SCENARIO ?? "")));

export const supabaseServer = cache(async () => db().sb as unknown as SupabaseClient);

export const getUser = cache(async (): Promise<AuthUser | null> => ({ id: db().user.id, email: db().user.email }));

export async function requireUser() {
  const user = await getUser();
  if (!user) throw new HttpError(401, "Non connecté");
  return { supabase: await supabaseServer(), user };
}
