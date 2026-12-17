/**
 * Poste et entreprise d'une ligne de Suivi qui vient d'une annonce collée ou d'un lien (2 décembre 2026).
 * Défaut trouvé à la lecture du code : l'analyse lancée depuis une ligne « À analyser » (`app_id`) rangeait l'offre, le score et la variante de CV sur la ligne,
 * mais jamais le poste, l'entreprise, le lieu ni le contrat que l'IA venait de lire : la ligne gardait « Annonce à analyser » / « Entreprise ? »
 * avec son pourcentage (capture de Suivi de Juliana). Ici : `fillLineFromOffer` les recopie à l'analyse, `healLines` répare les lignes déjà dans ce cas.
 * Une valeur que la personne a écrite sur la ligne n'est JAMAIS remplacée : seuls le vide et les repères (« Annonce à analyser », « Poste ? », « Entreprise ? »)
 * le sont (`linePatch`, lib/offer-fiche.ts). Aucun appel d'IA. Testé avec une fausse base (tests/line-fill.test.ts).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { linePatch } from "./offer-fiche";
import { knownCompany } from "./offer-dups";
import { UNTITLED, looksGuessed } from "./offer-keep";

type Cols = { title?: string | null; company?: string | null; location?: string | null; contract?: string | null };
type Line = Cols & { id: string; offer_id: string | null; url?: string | null };
export type FillPatch = Partial<Record<"title" | "company" | "location" | "contract", string>>;

const LINE_COLS = "id, offer_id, title, company, location, contract, url";
const OFFER_COLS = "title, company, location, contract";
/** Lignes lues (les plus récentes) pour y retrouver un poste deviné d'après l'adresse. */
const GUESS_SCAN = 300;

/** Ce qu'il faut écrire sur la ligne d'après l'offre. « Non spécifié » n'améliore pas « Entreprise ? » : une entreprise inconnue n'est pas recopiée. */
export function fillPatch(line: Cols & { url?: string | null }, offer: Cols): FillPatch {
  // Un poste DEVINÉ d'après l'adresse (« Carrieres offre » pour …/carrieres-offre?ref=12) n'a jamais été écrit par la personne : il est remplacé comme un repère
  // (17 décembre 2026 : six offres distinctes d'une même entreprise gardaient ce titre après leur analyse, alors que leurs CV avaient le bon poste)
  const guessed = looksGuessed(line.title, line.url);
  const p = linePatch({}, { ...offer, company: offer.company && knownCompany(offer.company) ? offer.company : "" }, guessed ? { ...line, title: "" } : line);
  if (p.title && (p.title.trim().toLowerCase() === UNTITLED.toLowerCase() || p.title.trim() === (line.title ?? "").trim())) delete p.title;
  return p;
}

/** À l'analyse : recopie poste, entreprise, lieu et contrat de l'offre sur la ligne dont elle vient. Rend les champs changés. */
export async function fillLineFromOffer(supabase: SupabaseClient, appId: string, offerId: string): Promise<string[]> {
  const [{ data: offer, error: e1 }, { data: line, error: e2 }] = await Promise.all([
    supabase.from("offers").select(OFFER_COLS).eq("id", offerId).maybeSingle(),
    supabase.from("applications").select(LINE_COLS).eq("id", appId).maybeSingle(),
  ]);
  if (e1 || e2 || !offer || !line) return [];
  const p = fillPatch(line as Cols, offer as Cols);
  if (!Object.keys(p).length) return [];
  const { error } = await supabase.from("applications").update(p).eq("id", appId);
  return error ? [] : Object.keys(p);
}

/**
 * Répare les lignes de Suivi DÉJÀ analysées dont le poste ou l'entreprise est resté un repère. Deux lectures légères (repères seulement), 100 lignes au plus par passage ;
 * une ligne qui n'a pas d'offre analysée (`offer_id` vide) n'a rien à recopier et n'est pas touchée. Rend le nombre de lignes réparées.
 */
export async function healLines(supabase: SupabaseClient, userId: string, max = 100): Promise<number> {
  const base = () => supabase.from("applications").select(LINE_COLS).eq("user_id", userId).not("offer_id", "is", null);
  const [a, b, c] = await Promise.all([
    base().in("title", [UNTITLED, "Poste ?"]).limit(max),
    base().in("company", ["Entreprise ?"]).limit(max),
    // les lignes dont le poste a été deviné d'après l'adresse : seul le code sait les reconnaître (`looksGuessed`), on lit donc les plus récentes avec une adresse
    base().not("url", "is", null).order("created_at", { ascending: false }).limit(GUESS_SCAN),
  ]);
  if (a.error || b.error) return 0;
  const guessedLines = c.error ? [] : ((c.data ?? []) as Line[]).filter((l) => looksGuessed(l.title, l.url));
  const byId = new Map<string, Line>();
  for (const l of [...(a.data ?? []), ...(b.data ?? []), ...guessedLines] as Line[]) byId.set(l.id, l);
  const lines = [...byId.values()].slice(0, max);
  if (!lines.length) return 0;

  const offers = new Map<string, Cols>();
  const ids = [...new Set(lines.map((l) => l.offer_id as string))];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase.from("offers").select(`id, ${OFFER_COLS}`).in("id", ids.slice(i, i + 100));
    if (error) return 0;
    for (const o of (data ?? []) as (Cols & { id: string })[]) offers.set(o.id, o);
  }
  let fixed = 0;
  for (const l of lines) {
    const o = offers.get(l.offer_id as string);
    const p = o ? fillPatch(l, o) : {};
    if (!Object.keys(p).length) continue;
    const { error } = await supabase.from("applications").update(p).eq("id", l.id);
    if (!error) fixed++;
  }
  return fixed;
}
