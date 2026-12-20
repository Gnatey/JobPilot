import { hasPostedColumn } from "./posted-db";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchMeta, gmailEmail, listJobEmails } from "./gmail";
import { gmailAccessToken } from "./gmail-token";
import { isOwnMail, matchApplication, nextStatus } from "./email-match";
import { withClient } from "./client-col-db";
import { analyzeOffer, classifyEmails, extractOffer, generateCv } from "./ai";
import { criteriaRoles, ensureFit } from "./fit-stock";
import { archiveOld } from "./reco-age-db";
import { computeLearning } from "./learning";
import { getProfileById, patchPreferences } from "./profile";
import { searchAll, hasSource, externalId, type SearchCriteria, type JobOffer } from "./sources";
import type { Profile } from "./types";
import type { Learning } from "./learning";
import { HttpError } from "./supabase/server";
import { timeLeft } from "./budget";
import { fetchAll } from "./paged";
import { readOffer } from "./fetch-offer";
import { recoText } from "./reco-text";
import { markRecoGone } from "./offer-ops";
import { planStore, type StoreStats } from "./search-store";
import { applyEmail } from "./email-apply";
import { prioritize } from "./mail-priority";
import { fetchMailText } from "./mail-body";
import { CHECKED_CATEGORIES, headOf, verifyCategory } from "./mail-text";
import { must } from "./db-must";

/* ---------- 1. Gmail : statuts des candidatures ----------
 * La synchro NE LIT PLUS les offres des alertes emploi (décision de Juliana, 2 décembre : cette lecture passera dans l'onglet Recherche).
 * Elle range les e-mails de recruteurs et fait avancer les candidatures ; un e-mail d'alerte est seulement rangé (sans IA, sans offre extraite). */

/** Identifiants lus dans Gmail (sans contenu, 100 par page), e-mails lus par passage, e-mails envoyés à l'IA en un paquet.
 *  Paquet de 12 : à 40, la demande dépassait la limite de débit du palier gratuit de Groq (8 000 jetons par minute) et tombait chez Gemini, déjà saturé. */
const LIST_MAX = 600, READ_MAX = 120, CLASSIFY_BATCH = 12;
/** En-têtes (expéditeur, objet, extrait : pas de contenu) lus par passage pour choisir QUOI envoyer à l'IA, par paquets de 50 requêtes en parallèle (paquet 49). */
const META_MAX = 300, META_CHUNK = 50;
/** E-mails dont on relit le début du VRAI message par passage (une requête Gmail chacun, sans IA) ; partie lue pour le contrôle, partie gardée pour l'affichage. */
const BODY_MAX = 40, BODY_CHECK_CHARS = 3000, BODY_KEEP_CHARS = 800;

async function fetchMetas(token: string, ids: { id: string }[]) {
  const out: NonNullable<Awaited<ReturnType<typeof fetchMeta>>>[] = [];
  for (let i = 0; i < ids.length; i += META_CHUNK) {
    const part = await Promise.all(ids.slice(i, i + META_CHUNK).map((m) => fetchMeta(token, m.id)));
    for (const m of part) if (m) out.push(m);
  }
  return out;
}

export async function syncGmail(supabase: SupabaseClient, userId: string) {
  const { data: acc } = await supabase.from("gmail_accounts").select("*").eq("user_id", userId).maybeSingle();
  if (!acc) return { skipped: "gmail non connecté" };
  const profile = await getProfileById(supabase, userId);
  const token = await gmailAccessToken(supabase, userId, acc.refresh_token);
  // L'accès fonctionne (de nouveau) : l'avertissement « Reconnecter Gmail » n'a plus lieu d'être
  if (profile.preferences?.gmail_issue) await patchPreferences(supabase, userId, { gmail_issue: undefined }).catch(() => {});
  // Fenêtre : au moins 30 jours, toujours. Ce qui reste à lire se décide sur les e-mails déjà rangés (plus bas), pas sur la date de dernière synchro :
  // avant, chaque synchro réduisait la fenêtre à 2 jours, et une réponse manquée (paquet coupé, IA saturée) sortait de la fenêtre pour de bon.
  const since = Math.max(30, acc.last_sync_at ? Math.ceil((Date.now() - new Date(acc.last_sync_at).getTime()) / 864e5) + 1 : 0);
  const listed = await listJobEmails(token, Math.min(since, 180), LIST_MAX);

  // Les e-mails déjà rangés sont retirés AVANT de couper à READ_MAX : avant, la synchro ne regardait que les 150 plus récents (souvent des alertes),
  // en lisait 120, puis avançait sa date : une réponse de recruteur plus ancienne n'était jamais lue (reproduit par tests/sync-suivi.test.ts).
  const knownSet = new Set<string>();
  for (let i = 0; i < listed.length; i += 100) {
    const { data: known } = await supabase.from("emails").select("gmail_id").eq("user_id", userId).in("gmail_id", listed.slice(i, i + 100).map((m) => m.id));
    for (const k of known ?? []) knownSet.add(k.gmail_id);
  }
  const unread = listed.filter((m) => !knownSet.has(m.id));
  // Les IA gratuites ne classent que quelques e-mails par passage (Groq : 8 000 jetons par minute ; Gemini : quota du jour) : l'ORDRE décide de ce qui est lu
  // aujourd'hui. Avant, du plus récent au plus ancien, alertes comprises : une réponse de recruteur pouvait attendre derrière des dizaines d'alertes
  // (14 décembre : « 36 e-mails lus, 0 mis à jour », deux fois de suite, la veille d'un entretien). Maintenant on lit d'abord les en-têtes (sans IA),
  // puis ce qui cite une entreprise de Suivi, puis ce qui ressemble à une réponse, puis le reste (lib/mail-priority.ts). Rien n'est écarté.
  const peek = unread.slice(0, META_MAX);
  const fetched = await fetchMetas(token, peek);

  // Mes propres messages (envoyés, brouillons, écrits depuis mon adresse) ne sont jamais des réponses de recruteurs : rangés sans IA, sans toucher au suivi
  const own = (acc.email || (await gmailEmail(token).catch(() => null)) || "").toLowerCase();
  const others = fetched.filter((m) => !isOwnMail(m, own));
  const mine = fetched.filter((m) => isOwnMail(m, own));

  const appCols = await withClient(supabase, "id, company, title, status, applied_at");
  type AppRow = { id: string; company: string; title: string; status: string; applied_at: string | null; client?: string | null };
  const { data: apps } = await fetchAll((a, b) => supabase.from("applications").select(appCols).eq("user_id", userId).order("id").range(a, b) as unknown as PromiseLike<{ data: AppRow[] | null; error?: { message?: string } | null }>);
  const companies = [...new Set((apps ?? []).map((a) => a.company).filter(Boolean))]; // chaque entreprise une fois : la liste part avec chaque paquet d'e-mails
  const metas = prioritize(others, apps ?? []).slice(0, READ_MAX);

  // Il reste des e-mails à lire après ce passage : la date de dernière synchro n'avance pas, le prochain passage reprend là
  let partial = unread.length > peek.length || others.length > metas.length, stopped: "ia" | undefined, read = 0;
  if (mine.length) {
    const { error } = await supabase.from("emails").upsert(
      mine.map((m) => ({ user_id: userId, gmail_id: m.id, thread_id: m.threadId, from_addr: m.from, subject: m.subject, snippet: m.snippet, received_at: m.date, category: "autre", application_id: null })),
      { onConflict: "user_id,gmail_id" }
    );
    if (error) partial = true; // pas rangés : la date de synchro n'avance pas, ils seront relus
  }

  // Étapes courtes et reprenables : si le temps ou l'IA manque, on garde ce qui est lu, on le dit (`partial`) et la synchro suivante reprend là
  // (les emails déjà rangés sont ignorés, la date de dernière synchro n'avance pas tant que tout n'est pas lu).
  let classified: Awaited<ReturnType<typeof classifyEmails>> = [];
  for (let i = 0; i < metas.length; i += CLASSIFY_BATCH) {
    if (timeLeft() < 25_000) { partial = true; break; }
    const part = metas.slice(i, i + CLASSIFY_BATCH);
    const batch = part.map((m) => ({ id: m.id, from: m.from, subject: m.subject, snippet: m.snippet.slice(0, 300) }));
    try {
      classified = classified.concat(await classifyEmails(batch, companies));
      read += part.length;
    } catch (e) {
      if (!read) throw e; // rien de lu : l'erreur remonte telle quelle
      partial = true;
      if (aiBusy(e)) stopped = "ia";
      break;
    }
  }

  const byId = new Map(metas.map((m) => [m.id, m]));
  const ordered = classified
    .filter((c) => c.is_job_related)
    .sort((a, b) => (byId.get(a.id)?.date ?? "").localeCompare(byId.get(b.id)?.date ?? ""));

  // Un e-mail que l'IA a jugé sans rapport avec la recherche d'emploi est mémorisé SANS son contenu (identifiant et date seulement, catégorie « autre ») :
  // sans cela il restait « non lu » pour toujours, était reclassé à chaque synchro (IA dépensée pour rien) et prenait la place des vraies réponses.
  const noise = classified.filter((c) => !c.is_job_related && byId.has(c.id));
  if (noise.length) {
    const { error } = await supabase.from("emails").upsert(
      noise.map((c) => { const m = byId.get(c.id)!; return { user_id: userId, gmail_id: m.id, thread_id: m.threadId, received_at: m.date, category: "autre", application_id: null }; }),
      { onConflict: "user_id,gmail_id" }
    );
    if (error) partial = true;
  }

  // Relecture sur le TEXTE, sans IA (18 décembre 2026 : deux refus passés en « Entretien »). L'IA ne voit que l'extrait de Gmail (environ 200 signes),
  // coupé en pleine phrase (« … décidé d'avancer dans le »), et la phrase qui dit le refus (« … avec d'autres candidats ») était au-delà. Pour les
  // catégories qui font bouger une carte (entretien, test, offre) ou qui ratent un refus (accusé de réception), le début du vrai message est lu et une
  // formulation de refus l'emporte (lib/mail-text.ts). Gmail qui ne répond pas : le contrôle se fait sur l'objet et l'extrait. Le début lu remplace l'extrait
  // rangé (800 signes au plus : le dossier d'une offre montrait des phrases coupées).
  let bodyReads = 0;
  for (const c of ordered) {
    const m = byId.get(c.id);
    if (!m || !CHECKED_CATEGORIES.includes(c.category)) continue;
    let text = `${m.subject}\n${m.snippet}`;
    if (bodyReads < BODY_MAX && timeLeft() > 15_000) {
      bodyReads++;
      try {
        const body = await fetchMailText(token, m.id);
        if (body.trim()) { text = `${m.subject}\n${body.slice(0, BODY_CHECK_CHARS)}`; m.snippet = headOf(body, BODY_KEEP_CHARS); }
      } catch { /* Gmail ne répond pas : l'objet et l'extrait suffisent à ce contrôle */ }
    }
    c.category = verifyCategory(c.category, text).category;
  }

  let stored = 0, updated = 0;
  for (const c of ordered) {
    const m = byId.get(c.id);
    if (!m) continue;
    // Candidature visée : même entreprise (mots entiers) ET, selon les cas, intitulé du poste reconnu. Au moindre doute : aucune.
    const app = c.category !== "alerte_offres"
      ? matchApplication(apps ?? [], { company: c.company || "", subject: m.subject, snippet: m.snippet, jobTitle: c.job_title, category: c.category })?.app
      : undefined;
    const store = async () => {
      const r = await applyEmail(supabase, userId, m, c.category, undefined);
      if (r.ok) stored++;
      else partial = true; // non rangé : relu à la prochaine synchro
      return r.ok;
    };

    // Alerte emploi : aucune offre n'en est tirée ici (cette lecture passera dans l'onglet Recherche). L'e-mail est seulement rangé, sans appel d'IA,
    // pour ne pas être relu ni reclassé à chaque synchro ; il reste lisible dans la table `emails` (catégorie « alerte_offres »).
    if (c.category === "alerte_offres") {
      await store();
      continue;
    }

    // Candidature d'abord, e-mail ensuite : si l'une des deux écritures échoue, l'e-mail est relu à la prochaine synchro (lib/email-apply.ts)
    const r = await applyEmail(supabase, userId, m, c.category, app);
    if (!r.ok) { partial = true; continue; }
    stored++;
    if (r.moved) updated++;
  }

  if (!partial) await supabase.from("gmail_accounts").update({ last_sync_at: new Date().toISOString() }).eq("user_id", userId);
  // E-mails encore à lire (indicatif) : ceux que ce passage n'a ni rangés comme miens, ni classés
  const left = Math.max(0, unread.length - mine.length - stored - noise.length);
  return { scanned: read, stored, updated, left, ...(partial ? { partial: true } : {}), ...(stopped ? { stopped } : {}) };
}

/** Quota atteint ou IA saturée : inutile d'insister auprès de l'IA pour la suite. */
const aiBusy = (e: unknown) => e instanceof HttpError && (e.status === 429 || e.status === 503);

/* ---------- 2. Recherches sauvegardées → recommandations ---------- */

export async function runSavedSearches(supabase: SupabaseClient, userId: string) {
  const { data: searches } = await supabase.from("searches").select("*").eq("user_id", userId).eq("auto", true);
  if (!searches?.length || !hasSource()) return { added: 0 };
  const [profile, learning] = await Promise.all([getProfileById(supabase, userId), computeLearning(supabase, userId)]);
  let added = 0, failed = 0, partial = false;
  for (const s of searches.slice(0, 6)) {
    if (timeLeft() < 20_000) { partial = true; break; }
    // Tâche du matin : peu de requêtes par recherche (les sources gratuites ont un quota quotidien partagé)
    const sc = s.criteria as SearchCriteria;
    const found = await searchAll({ ...sc, publishedWithin: "3" }, { maxRequests: 6 }).catch(() => null);
    if (!found) { failed++; continue; }
    added += await storeSearchOffers(supabase, userId, profile, learning, found.offers, sc);
  }
  return { added, ...(failed ? { failed } : {}), ...(partial ? { partial: true } : {}) };
}

/**
 * Range les offres trouvées par une recherche dans les recommandations (les déjà connues sont ignorées).
 * Ce qui n'est pas pour la personne (stage non demandé, métier éloigné) est rangé en « Masquées » au lieu de À trier.
 * Renvoie le nombre de nouvelles offres visibles dans À trier.
 */
export async function storeSearchOffers(supabase: SupabaseClient, userId: string, profile: Profile, learning: Learning, offers: JobOffer[], sc: SearchCriteria, stats?: StoreStats): Promise<number> {
  const withPosted = await hasPostedColumn(supabase); // date de publication du site, rangée à part quand la base est à jour (mise à jour 7)
  // Le tri (éloignée, sous le seuil, demandée par son titre) est dans lib/search-store.ts, testé sans base
  const plan = planStore({ userId, profile, learning, offers, keywords: sc.keywords, contracts: sc.contracts, criteriaRoles: criteriaRoles(profile), withPosted });
  const out: StoreStats = { read: plan.read, far: plan.far, low: plan.low, asked: plan.asked, senior: plan.senior, known: 0, fresh: 0 };
  if (stats) Object.assign(stats, out);
  if (!plan.rows.length) return 0;
  const { data } = await supabase.from("recommendations").upsert(plan.rows, { onConflict: "user_id,dedupe_key", ignoreDuplicates: true }).select("id, status");
  // `data` ne contient que les lignes nouvellement rangées : les autres étaient déjà connues (vues, décidées ou masquées avant)
  const fresh = (data ?? []).filter((d) => d.status === "new").length;
  if (stats) Object.assign(stats, { known: plan.rows.length - (data ?? []).length, fresh, ids: (data ?? []).filter((d) => d.status === "new").map((d) => d.id as string) });
  return fresh;
}

/* ---------- 3. Analyse automatique des meilleures offres ----------
 * Calcule le vrai score (IA) des meilleures recommandations pour que le tri soit fiable.
 * Ne génère PAS de CV ni de lettre : c'est toi qui décides (sauf AUTO_GENERATE_CV=true).
 */

/** `spend` : décompte d'une offre du quota IA de la personne (appel manuel) ; la tâche du matin n'en a pas. */
export async function autoPrepare(supabase: SupabaseClient, userId: string, spend?: () => Promise<void>): Promise<{ prepared: number; stopped?: "quota" | "ia" | "temps" }> {
  const limit = Number(process.env.AUTO_DAILY_LIMIT ?? 3);
  const minQuick = Number(process.env.AUTO_MIN_QUICK_SCORE ?? 55);
  if (!limit) return { prepared: 0 };
  const { data: recos } = await supabase
    .from("recommendations").select("*").eq("user_id", userId).eq("status", "new")
    .eq("senior", false).gte("quick_score", minQuick).order("quick_score", { ascending: false }).limit(limit * 3);
  const profile = await getProfileById(supabase, userId);
  let prepared = 0, failures = 0;
  for (const r of recos ?? []) {
    if (prepared >= limit || failures >= 2) break;
    if (timeLeft() < 60_000) return { prepared, stopped: "temps" }; // lecture + analyse : on n'en commence pas une sans le temps de la finir
    // Texte de l'offre : extrait de la source (s'il est assez long), sinon lecture de la page
    let text = recoText(r);
    if (text.length < 300 && r.url) {
      const read = await readOffer(r.url);
      if (read.gone) { await markRecoGone(supabase, r.id); continue; } // annonce retirée : elle quitte À trier toute seule
      text = read.text ?? "";
    }
    if (text.length < 300) continue;
    try {
      if (spend) await spend();
      const extracted = await extractOffer(text, r.url ?? undefined);
      const analysis = await analyzeOffer(profile, extracted);
      const { data: offer } = await supabase.from("offers").insert({
        user_id: userId, url: r.url, source: r.source, external_id: /^(ft|az|jb):/.test(r.dedupe_key) ? externalId(r.dedupe_key) : null,
        title: extracted.title || r.title, company: extracted.company || r.company, location: extracted.location || r.location,
        contract: extracted.contract, raw_text: text, extracted, analysis, score: analysis.score,
      }).select("id").single();
      if (!offer) continue;
      const { error: linkError } = await supabase.from("recommendations").update({ status: "analyzed", offer_id: offer.id }).eq("id", r.id);
      if (linkError) { failures++; continue; } // offre rangée mais pas rattachée : pas de CV de plus à payer, on le dit en fin de passage
      if (process.env.AUTO_GENERATE_CV === "true" && analysis.score >= 70) {
        const cv = await generateCv(profile, extracted, analysis, analysis.recommended_variant, { template: analysis.recommended_template });
        await supabase.from("documents").insert({
          user_id: userId, offer_id: offer.id, kind: "cv", variant: analysis.recommended_variant, template: analysis.recommended_template, content: cv,
        });
      }
      prepared++;
    } catch (e) {
      // Quota atteint ou IA saturée : on s'arrête là, inutile d'insister. Autre erreur : on passe à l'offre suivante.
      if (e instanceof HttpError && (e.status === 429 || e.status === 503)) return { prepared, stopped: spend && e.status === 429 && /limite d'actions/.test(e.message) ? "quota" : "ia" };
      failures++;
    }
  }
  return { prepared };
}

/** Avant la synchro : revoit les offres déjà reçues si ton profil ou ta recherche ont changé (sans effet sinon). */
export async function refitStock(supabase: SupabaseClient, userId: string) {
  await archiveOld(supabase, userId); // offres non décidées depuis plus de 3 semaines : rangées dans Masquées (lib/reco-age.ts)
  return ensureFit(supabase, userId, await getProfileById(supabase, userId));
}
