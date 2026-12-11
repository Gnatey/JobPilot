// Phrases refusées (paquet 42) : le filtre « adapté à mon profil » masque une offre dont le texte contient une phrase de la liste, avec la phrase comme raison.
import { fitCheck, fitSignature, fitStored, fitLabel, isFitReason } from "../lib/fit";
import { ensureFit } from "../lib/fit-stock";
import { staysAsIs } from "../lib/reco-age";
import { reasonKey, reasonDetail, rejectLabel, NEUTRAL_REASONS } from "../lib/types";
import { EMPTY_PROFILE } from "../lib/empty-profile";
import { fakeSupabase, type Row } from "./fake-supabase";
import { ok, done } from "./helpers";

const U = "u1";
const withPhrases = (phrases?: unknown) => ({ ...EMPTY_PROFILE, preferences: { ...EMPTY_PROFILE.preferences, ...(phrases === undefined ? {} : { refused_phrases: phrases as string[] }) } });

// ---------- fitCheck ----------
{
  const p = withPhrases(["anglais courant"]);
  const hit = fitCheck(p, { title: "Data Analyst", text: "Vous maîtrisez l'anglais courant." });
  ok("une offre dont le texte contient une phrase refusée est masquée", !hit.ok && hit.reason === "fit_phrase" && hit.detail === "anglais courant");
  ok("sans la phrase, l'offre passe", fitCheck(p, { title: "Data Analyst", text: "Anglais apprécié." }).ok === true);
  ok("la phrase peut être dans le titre", !fitCheck(p, { title: "Data Analyst – anglais courant", text: "" }).ok);
  ok("sans liste, rien ne change", fitCheck(withPhrases(), { title: "Data Analyst", text: "anglais courant" }).ok === true && fitCheck(withPhrases([]), { title: "Data Analyst", text: "anglais courant" }).ok === true);
  ok("une liste abîmée (JSON écrit à la main) ne plante pas et ne masque rien", fitCheck(withPhrases("anglais courant"), { title: "Data Analyst", text: "anglais courant" }).ok === true && fitCheck(withPhrases([3, null]), { title: "Data Analyst", text: "x" }).ok === true);
  const f = fitCheck(p, { title: "Data Analyst", text: "anglais courant" });
  ok("le verdict est rangé avec sa phrase pour pouvoir l'afficher", !f.ok && fitStored(f) === "fit_phrase:anglais courant");
  ok("les autres raisons restent rangées telles quelles", fitStored({ reason: "fit_metier", detail: "x" }) === "fit_metier" && fitStored({ reason: "fit_stage", detail: "x" }) === "fit_stage");
}

// ---------- étiquettes et raisons ----------
ok("« fit_phrase:anglais courant » se range sous « fit_phrase » et se lit", reasonKey("fit_phrase:anglais courant") === "fit_phrase" && reasonDetail("fit_phrase:anglais courant") === "anglais courant");
ok("« fit_texte:… » aussi", reasonKey("fit_texte:demande 5 ans d'expérience") === "fit_texte" && reasonDetail("fit_texte:demande 5 ans d'expérience") === "demande 5 ans d'expérience");
ok("« autre: texte » et les raisons simples gardent leur comportement", reasonKey("autre: école") === "autre" && reasonKey("metier") === "metier" && reasonKey(null) === null && reasonKey("") === "");
ok("ces deux raisons sont neutres : elles n'apprennent aucun goût", NEUTRAL_REASONS.includes("fit_phrase") && NEUTRAL_REASONS.includes("fit_texte"));
ok("libellé « Masquée : … » avec la phrase", fitLabel("fit_phrase:anglais courant") === "Contient une phrase que tu refuses : « anglais courant »");
ok("libellé d'une annonce lue", fitLabel("fit_texte:demande 5 ans d'expérience") === "annonce lue : demande 5 ans d'expérience");
ok("libellé des raisons habituelles inchangé, null pour ce qui n'est pas du filtre", fitLabel("fit_metier") === "Métier éloigné de tes postes visés" && fitLabel("metier") === null && fitLabel(null) === null);
ok("rejectLabel (Stats, Écartées) lit aussi ces raisons", rejectLabel("fit_phrase:école") === "Phrase refusée : « école »" && rejectLabel("fit_texte:demande 4 ans d'expérience") === "Annonce lue : demande 4 ans d'expérience");
ok("isFitReason reconnaît la nouvelle raison simple", isFitReason("fit_phrase") && !isFitReason("fit_texte"));

// ---------- empreinte ----------
ok("sans phrase, l'empreinte est celle d'avant (aucune revue du stock pour rien)", fitSignature(withPhrases()) === fitSignature(withPhrases([])) && fitSignature(withPhrases()) === fitSignature(withPhrases([" "])));
ok("une phrase ajoutée ou retirée change l'empreinte (le stock est revu une fois)", fitSignature(withPhrases()) !== fitSignature(withPhrases(["école"])) && fitSignature(withPhrases(["école"])) !== fitSignature(withPhrases(["école", "anglais courant"])));
ok("l'ordre et la casse des phrases ne changent pas l'empreinte", fitSignature(withPhrases(["École", "anglais courant"])) === fitSignature(withPhrases(["anglais courant", "école"])));

// ---------- texte lu : ce qui reste masqué ----------
ok("une offre écartée après lecture de l'annonce (« fit_texte: … ») reste telle quelle", staysAsIs("fit_texte:demande 5 ans d'expérience") && staysAsIs("fit_texte") && !staysAsIs("fit_phrase:école") && !staysAsIs("fit_metier"));

// ---------- ensureFit : le stock est revu quand la liste change ----------
const rec = (id: string, over: Row = {}): Row => ({ id, user_id: U, status: "new", reject_reason: null, title: "Data analyst", company: "X", snippet: "", location: "Paris", senior: false, created_at: `2026-12-0${(id.length % 9) + 1}`, ...over });
{
  const profile = withPhrases(["anglais courant"]);
  const { sb, tables } = fakeSupabase({
    profiles: [{ id: U, user_id: U, data: profile }],
    recommendations: [
      rec("a-masquer", { snippet: "Anglais courant exigé" }),
      rec("a-garder", { snippet: "Anglais apprécié" }),
      rec("deja-lu", { status: "filtered", reject_reason: "fit_texte:demande 5 ans d'expérience", snippet: "rien de spécial" }),
      rec("remise", { status: "filtered", reject_reason: "garde", snippet: "anglais courant" }),
    ],
  });
  await ensureFit(sb, U, profile, true);
  const by = (id: string) => tables.recommendations.find((r) => r.id === id)!;
  ok("ensureFit masque une offre « À trier » dont l'extrait contient la phrase, avec la phrase comme raison", by("a-masquer").status === "filtered" && by("a-masquer").reject_reason === "fit_phrase:anglais courant");
  ok("… et ne touche pas une offre sans la phrase", by("a-garder").status === "new" && by("a-garder").reject_reason === null);
  ok("une offre écartée après lecture de l'annonce n'est PAS remise à trier (le filtre ne voit que l'extrait)", by("deja-lu").status === "filtered" && by("deja-lu").reject_reason === "fit_texte:demande 5 ans d'expérience");
  ok("une offre que la personne a remise dans sa liste n'est pas re-masquée", by("remise").status === "filtered" && by("remise").reject_reason === "garde");
}
{
  // la phrase est retirée de la liste : l'offre masquée pour cette phrase revient à trier
  const profile = withPhrases([]);
  const { sb, tables } = fakeSupabase({
    profiles: [{ id: U, user_id: U, data: profile }],
    recommendations: [rec("masquee", { status: "filtered", reject_reason: "fit_phrase:anglais courant", snippet: "Anglais courant exigé" })],
  });
  await ensureFit(sb, U, profile, true);
  const r = tables.recommendations.find((x) => x.id === "masquee")!;
  ok("phrase retirée de la liste : l'offre qu'elle masquait revient dans À trier", r.status === "new" && r.reject_reason === null);
}
{
  // même phrase, déjà rangée avec sa phrase : rien à réécrire
  const profile = withPhrases(["anglais courant"]);
  const { sb, tables, log } = fakeSupabase({
    profiles: [{ id: U, user_id: U, data: profile }],
    recommendations: [rec("deja", { status: "filtered", reject_reason: "fit_phrase:anglais courant", snippet: "Anglais courant exigé" })],
  });
  await ensureFit(sb, U, profile, true);
  const r = tables.recommendations.find((x) => x.id === "deja")!;
  ok("une offre déjà masquée pour cette phrase n'est pas réécrite à chaque passage", r.status === "filtered" && r.reject_reason === "fit_phrase:anglais courant" && !log.includes("update recommendations"));
}

done();
