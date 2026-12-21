/**
 * Le vivier de Recommandées (voir lib/pool.ts) : le compter, le remplir quand il passe sous 50, lire la page des offres qu'on vient d'y ranger pour écarter celles dont l'annonce
 * ÉCRIT une violation de ses critères. Réservé à une personne propriétaire (OWNER_EMAILS) : les sources gratuites (Adzuna, Jooble) ont un quota partagé, et les amis gardent le
 * fonctionnement d'avant (« Préparer ma journée » cherche à la demande).
 * AUCUNE IA de Claude, aucun jeton de Claude ici : le code range des offres, rien ne les analyse. Les alertes e-mail passent par `readAlertMails` (IA gratuite, jamais Mistral).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { archiveOld } from "./reco-age-db";
import { getProfileById } from "./profile";
import { resolveCriteria, toSearchCriteria } from "./day";
import { storeSearchOffers } from "./sync";
import { computeLearning } from "./learning";
import { searchAll, hasSource } from "./sources";
import { MAX_PAGE } from "./sources/types";
import { readAlertMails } from "./mail-offers";
import { readOffer, type OfferRead } from "./fetch-offer";
import { checkable, checkTarget } from "./offer-check-read";
import { CHECK_BATCH, chunk } from "./offer-check";
import { rememberPosted } from "./posted-db";
import { isAdminEmail } from "./admin";
import { timeLeft } from "./budget";
import { must } from "./db-must";
import { HttpError } from "./supabase/server";
import { POOL_VERIFY_MAX, emptyReport, poolEffect, poolNeed, type PoolReport } from "./pool";

/** La personne est-elle propriétaire ? Lu avec la clé de service dans la tâche de nuit (qui n'a que l'identifiant) ; jamais d'erreur : en cas de doute, non. */
export async function isOwnerId(admin: SupabaseClient, userId: string): Promise<boolean> {
  try {
    const { data } = await admin.auth.admin.getUserById(userId);
    return isAdminEmail(data?.user?.email);
  } catch {
    return false;
  }
}

/** Offres « au chaud » : À trier (`new`), pas au-delà de la limite d'expérience (une offre `senior` n'est jamais choisie pour la liste du jour). */
export async function countPool(supabase: SupabaseClient, userId: string): Promise<number> {
  const { count, error } = await supabase.from("recommendations").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("status", "new").eq("senior", false);
  if (error) throw new HttpError(500, "Tes offres à trier n'ont pas pu être comptées : réessaie dans un instant.");
  return count ?? 0;
}

type Verified = { verified: number; gone: number; broke: number };

/**
 * Lit la page de ces offres (celles qu'on vient de ranger) et applique `poolEffect` : annonce retirée = Écartées, critère violé dans le texte = Masquées avec le pourquoi, annonce illisible
 * ou site qui refuse la lecture = rien (RÈGLE N° 2). Six pages à la fois, sans IA ; s'arrête avant la fin du temps imparti.
 */
export async function verifyPool(supabase: SupabaseClient, userId: string, ids: string[], opts: { maxYears: number | null; phrases: unknown; read?: (url: string) => Promise<OfferRead> }): Promise<Verified> {
  const readPage = opts.read ?? readOffer;
  const out: Verified = { verified: 0, gone: 0, broke: 0 };
  for (const part of chunk([...new Set(ids)].slice(0, POOL_VERIFY_MAX), CHECK_BATCH)) {
    if (timeLeft() < 15_000) break;
    const { data: rows, error } = await supabase.from("recommendations").select("id, url, title, status").eq("user_id", userId).eq("status", "new").in("id", part);
    if (error) break;
    await Promise.all((rows ?? []).map(async (r) => {
      const url = (r.url as string | null) ?? null;
      if (!url || !checkable(url)) return;
      const read = await readPage(checkTarget(url)).catch(() => null);
      if (!read || (!read.text && !read.gone)) return; // page illisible : on ne juge pas sans preuve
      out.verified++;
      if (read.posted) await rememberPosted(supabase, { id: r.id as string }, read.posted).catch(() => false);
      const effect = poolEffect({ verdict: read.gone ? "gone" : "online", status: r.status as string, title: (r.title as string | null) ?? "", text: read.text, maxYears: opts.maxYears, phrases: opts.phrases });
      if (!effect) return;
      // `.eq("status", "new")` : une offre tranchée ou analysée entre-temps n'est pas touchée
      must(await supabase.from("recommendations").update({ status: effect.status, reject_reason: effect.reject_reason }).eq("id", r.id as string).eq("user_id", userId).eq("status", "new"), "Tes offres");
      if (effect.hid === "gone") out.gone++; else out.broke++;
    }));
  }
  return out;
}

export type RefillOpts = {
  /** Lire d'abord les alertes e-mail rangées par la synchro (IA gratuite : seulement la tâche de nuit). */
  alerts?: boolean;
  /** Lire la page des offres rangées par les sites pour écarter celles qui violent un critère écrit. */
  verify?: boolean;
  /** Pages de résultats lues par les sources (1 à 5). */
  pages?: number;
  /** Requêtes aux sources par page. */
  maxRequests?: number;
  /** Lecture d'une page d'annonce (les tests y mettent une fausse lecture ; par défaut `readOffer`). */
  read?: (url: string) => Promise<OfferRead>;
};

/**
 * Remplit le vivier jusqu'à `POOL_TARGET` quand il est sous `POOL_MIN` ; sans effet sinon. Dans l'ordre : alertes e-mail (si demandé), puis les sources d'offres avec les critères de la personne
 * (`resolveCriteria` : postes saisis, sinon ce qu'elle a postulé, puis son profil), puis la lecture des pages. Ne supprime rien, n'analyse rien. Une étape qui échoue est notée et laisse les autres.
 */
export async function refillPool(supabase: SupabaseClient, userId: string, opts: RefillOpts = {}): Promise<PoolReport> {
  const r = emptyReport();
  await archiveOld(supabase, userId); // les offres de plus de 3 semaines quittent À trier : elles ne comptent plus
  r.before = r.after = await countPool(supabase, userId);
  let missing = poolNeed(r.before);
  if (!missing) return { ...r, skipped: "assez d'offres au chaud" };
  const profile = await getProfileById(supabase, userId);
  const notes: string[] = [];
  const ids: string[] = [];
  let maxYears: number | null = profile.preferences?.max_years ?? null;

  if (opts.alerts) {
    try {
      const m = await readAlertMails(supabase, userId, { want: missing });
      r.fromAlerts = m.fresh;
      missing -= m.fresh;
      if (m.stopped === "ia") notes.push("l'IA gratuite est saturée : il reste des alertes e-mail à lire");
      else if (m.stopped === "quota") notes.push("limite d'actions du jour atteinte : le reste des alertes sera lu demain");
      else if (m.stopped === "gmail") notes.push("Gmail n'a pas répondu : les alertes seront relues");
    } catch (e) {
      notes.push(e instanceof HttpError && e.status < 500 ? e.message : "les alertes e-mail n'ont pas pu être lues");
    }
  }

  if (missing > 0) {
    if (!hasSource()) notes.push("aucune source d'offres n'est branchée");
    else {
      const crit = await resolveCriteria(supabase, userId, profile);
      maxYears = crit.maxYears ?? maxYears;
      if (!crit.roles.length) notes.push("aucun poste à chercher (ni saisi, ni dans ton profil)");
      else {
        const learning = await computeLearning(supabase, userId);
        const sc = toSearchCriteria(crit);
        const pages = Math.min(MAX_PAGE, Math.max(1, Math.round(opts.pages ?? 1) || 1));
        for (let page = 1; page <= pages && missing > 0; page++) {
          if (timeLeft() < 20_000) { notes.push("temps épuisé : la recherche reprendra au prochain passage"); break; }
          try {
            const found = await searchAll({ ...sc, page }, { maxRequests: opts.maxRequests ?? 6 });
            const st = { read: 0, far: 0, low: 0, asked: 0, senior: 0, known: 0, fresh: 0 } as Parameters<typeof storeSearchOffers>[6] & object;
            const fresh = await storeSearchOffers(supabase, userId, profile, learning, found.offers, sc, st);
            r.fromSites += fresh;
            missing -= fresh;
            ids.push(...(st.ids ?? []));
            if (found.read === 0) break; // plus rien à lire sur les pages suivantes
          } catch (e) {
            notes.push(e instanceof Error && e.message ? e.message : "la recherche sur les sites a échoué");
            break;
          }
        }
      }
    }
  }

  if (opts.verify && ids.length) {
    try {
      const v = await verifyPool(supabase, userId, ids, { maxYears, phrases: profile.preferences?.refused_phrases, read: opts.read });
      r.verified = v.verified; r.gone = v.gone; r.broke = v.broke;
    } catch {
      notes.push("la lecture des annonces s'est arrêtée avant la fin");
    }
  }

  r.added = r.fromAlerts + r.fromSites;
  r.after = await countPool(supabase, userId).catch(() => r.before + r.added - r.gone - r.broke);
  if (notes.length) r.note = notes.join(" ; ");
  return r;
}
