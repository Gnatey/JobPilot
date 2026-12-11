import * as cheerio from "cheerio";
import type { SupabaseClient } from "@supabase/supabase-js";
import { gmailAccessToken } from "./gmail-token";
import { extractAlertOffers } from "./ai";
import { quickScore } from "./quick-score";
import { fitCheck, fitStored } from "./fit";
import { criteriaRoles } from "./fit-stock";
import { computeLearning } from "./learning";
import { getProfileById } from "./profile";
import { dedupeKey } from "./dedupe-key";
import { detectSource, normalizeJobUrl, httpUrlOrNull } from "./fetch-offer";
import { HttpError } from "./supabase/server";
import { timeLeft } from "./budget";
import { must } from "./db-must";

/**
 * Lecture des alertes emploi de Gmail, DEPUIS L'ONGLET RECHERCHE (décision de Juliana, 2 puis 11 décembre 2026 : « la récupération des offres sera mise dans Recherche »).
 * La synchro (`syncGmail`) se contente de RANGER un e-mail d'alerte (table `emails`, catégorie « alerte_offres », sans IA) ; c'est ici, à la demande, qu'il est lu :
 * corps du message, offres extraites par l'IA, rangées dans Recommandées comme celles des sites (À trier, ou Masquées si elles ne sont pas pour la personne).
 * Un e-mail lu passe en catégorie « autre » (mémorisé sans rapport : ni l'accueil, ni les compteurs ne le montrent plus, et il n'est jamais relu). Une lecture
 * ratée (IA saturée, quota) le laisse tel quel : il sera relu au prochain passage.
 */

/** Alertes lues : celles des 14 derniers jours (au-delà, Recommandées les rangerait aussitôt en Masquées, trop anciennes). */
export const ALERT_DAYS = 14;
/** Au plus tant d'e-mails d'alerte par passage (un appel d'IA chacun). */
export const MAX_MAILS = 12;
/** Temps minimal pour lire un e-mail et l'extraire : en dessous, on s'arrête proprement. */
const MIN_MS = 25_000;

type Part = { mimeType?: string; body?: { data?: string }; parts?: Part[] };
function findPart(p: Part, mime: string): string | null {
  if (p.mimeType === mime && p.body?.data) return Buffer.from(p.body.data, "base64url").toString("utf8");
  for (const c of p.parts ?? []) {
    const r = findPart(c, mime);
    if (r) return r;
  }
  return null;
}

/** Texte d'un message Gmail (format « full ») : le HTML nettoyé, avec l'adresse de chaque lien écrite entre crochets, sinon le texte brut. */
export function bodyText(payload: Part): string {
  const html = findPart(payload, "text/html");
  if (html) {
    const $ = cheerio.load(html);
    $("style, script").remove();
    $("a").each((_, a) => {
      const href = $(a).attr("href");
      if (href?.startsWith("http")) $(a).append(` [${href}] `);
    });
    return $("body").text().replace(/\s{2,}/g, " ").trim();
  }
  return findPart(payload, "text/plain") ?? "";
}

async function fetchBody(token: string, id: string): Promise<string> {
  const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=full`, { headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 404) return ""; // supprimé de Gmail : rien à lire
  if (!r.ok) throw new HttpError(502, `Gmail : lecture impossible (${r.status})`);
  const j = (await r.json()) as { payload: Part };
  return bodyText(j.payload);
}

/** « LinkedIn Job Alerts <jobalerts-noreply@linkedin.com> » donne « LinkedIn Job Alerts ». */
export const senderName = (from: string) => from.replace(/<.*>/, "").replace(/["']/g, "").trim() || from;

const aiBusy = (e: unknown) => e instanceof HttpError && (e.status === 429 || e.status === 503);

export type MailRead = {
  /** e-mails d'alerte lus (marqués, jamais relus) */
  mails: number;
  /** offres lues dans ces e-mails */
  offers: number;
  /** nouvelles offres rangées dans À trier */
  fresh: number;
  /** e-mails d'alerte qu'il reste à lire */
  left: number;
  /** ce qui a arrêté la lecture : l'IA ne répond plus, le quota du jour, le temps, Gmail qui ne répond pas */
  stopped?: "ia" | "quota" | "temps" | "gmail";
  skipped?: string;
};

/**
 * Lit les alertes e-mail les plus récentes jusqu'à avoir `want` nouvelles offres (ou plus d'alertes, ou plus de temps, ou plus d'IA).
 * `spend` : décompte d'une action d'IA du quota de la personne, à chaque e-mail lu.
 */
export async function readAlertMails(supabase: SupabaseClient, userId: string, opts: { want: number; spend?: () => Promise<void> }): Promise<MailRead> {
  const { data: acc } = await supabase.from("gmail_accounts").select("*").eq("user_id", userId).maybeSingle();
  if (!acc) return { mails: 0, offers: 0, fresh: 0, left: 0, skipped: "gmail non connecté" };
  const since = new Date(Date.now() - ALERT_DAYS * 864e5).toISOString();
  const { data: queue } = await supabase.from("emails").select("gmail_id, from_addr, subject, received_at")
    .eq("user_id", userId).eq("category", "alerte_offres").gte("received_at", since).order("received_at", { ascending: false }).limit(100);
  const out: MailRead = { mails: 0, offers: 0, fresh: 0, left: queue?.length ?? 0 };
  if (!queue?.length) return out;

  const token = await gmailAccessToken(supabase, userId, acc.refresh_token);
  const [profile, learning] = await Promise.all([getProfileById(supabase, userId), computeLearning(supabase, userId)]);
  const want = Math.max(1, Math.round(opts.want) || 1);
  let tried = 0;
  for (const m of queue) {
    if (out.fresh >= want || tried >= MAX_MAILS) break;
    if (timeLeft() < MIN_MS) { out.stopped = "temps"; break; }
    tried++;
    try { if (opts.spend) await opts.spend(); } catch (e) {
      if (e instanceof HttpError && e.status === 429) { out.stopped = "quota"; break; }
      throw e;
    }
    const from = (m.from_addr as string | null) ?? "", subject = (m.subject as string | null) ?? "";
    let body = "";
    try { body = await fetchBody(token, m.gmail_id as string); } catch { out.stopped = "gmail"; break; } // Gmail ne répond pas : rien n'est marqué, tout sera relu
    let found: Awaited<ReturnType<typeof extractAlertOffers>> = [];
    try {
      found = body ? await extractAlertOffers(from, subject, body) : [];
    } catch (e) {
      if (aiBusy(e)) { out.stopped = "ia"; break; } // pas lu : relu au prochain passage
      if (e instanceof HttpError && e.status === 504) { out.stopped = "temps"; break; }
      // texte que l'IA ne sait pas lire : marqué quand même, sinon il reprendrait la place des autres à chaque passage
    }
    const rows = found.map((o) => {
      const q = quickScore(profile, o.title, `${o.snippet} ${o.location}`, learning, o.company);
      const url = httpUrlOrNull(o.url) ? normalizeJobUrl(o.url) : "";
      // Une alerte contient de tout (stages, alternances, métiers voisins) : ce qui n'est pas pour toi est rangé dans « Masquées », pas dans À trier
      const fit = fitCheck(profile, { title: o.title, text: `${o.snippet} ${o.location}` }, { roles: criteriaRoles(profile) });
      return {
        status: fit.ok ? "new" : "filtered", reject_reason: fit.ok ? null : fitStored(fit),
        user_id: userId, origin: "email", source: detectSource(url) === "Site entreprise" ? senderName(from) : detectSource(url),
        dedupe_key: dedupeKey(url, o.title, o.company), title: o.title, company: o.company, location: o.location,
        url: url || null, snippet: (o.snippet ?? "").slice(0, 280), quick_score: q.score, matched: q.matched, senior: q.senior, email_id: m.gmail_id, received_at: m.received_at,
      };
    });
    if (rows.length) {
      const { data, error } = await supabase.from("recommendations").upsert(rows, { onConflict: "user_id,dedupe_key", ignoreDuplicates: true }).select("id, status");
      if (error) break; // offres non rangées : l'e-mail reste à lire
      out.fresh += (data ?? []).filter((d) => d.status === "new").length;
      out.offers += rows.length;
    }
    must(await supabase.from("emails").update({ category: "autre" }).eq("user_id", userId).eq("gmail_id", m.gmail_id as string), "Tes alertes e-mail");
    out.mails++;
    out.left--;
  }
  return out;
}
