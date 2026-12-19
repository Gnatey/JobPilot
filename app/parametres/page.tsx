import Link from "next/link";
import { rich } from "@/lib/i18n/rich";
import { ShieldCheck } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { getProfile } from "@/lib/profile";
import { noteSuggestions } from "@/lib/refused-phrases";
import { loadNotes, pickUpNotes } from "@/lib/refused-pickup";
import { RefusedPhrases } from "@/components/refused-phrases";
import { PageTitle, Section } from "@/components/ui/page-title";
import { SyncButton } from "@/components/sync-button";
import { ThemePicker } from "@/components/theme";
import { LanguageSwitch } from "@/components/language-switch";
import { ClaudeConnector, type McpLogRow } from "@/components/claude-connector";
import { allowedClientIds } from "@/lib/mcp/auth";
import { must } from "@/lib/db-must";
import { siteUrl } from "@/lib/site";
import { AccountCard, Bookmarklet, DataControls, GmailControls, Prefs, RecapControls } from "@/components/settings-controls";
import { fmtDate } from "@/lib/format";
import { isOwner, usedToday, dailyBudget, describeUsage } from "@/lib/quota";
import { getT } from "@/lib/i18n/server";
import { tx } from "@/lib/i18n/translate";

export const dynamic = "force-dynamic";
export const metadata = { title: tx("Réglages") };

const MSG: Record<string, string> = {
  ok: "Gmail est connecté.",
  recap_ok: "C'est activé : tu recevras ton récap chaque matin vers 7 h. Clique « M'envoyer un test maintenant » pour le voir tout de suite.",
  erreur: "La connexion Gmail a échoué. Réessaie.",
  pas_de_refresh: "Google n'a pas renvoyé d'accès durable. Retire JobPilot dans ton compte Google (Sécurité > Applications tierces) puis reconnecte-le.",
};

export default async function Parametres({ searchParams }: { searchParams: Promise<{ gmail?: string }> }) {
  const t = await getT();
  const { gmail: flash } = await searchParams;
  const { supabase, user } = await requireUser();
  const admin = isOwner(user.email);
  const [{ data: gmail }, { count }, profile, used] = await Promise.all([
    supabase.from("gmail_accounts").select("email, last_sync_at").maybeSingle(),
    supabase.from("emails").select("id", { count: "exact", head: true }).neq("category", "autre"), // sans mes messages ni les e-mails sans rapport (mémorisés sans contenu)
    getProfile(supabase, user),
    usedToday(supabase, user.id),
  ]);

  // Les notes « Autre » déjà écrites en écartant des offres rejoignent directement la liste (deux mots au moins) ; les mots seuls (« école ») restent proposés
  const loaded = await loadNotes(supabase, user.id);
  const pickedUp = await pickUpNotes(supabase, user.id, profile, loaded);
  const suggestions = noteSuggestions(loaded.notes, profile.preferences.refused_phrases, 12, profile.preferences.refused_dismissed);

  // Connecteur Claude (propriétaire seulement) : journal des appels (60 jours gardés), état du verrou de la base
  let mcpLog: McpLogRow[] | null = null;
  let guard: "ok" | "absent" | "inconnu" = "inconnu";
  let work: "ok" | "absent" | "inconnu" = "inconnu";
  let mail: "ok" | "absent" | "inconnu" = "inconnu";
  if (admin) {
    try { must(await supabase.from("mcp_log").delete().lt("at", new Date(Date.now() - 60 * 864e5).toISOString()), "Le journal du connecteur"); } catch { /* au mieux : la table peut manquer (mise à jour 10) */ }
    const [logRes, guardRes, versionRes] = await Promise.all([
      supabase.from("mcp_log").select("id, at, tool, ok, detail").order("at", { ascending: false }).limit(30),
      supabase.rpc("oauth_guard_ready"),
      supabase.rpc("oauth_guard_version"), // mise à jour 11 : droits de travail du connecteur (chercher, analyser, classer, rédiger)
    ]);
    mcpLog = logRes.error ? null : ((logRes.data ?? []) as McpLogRow[]);
    guard = guardRes.error ? "absent" : guardRes.data === true ? "ok" : "absent";
    work = versionRes.error ? "absent" : Number(versionRes.data) >= 11 ? "ok" : "absent";
    mail = versionRes.error ? "absent" : Number(versionRes.data) >= 12 ? "ok" : "absent"; // mise à jour 12 : lecture de la boîte Gmail par le connecteur
  }

  const gmailIssue = profile.preferences.gmail_issue ?? null;
  const recapOn = !!profile.preferences.daily_recap && !!profile.preferences.recap_send_ok;

  return (
    <>
      <PageTitle title={t("Réglages")} />
      {flash && MSG[flash] && <p className="mb-6 rounded-xl bg-surface p-3 text-sm" role="status">{t(MSG[flash])}</p>}

      {admin && (
        <Section title={t("Administration")} id="administration">
          <p className="max-w-[62ch] text-muted">{t("Installation, test des IA, sources d'offres, comptes et usage : tout ce qui est réservé à l'admin est dans une page à part.")}</p>
          <Link className="btn btn-sm mt-3" href="/admin"><ShieldCheck size={15} aria-hidden /> {t("Ouvrir l'administration")}</Link>
        </Section>
      )}

      {admin && (
        <Section title="Connecteur Claude" id="claude">
          <ClaudeConnector url={`${siteUrl()}/api/mcp`} configured={allowedClientIds(process.env).length > 0} guard={guard} work={work} mail={mail} log={mcpLog} />
        </Section>
      )}

      <Section title={t("Gmail")} id="gmail">
        {gmail ? (
          <>
            <p>{gmailIssue ? t("Compte") : t("Connecté")} : <strong>{gmail.email}</strong></p>
            <p className="mt-1 text-sm text-muted">
              {t("Dernière lecture :")} {gmail.last_sync_at ? t(fmtDate(gmail.last_sync_at)) : t("jamais")}, {count ?? 0} {t("emails de recrutement rangés.")}
            </p>
            {gmailIssue && (
              <p className="mt-3 max-w-[62ch] rounded-xl border border-bad/40 bg-bad/10 p-3 text-sm" role="alert">
                <strong>{t("Google a coupé l'accès à ta boîte mail")}</strong> {t("(constaté le")} {t(fmtDate(gmailIssue.at))}{t(") : tes emails ne sont plus lus. Clique « Reconnecter Gmail » : quelques secondes, et tout ce qui est déjà rangé reste là.")}
              </p>
            )}
            <div className="mt-4 flex flex-wrap items-start gap-2">
              <SyncButton label={t("Lire mes emails maintenant")} />
              <GmailControls connected issue={!!gmailIssue} recap={recapOn} />
            </div>
            <RecapControls email={gmail.email} enabled={!!profile.preferences.daily_recap} sendOk={!!profile.preferences.recap_send_ok} last={profile.preferences.recap_last} />
          </>
        ) : (
          <>
            <p className="max-w-[62ch]">
              {t("L'app lit (sans en écrire ni en envoyer à d'autres) les emails liés à ta recherche : accusés de réception, refus, invitations à des entretiens. Elle met ton suivi à jour.")}
            </p>
            <div className="mt-4"><GmailControls connected={false} /></div>
          </>
        )}
        <p className="mt-4 max-w-[62ch] text-sm text-muted">
          {t("Chaque matin vers 7 h, l'app lit tes réponses de recruteurs dans Gmail pour mettre ton suivi à jour et calcule le score des meilleures offres. Elle ne cherche plus d'offres toute seule : l'onglet Recherche lit tes alertes e-mail et les sites d'offres quand tu le lances. Elle n'envoie aucune candidature sans toi.")}
        </p>
      </Section>

      {used !== null && !isOwner(user.email) && (
        <p className="mb-6 text-sm text-muted" role="note">
          {t("Actions IA utilisées aujourd'hui :")} <strong className="text-ink">{t(describeUsage(used, dailyBudget()).figure)}</strong>. {t(describeUsage(used, dailyBudget()).note)}
        </p>
      )}

      <Section title={t("Mes objectifs")}>
        <Prefs weeklyGoal={profile.preferences.weekly_goal ?? 5} />
        <p className="mt-4 max-w-[65ch] text-sm text-muted">
          {rich(t("La taille de ta liste du jour et la limite d'années d'expérience se règlent dans {1}."), [<Link key="search" href="/recherche" className="link">{t("Recherche")}</Link>])}
        </p>
      </Section>

      <Section title={t("Phrases refusées")}>
        <RefusedPhrases phrases={profile.preferences.refused_phrases ?? []} dismissed={profile.preferences.refused_dismissed ?? []} pickedUp={pickedUp} suggestions={suggestions} />
      </Section>

      <Section title={t("Analyser une offre en un clic")}>
        <Bookmarklet />
      </Section>

      <Section title={t("Langue")}>
        <p className="mb-3 max-w-[62ch] text-sm text-muted">{t("Langue de l'interface. Par défaut, celle de ton navigateur.")}</p>
        <LanguageSwitch signedIn />
      </Section>

      <Section title={t("Apparence")}>
        <ThemePicker />
      </Section>

      <Section title={t("Compte")}>
        <AccountCard email={user.email ?? ""} />
        <h3 className="heading mt-8">{t("Mes données")}</h3>
        <p className="mb-3 mt-1 max-w-[62ch] text-sm text-muted">{t("Tout t'appartient : télécharge une copie complète, ou supprime ton compte et tout ce qu'il contient.")}</p>
        <DataControls />
      </Section>
    </>
  );
}
