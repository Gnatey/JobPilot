import { requireUser, HttpError } from "@/lib/supabase/server";
import { handle } from "@/lib/http";
import { getProfile } from "@/lib/profile";
import { extractOffer, analyzeOffer } from "@/lib/ai";
import { readOfferWithReader, goneMessage, detectSource, normalizeJobUrl, unreadableMessage } from "@/lib/fetch-offer";
import { markRecoGone } from "@/lib/offer-ops";
import { spendAi, AI_COST } from "@/lib/quota";
import { recoText } from "@/lib/reco-text";
import { readLineText, rememberLineText } from "@/lib/offer-keep-db";
import { mergeReread } from "@/lib/offer-fiche";
import type { OfferAnalysis } from "@/lib/types";
import { must } from "@/lib/db-must";
import { fillLineFromOffer } from "@/lib/line-fill-db";

export const maxDuration = 60;

type Body = { url?: string; text?: string; source?: string; external_id?: string; reco_id?: string; app_id?: string; force?: boolean; allow_partial?: boolean };

export async function POST(req: Request) {
  return handle(52_000, async () => {
    const { supabase, user } = await requireUser();
    const body = (await req.json()) as Body;
    const rawUrl = body.url?.trim() || undefined;
    const url = rawUrl ? normalizeJobUrl(rawUrl) : undefined;
    let text = (body.text?.trim() || "").slice(0, 30000);
    let extract = ""; // simple extrait de liste ou d'alerte : l'annonce n'a pas été lue en entier
    let partial = false;

    // Texte collé pour une ligne « À analyser » : on le range SUR la ligne tout de suite. Si l'analyse échoue ensuite (IA saturée, limite du jour), il reste là,
    // et la ligne n'est plus « illisible » (voir lib/skip-sync.ts)
    const pasted = Boolean(text && body.app_id && (await rememberLineText(supabase, user, body.app_id, text)));

    // Texte gardé sur la ligne « À analyser » (« Garder pour plus tard ») : il passe avant tout, sans relire un site souvent bloqué
    if (!text && body.app_id) text = (await readLineText(supabase, body.app_id)).slice(0, 30000);

    // Texte déjà en base pour cette offre recommandée (page lue par le favori, recherche automatique) : inutile de relire un site souvent bloqué
    if (!text && body.reco_id) {
      const { data: reco } = await supabase.from("recommendations").select("origin, snippet").eq("id", body.reco_id).maybeSingle();
      text = recoText(reco ?? {}).slice(0, 30000);
      extract = (reco?.snippet ?? "").trim();
    }

    // Déjà analysée : on la rouvre au lieu de consommer du quota IA pour rien
    // (sauf si cette analyse n'était qu'une estimation d'après un extrait et qu'on a maintenant l'annonce entière : on la refait)
    let upgradeId: string | null = null;
    let upgradeFrom: unknown = null; // l'ancienne offre : ce que la personne y a rempli à la main est gardé (lib/offer-fiche.ts)
    if (url && !body.force) {
      const { data: dup } = await supabase.from("offers").select("id, score, analysis, title, company, location, contract, extracted").in("url", [...new Set([url, rawUrl!])]).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (dup) {
        if (dup.analysis?.estimated && text.length >= 300) { upgradeId = dup.id; upgradeFrom = dup; }
        else {
          await link(supabase, body, dup.id, dup.score, dup.analysis?.recommended_variant);
          return { id: dup.id, existing: true };
        }
      }
    }

    if (!text && url) {
      const read = await readOfferWithReader(url);
      // Annonce retirée : inutile de dépenser de l'IA dessus, et on la range pour qu'elle ne revienne pas dans À trier
      if (read.gone) {
        if (body.reco_id) await markRecoGone(supabase, body.reco_id);
        throw new HttpError(410, goneMessage(Boolean(body.reco_id), read.why));
      }
      text = read.text ?? "";
    }
    // Page illisible (Indeed, LinkedIn, Glassdoor…) mais on a un extrait : on analyse quand même, le pourcentage sera marqué « estimé »
    if (!text && body.allow_partial && extract.length >= 150) {
      text = extract.slice(0, 30000);
      partial = true;
    }
    if (!text && url) throw new HttpError(422, unreadableMessage(url));
    if (text.length < 150) throw new HttpError(400, "Le texte de l'offre est trop court : colle l'annonce complète.");

    try {
      await spendAi(supabase, user, AI_COST.offer);
      const profile = await getProfile(supabase, user);
      const read = await extractOffer(text, url);
      const extracted = upgradeFrom ? mergeReread((upgradeFrom as { extracted?: unknown }).extracted, read, upgradeFrom as Record<string, string>) : read;
      const analysis: OfferAnalysis = { ...(await analyzeOffer(profile, extracted)), ...(partial ? { estimated: true } : {}) };

      const fields = {
        title: extracted.title,
        company: extracted.company,
        location: extracted.location,
        contract: extracted.contract,
        raw_text: text.slice(0, 30000),
        extracted,
        analysis,
        score: analysis.score,
      };
      let offerId: string;
      if (upgradeId) {
        const { error } = await supabase.from("offers").update(fields).eq("id", upgradeId);
        if (error) throw error;
        offerId = upgradeId;
      } else {
        const { data, error } = await supabase
          .from("offers")
          .insert({ user_id: user.id, url, source: body.source ?? detectSource(url), external_id: body.external_id ?? null, ...fields })
          .select("id")
          .single();
        if (error) throw error;
        offerId = data.id as string;
      }
      await link(supabase, body, offerId, analysis.score, analysis.recommended_variant);
      return { id: offerId, estimated: partial || undefined };
    } catch (e) {
      // Limite du jour, IA saturée… : le texte collé est resté sur la ligne, on le dit
      if (pasted && e instanceof HttpError && e.status !== 401) e.message = `${e.message} Le texte que tu as collé est gardé sur la ligne : tu pourras relancer l'analyse plus tard.`;
      throw e;
    }
  });
}

type Sb = Awaited<ReturnType<typeof requireUser>>["supabase"];

/** Rattache l'offre analysée à la recommandation et/ou à la candidature d'où elle vient. */
async function link(supabase: Sb, body: Body, offerId: string, score: number | null, variant?: string) {
  if (body.reco_id) {
    const { data: r } = await supabase.from("recommendations").select("status").eq("id", body.reco_id).maybeSingle();
    must(await supabase.from("recommendations").update({ status: r?.status === "accepted" ? "accepted" : "analyzed", offer_id: offerId }).eq("id", body.reco_id));
  }
  if (body.app_id) {
    must(await supabase.from("applications").update({ offer_id: offerId, score, cv_variant: variant ?? null }).eq("id", body.app_id));
    // Poste, entreprise, lieu et contrat lus par l'IA : sans cela la ligne garde « Annonce à analyser » / « Entreprise ? » avec son pourcentage (l'analyse est déjà enregistrée : échec sans gravité)
    await fillLineFromOffer(supabase, body.app_id, offerId).catch(() => []);
    must(await supabase.from("offers").update({ decision: "accepted" }).eq("id", offerId));
    must(await supabase.from("documents").update({ application_id: body.app_id }).eq("offer_id", offerId).is("application_id", null));
    // Le texte est maintenant dans l'offre (`raw_text`) : celui gardé sur la ligne n'a plus d'utilité (table absente : sans effet)
    await supabase.from("application_texts").delete().eq("application_id", body.app_id);
  }
}
