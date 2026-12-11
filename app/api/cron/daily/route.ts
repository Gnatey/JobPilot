import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { refitStock } from "@/lib/sync";
import { sendDailyRecap } from "@/lib/recap";
import { Deadline, withDeadline } from "@/lib/budget";
import { mergeDuplicateApplications } from "@/lib/offer-ops";
import { healLines } from "@/lib/line-fill-db";

export const maxDuration = 300;

const BUDGET_MS = 270_000;   // on s'arrête avant la limite de la fonction (300 s) ; les comptes restants passent en premier demain
const MIN_SHARE_MS = 30_000; // temps minimal accordé à un compte

/**
 * Tâche quotidienne (Vercel Cron, voir vercel.json) : pour chaque utilisateur, remet de l'ordre SANS IA (doublons du suivi, lignes à compléter, tri « adapté à mon profil »)
 * puis, si l'utilisateur l'a activé, lui envoie son récap par email.
 * **Depuis le 11 décembre 2026 (décision de Juliana : « la mise à jour du suivi et la récupération des offres seront mises dans Recherche »), elle ne lit plus Gmail,
 * ne relance plus les recherches et n'analyse plus d'offre** : tout cela se lance à la demande depuis l'onglet Recherche (lecture des réponses de recruteurs pour le Suivi,
 * lecture des alertes e-mail, sites d'offres), avec le nombre voulu par la personne, et ne consomme l'IA gratuite que quand elle le demande.
 * Équitable : les comptes les moins récemment traités passent d'abord et chacun a sa part de temps.
 * Un compte dont le passage est trop long est interrompu proprement (ce qui est lu est gardé) ; il est marqué comme traité dès le début pour ne pas bloquer les autres le lendemain.
 * Utilise la clé service_role : uniquement côté serveur, protégée par CRON_SECRET.
 */
export async function GET(req: NextRequest) {
  if (!process.env.CRON_SECRET || req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }
  const all = Deadline.in(BUDGET_MS);
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  // cron_at : date du dernier passage (colonne ajoutée par la mise à jour 4 ; sans elle, ordre de la base)
  let { data: users, error } = await admin.from("profiles").select("user_id").order("cron_at", { ascending: true, nullsFirst: true });
  if (error) ({ data: users } = await admin.from("profiles").select("user_id"));

  const report: Record<string, unknown> = {};
  const step = <T,>(f: () => Promise<T>) => f().catch((e: unknown) => ({ error: e instanceof Error ? e.message : "erreur" }));
  let done = 0;

  const list = users ?? [];
  for (const { user_id } of list) {
    if (all.left() < MIN_SHARE_MS) { report._skipped = list.length - done; break; }
    // Marqué dès le début : si ce passage est coupé, le compte ne repasse pas en tête demain en bloquant tous les autres
    await admin.from("profiles").update({ cron_at: new Date().toISOString() }).eq("user_id", user_id); // sans effet si la colonne n'existe pas encore
    // Part de ce compte : le temps restant partagé entre les comptes restants, avec un minimum
    const mine = all.slice(Math.max(MIN_SHARE_MS, all.left() / (list.length - done)));
    try {
      // Chaque étape est indépendante : un échec n'empêche ni les autres ni le récap
      await step(() => mergeDuplicateApplications(admin, user_id)); // lignes en double dans Suivi (même offre)
      await step(() => healLines(admin, user_id)); // lignes analysées restées « Annonce à analyser » / « Entreprise ? »
      await step(() => refitStock(admin, user_id)); // le profil a pu changer depuis hier : le tri « adapté à mon profil » se remet à jour
      const recap = await step(() => withDeadline(mine, () => sendDailyRecap(admin, user_id)));
      report[user_id] = { recap };
    } catch (e) {
      report[user_id] = { error: e instanceof Error ? e.message : "erreur" };
    }
    done++;
  }
  return NextResponse.json(report);
}
