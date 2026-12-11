// Préparation de la journée (paquet 42) : les offres passent par la vérification des annonces AVANT d'arriver dans Recommandées.
// Règle de Juliana : 3 ans maximum donc 4+ à écarter ; les annonces disparues écartées ; le contenu lu (années, phrases refusées).
import { judgeText, JUDGE_CHARS } from "../lib/text-verdict";
import { applyEffect, addResults, applyNote, emptyTally, hiddenCount } from "../lib/check-apply";
import { reasonKey, NEUTRAL_REASONS } from "../lib/types";
import { staysAsIs } from "../lib/reco-age";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ok, done } from "./helpers";

const src = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
const pad = (n: number) => "Lorem ipsum dolor sit amet. ".repeat(Math.ceil(n / 28)).slice(0, n);

// ---------- judgeText : années ----------
const J = (text: string | null, over: Partial<Parameters<typeof judgeText>[0]> = {}) => judgeText({ title: "Data Analyst", text, maxYears: 3, phrases: [], ...over });
ok("4 ans demandés avec une limite de 3 : écartée, avec le pourquoi", J("Expérience : 4 ans d'expérience minimum.")?.kind === "years" && /demande 4 ans d'expérience \(ta limite : 3\)/.test(J("4 ans d'expérience minimum")?.detail ?? ""));
ok("5+ ans : écartée", J("Vous avez 5+ ans d'expérience en BI")?.kind === "years");
ok("3 ans demandés avec une limite de 3 : gardée (« 3 ans maximum, donc 4+ à écarter »)", J("3 ans d'expérience minimum") === null);
ok("2 ans, débutant accepté : gardée", J("2 ans d'expérience") === null && J("Débutant accepté") === null);
ok("aucune année dans le texte : gardée (ce que l'annonce ne dit pas n'est jamais un défaut)", J("Nous recherchons un analyste motivé pour rejoindre notre équipe.") === null);
ok("pas de limite d'expérience choisie : jamais écartée pour ça", J("10 ans d'expérience minimum", { maxYears: null }) === null && J("10 ans d'expérience minimum", { maxYears: undefined }) === null);
ok("« Confirmé » seul compte 3 ans (inchangé, décision de Juliana : trop variable d'une entreprise à l'autre)", judgeText({ title: "Data Engineer Confirmé", text: "Poste à Paris", maxYears: 3, phrases: [] }) === null);
ok("« Senior » dans le titre : au-delà de 3 ans", judgeText({ title: "Data Analyst Senior", text: "Poste à Paris", maxYears: 3, phrases: [] })?.kind === "years");
ok("l'âge de l'entreprise n'est pas une exigence", J("Fort de 25 ans d'expérience, notre cabinet recrute.") === null);

// ---------- judgeText : phrases refusées ----------
ok("une phrase refusée dans le texte lu : écartée, avec la phrase", J("Anglais courant exigé.", { phrases: ["anglais courant"] })?.kind === "phrase" && J("Anglais courant exigé.", { phrases: ["anglais courant"] })?.detail === "contient « anglais courant »");
ok("sans la phrase : gardée", J("Anglais apprécié.", { phrases: ["anglais courant"] }) === null);
ok("les années passent avant les phrases", J("5 ans d'expérience, anglais courant", { phrases: ["anglais courant"] })?.kind === "years");
ok("ce qui est rangé commence par « fit_texte: » (le filtre sur extrait ne le remet jamais à trier)", J("Anglais courant", { phrases: ["anglais courant"] })!.stored.startsWith("fit_texte:") && staysAsIs(J("Anglais courant", { phrases: ["anglais courant"] })!.stored));
ok("sans texte lu : rien n'est jugé", J(null) === null && J("") === null && J(undefined as never) === null);
ok("liste de phrases invalide : rien", J("Anglais courant", { phrases: "anglais courant" }) === null);
// la fin d'une page contient souvent « offres similaires » : seul le début est jugé
ok(`seuls les ${JUDGE_CHARS} premiers signes sont jugés (la fin d'une page cite d'autres offres)`, J(`${pad(JUDGE_CHARS + 100)} 8 ans d'expérience minimum anglais courant`, { phrases: ["anglais courant"] }) === null && J(`10 ans d'expérience minimum. ${pad(JUDGE_CHARS)}`)?.kind === "years");

// ---------- applyEffect ----------
const judged = J("5 ans d'expérience minimum")!;
const phraseJudged = J("Anglais courant", { phrases: ["anglais courant"] })!;
ok("annonce disparue (preuve) : Écartées, « Offre plus disponible »", JSON.stringify(applyEffect({ status: "new", verdict: "gone", judged: null })) === JSON.stringify({ status: "rejected", reject_reason: "expiree", hid: "gone", why: "annonce plus disponible" }));
ok("années au-delà de la limite : Masquées avec « fit_texte: … »", applyEffect({ status: "new", verdict: "online", judged })?.status === "filtered" && applyEffect({ status: "new", verdict: "online", judged })?.reject_reason === `fit_texte:${judged.detail}` && applyEffect({ status: "new", verdict: "online", judged })?.hid === "years");
ok("phrase refusée : Masquées, hid « phrase »", applyEffect({ status: "new", verdict: "online", judged: phraseJudged })?.hid === "phrase");
ok("annonce en ligne qui ne dit rien de gênant : aucun changement", applyEffect({ status: "new", verdict: "online", judged: null }) === null);
ok("annonce impossible à vérifier (site qui bloque, pas de lien) : aucun changement, jamais écartée sans preuve", applyEffect({ status: "new", verdict: "unknown", judged: null }) === null && applyEffect({ status: "new", verdict: "skipped", judged: null }) === null);
ok("une offre déjà analysée n'est JAMAIS écartée toute seule (elle a coûté de l'IA)", applyEffect({ status: "analyzed", verdict: "gone", judged: null }) === null && applyEffect({ status: "analyzed", verdict: "online", judged }) === null);
ok("une offre déjà tranchée n'est pas touchée", applyEffect({ status: "accepted", verdict: "gone", judged: null }) === null && applyEffect({ status: "rejected", verdict: "gone", judged: null }) === null);
ok("les raisons posées sont neutres : aucun goût appris de ces écartements", NEUTRAL_REASONS.includes(reasonKey("expiree")!) && NEUTRAL_REASONS.includes(reasonKey(judged.stored)!));

// ---------- bilan ----------
{
  let t = emptyTally();
  t = addResults(t, [{ verdict: "gone", hid: "gone" }, { verdict: "online", hid: "years" }, { verdict: "online", hid: "phrase" }, { verdict: "online" }, { verdict: "unknown" }, { verdict: "skipped" }]);
  ok("compte : 6 vérifiées, 3 écartées, 1 en ligne, 2 impossibles", t.checked === 6 && hiddenCount(t) === 3 && t.online === 1 && t.unclear === 2);
  const note = applyNote(t, 3);
  ok("le bilan dit ce qui est écarté, au-delà de quelle limite, et où le retrouver", /Annonces vérifiées : 6/.test(note) && /1 annonce plus disponible/.test(note) && /1 offre au-delà de 3 ans d'expérience/.test(note) && /1 offre avec une phrase que tu refuses/.test(note) && /Écartées et Masquées/.test(note));
  ok("… et ce qui n'a pas pu être lu est gardé tel quel", /2 annonces impossibles à vérifier/.test(note) && /gardées telles quelles/.test(note));
  ok("rien vérifié : pas de phrase", applyNote(emptyTally(), 3) === "");
  ok("une seule offre : singulier", /^Annonces vérifiées : 1\. Écartées : 1 annonce plus disponible/.test(applyNote(addResults(emptyTally(), [{ verdict: "gone", hid: "gone" }]), null)));
}

// ---------- la route dédiée (le bouton manuel de Recommandées n'écrit rien et reste inchangé) ----------
{
  const route = src("app/api/recommendations/check-day/route.ts");
  const manual = src("app/api/recommendations/check/route.ts");
  ok("le bouton manuel n'a aucun effet (comme avant) : pas d'écriture, pas de jugement du texte", !/\.(update|insert|delete|upsert)\(/.test(manual) && !/judgeText|applyEffect/.test(manual));
  ok("la route dédiée limite les requêtes (même seau) juste après requireUser", /requireUser\(\);\s*await rateLimit\(supabase, "checkAds"\)/.test(route));
  ok("elle lit les adresses dans la base, jamais dans la requête, 6 identifiants au plus", /from\("recommendations"\)\.select\("id, url, title, status"\)/.test(route) && !/body\.url|body\.urls/.test(route) && /slice\(0, CHECK_BATCH\)/.test(route));
  ok("lecture directe seulement (jamais le lecteur de secours, jamais d'IA)", /readOffer\(/.test(route) && !/readOfferWithReader|structured\(|spendAi|checkQuota/.test(route));
  ok("elle juge le texte lu avec la limite d'années de la liste du jour (Recherche, sinon Réglages) et les phrases refusées du profil", /judgeText\(\{[^}]*maxYears, phrases: prefs\.refused_phrases/.test(route) && /activeCriteria\(profile\)\.maxYears \?\? prefs\.max_years/.test(route));
  ok("elle n'écrit que sur une offre encore « À trier » de la personne", /\.eq\("status", "new"\)/.test(route) && /\.eq\("user_id", user\.id\)/.test(route));
  ok("l'écriture ne peut pas échouer en silence (must)", /must\(await supabase\.from\("recommendations"\)\.update/.test(route));
  ok("elle ne supprime rien", !/\.delete\(\)/.test(route));
  ok("une annonce illisible n'est jamais écartée par la route (seul `applyEffect` décide, et il ne juge que « gone » et « online »)", /applyEffect\(/.test(route));
}
done();
