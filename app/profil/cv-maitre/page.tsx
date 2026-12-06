import { requireUser } from "@/lib/supabase/server";
import { getProfile } from "@/lib/profile";
import { masterDoc } from "@/lib/master-pdf";
import { MasterCvView } from "@/components/master-cv-view";

export const dynamic = "force-dynamic";
export const metadata = { title: "CV maître en PDF" };

/** Le profil d'aujourd'hui, lu en base, réduit à son parcours par `masterDoc` : les règles, les tâches et les réglages ne quittent jamais le serveur. */
export default async function MasterCvPage({ searchParams }: { searchParams: Promise<{ pdf?: string }> }) {
  const [{ supabase, user }, sp] = await Promise.all([requireUser(), searchParams]);
  const profile = await getProfile(supabase, user);
  return <MasterCvView doc={masterDoc(profile)} auto={sp.pdf === "1"} />;
}
