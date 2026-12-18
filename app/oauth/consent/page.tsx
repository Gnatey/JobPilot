import { redirect } from "next/navigation";
import { Logo } from "@/components/nav";
import { OauthConsent, OauthRefused } from "@/components/oauth-consent";
import { decisionTarget, judgeConsent, validAuthorizationId, type ConsentDetails } from "@/lib/oauth-consent";
import { getUser, supabaseServer } from "@/lib/supabase/server";

export const metadata = { title: "Autoriser Claude", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/**
 * Page de consentement du connecteur Claude : Supabase y envoie la personne avec `?authorization_id=…` (Authentication › OAuth Server › Authorization Path = /oauth/consent).
 * Non connectée, elle est renvoyée vers la connexion par proxy.ts, qui garde le retour ici. Les gardes (client enregistré, retour chez Claude, propriétaire) sont
 * dans lib/oauth-consent.ts et refaites par /api/oauth/decision.
 */
export default async function Consent({ searchParams }: { searchParams: Promise<{ authorization_id?: string }> }) {
  const sp = await searchParams;
  const user = await getUser();
  if (!user) redirect("/login");
  const shell = (child: React.ReactNode) => (
    <div className="grid min-h-dvh place-items-center px-5 py-10"><div><Logo /><div className="mt-8">{child}</div></div></div>
  );
  const id = sp.authorization_id;
  if (!validAuthorizationId(id)) return shell(<OauthRefused message="Demande d'autorisation manquante ou illisible : relance la connexion depuis Claude." />);

  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(id);
  if (error || !data) return shell(<OauthRefused message="Cette demande n'existe plus ou a expiré : relance la connexion depuis Claude." />);
  if (!("authorization_id" in data)) {
    // Déjà autorisé : retour direct chez Claude, seulement si l'adresse est la bonne
    const back = decisionTarget(data.redirect_url);
    return back ? redirect(back) : shell(<OauthRefused message="Adresse de retour inattendue : refusée." />);
  }
  const view = judgeConsent(data as unknown as ConsentDetails);
  if (view.kind === "refuse") return shell(<OauthRefused message={view.message} authorizationId={view.authorizationId} />);
  return shell(<OauthConsent authorizationId={view.authorizationId} clientName={view.clientName} callbackHost={view.callbackHost} scopes={view.scopes} />);
}
