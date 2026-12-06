import { requireUser } from "@/lib/supabase/server";
import { getProfile } from "@/lib/profile";
import { loadPhoto } from "@/lib/photo-db";
import { masterDoc } from "@/lib/master-pdf";
import { MasterCvView } from "@/components/master-cv-view";

export const dynamic = "force-dynamic";
export const metadata = { title: "CV maître en PDF" };

/**
 * Le profil d'aujourd'hui, lu en base, réduit à son parcours par `masterDoc` : les règles, les tâches et les réglages ne quittent jamais le serveur.
 * La photo (table à part) n'est jamais dans `masterDoc` : elle est lue ici, pour cette page seulement, et jamais envoyée à une IA.
 */
export default async function MasterCvPage({ searchParams }: { searchParams: Promise<{ pdf?: string }> }) {
  const [{ supabase, user }, sp] = await Promise.all([requireUser(), searchParams]);
  const [profile, { photo }] = await Promise.all([getProfile(supabase, user), loadPhoto(supabase)]);
  return <MasterCvView doc={masterDoc(profile)} auto={sp.pdf === "1"} photo={photo} />;
}
