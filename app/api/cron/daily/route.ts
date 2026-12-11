import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { syncGmail, autoPrepare, refitStock } from "@/lib/sync";
import { sendDailyRecap } from "@/lib/recap";
import { prepareDayAuto } from "@/lib/day";
import { HttpError } from "@/lib/supabase/server";
import { Deadline, withDeadline } from "@/lib/budget";
import { mergeDuplicateApplications } from "@/lib/offer-ops";
import { healLines } from "@/lib/line-fill-db";

export const maxDuration = 300;

const BUDGET_MS = 270_000;   // on s'arrête avant la limite de la fonction (300 s) ; les comptes restants passent en premier demain
const MIN_SHARE_MS = 90_000; // temps minimal accordé à un compte
const RECAP_MS = 15_000;     // réservé à l'envoi du récap, quoi qu'il arrive aux étapes précédentes

/**
 * Tâche quotidienne (Vercel Cron, voir vercel.json) : pour chaque utilisateur,
 * remet de l'ordre, lit les réponses de recruteurs dans Gmail (suivi des candidatures : aucune offre n'est tirée des alertes), prépare la liste du jour et les meilleures offres et, si l'utilisateur l'a activé, lui envoie son récap par email.
 * **Ne cherche plus d'offres** (11 décembre 2026, Juliana : « le ménage et la synchro Gmail restent ; ce qui alimentait Recommandées se déplace dans Recherche ») : les recherches enregistrées et les alertes e-mail se lancent depuis l'onglet Recherche, à la demande.
 * Équitable : les comptes les moins récemment traités passent d'abord, chacun a sa part de temps, et l'IA n'est plus sollicitée dès qu'elle est saturée.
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
  let aiDown = false; // quota ou saturation de l'IA : inutile d'insister pour les comptes suivants
  const step = <T,>(f: () => Promise<T>) =>
    f().catch((e: unknown) => {
      if (e instanceof HttpError && (e.status === 429 || e.status === 503)) aiDown = true;
      return { error: e instanceof Error ? e.message : "erreur" };
    });
  let done = 0;

  const list = users ?? [];
  for (const { user_id } of list) {
    if (all.left() < MIN_SHARE_MS) { report._skipped = list.length - done; break; }
    // Marqué dès le début : si ce passage est coupé, le compte ne repasse pas en tête demain en bloquant tous les autres
    await admin.from("profiles").update({ cron_at: new Date().toISOString() }).eq("user_id", user_id); // sans effet si la colonne n'existe pas encore
    // Part de ce compte : le temps restant partagé entre les comptes restants, avec un minimum
    const mine = all.slice(Math.max(MIN_SHARE_MS, all.left() / (list.length - done)));
    const sync = mine.minus(RECAP_MS);
    try {
      // Chaque étape est indépendante : un échec (ex. Gmail expiré) n'empêche ni la recherche ni le récap
      await step(() => mergeDuplicateApplications(admin, user_id)); // lignes en double dans Suivi (même offre)
      await step(() => healLines(admin, user_id)); // lignes analysées restées « Annonce à analyser » / « Entreprise ? »
      await step(() => refitStock(admin, user_id)); // le profil a pu changer depuis hier : le tri « adapté à mon profil » se remet à jour
      const gmail = aiDown ? { skipped: "IA indisponible" } : await step(() => withDeadline(sync.slice(sync.left() * 0.55), () => syncGmail(admin, user_id)));
      if (typeof gmail === "object" && "stopped" in gmail && gmail.stopped === "ia") aiDown = true;
      const day = await step(() => withDeadline(sync, () => prepareDayAuto(admin, user_id))); // liste du jour prête (sans IA) pour qui a validé ses critères
      const prep = aiDown ? { skipped: "IA indisponible" } : await step(() => withDeadline(sync, async () => {
        const r = await autoPrepare(admin, user_id);
        if (r.stopped && r.stopped !== "temps") aiDown = true; // « temps » ne concerne que ce compte
        return r;
      }));
      const recap = await step(() => withDeadline(mine, () => sendDailyRecap(admin, user_id)));
      report[user_id] = { gmail, day, prep, recap };
    } catch (e) {
      report[user_id] = { error: e instanceof Error ? e.message : "erreur" };
    }
    done++;
  }
  return NextResponse.json(report);
}
