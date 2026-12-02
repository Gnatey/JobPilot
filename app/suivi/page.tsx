import { requireUser } from "@/lib/supabase/server";
import { getProfile } from "@/lib/profile";
import { appUrl } from "@/lib/gmail";
import { SuiviBoard } from "@/components/suivi-board";
import { loadApplications } from "@/lib/applications";
import { healLines } from "@/lib/line-fill-db";

export const metadata = { title: "Suivi" };
export const dynamic = "force-dynamic";

export default async function Suivi() {
  const { supabase, user } = await requireUser();
  await healLines(supabase, user.id).catch(() => 0); // lignes déjà analysées restées « Annonce à analyser » / « Entreprise ? » : réparées avant l'affichage (deux lectures légères)
  const [{ data }, profile] = await Promise.all([
    loadApplications(supabase),
    getProfile(supabase, user),
  ]);
  const token = profile.preferences.ics_token;
  return <SuiviBoard initial={data} calendarUrl={token ? `${appUrl()}/api/calendar/${token}` : null} />;
}
