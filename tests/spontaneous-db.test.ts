// Candidature spontanée côté base (lib/spontaneous-db.ts), avec une fausse base en mémoire : une offre sans lien, sans analyse, sans score, et SA ligne « À postuler » ;
// jamais de doublon pour le même poste chez la même entreprise ; aucune IA.
import { fakeSupabase, type Row } from "./fake-supabase";
import { createSpontaneous } from "../lib/spontaneous-db";
import { readSpontaneous, SPONTANEOUS_SOURCE } from "../lib/spontaneous";
import { ok, done } from "./helpers";

const user = { id: "u1", email: "juliana@exemple.fr" };
const profile = {
  targets: [{ id: "data_bi", title: "Data Analyst / BI", pitch: "Power BI et SQL." }],
  skills: { BI: ["Power BI"], SQL: ["SQL"] },
};
const read = (o: Record<string, unknown>) => { const r = readSpontaneous({ company: "Klesia", role: "Data Analyst", ...o }); if (!r.ok) throw new Error(r.error); return r.input; };
const ctxA = "Klesia est un groupe de protection sociale qui accompagne les entreprises et les salariés. ".repeat(3);

// ---------- 1. Première candidature ----------
{
  const { sb, tables, log } = fakeSupabase();
  const r = await createSpontaneous(sb, user, read({ location: "Paris", contract: "CDI", contact: "Madame Dupont", text: ctxA, link: "https://klesia.fr/a-propos" }), profile);
  const o = tables.offers[0] as Row;
  const x = o.extracted as { spontaneous?: { variant?: string; contact?: string; page?: string }; company_context?: string; missions?: string[] };
  ok("une offre est créée, ni existante", tables.offers.length === 1 && r.existing === false && r.id === o.id);
  ok("sa source est « Candidature spontanée »", o.source === SPONTANEOUS_SOURCE);
  ok("sans lien dans offers.url (« Vérifier les annonces » ne la jugera jamais disparue)", o.url === null);
  ok("sans analyse ni score", o.analysis === null && o.score === null);
  ok("décidée « accepted » comme une offre où l'on candidate", o.decision === "accepted");
  ok("poste, entreprise, lieu, contrat dans les colonnes", o.title === "Data Analyst" && o.company === "Klesia" && o.location === "Paris" && o.contract === "CDI");
  ok("le texte de l'entreprise est gardé sur l'offre", String(o.raw_text).includes("groupe de protection sociale") && String(x.company_context).includes("groupe de protection sociale"));
  ok("la page de l'entreprise et le contact sont dans la fiche", x.spontaneous?.page === "https://klesia.fr/a-propos" && x.spontaneous?.contact === "Madame Dupont" && x.spontaneous?.variant === "data_bi");
  ok("aucune mission inventée", (x.missions ?? []).length === 0);
  const a = tables.applications[0] as Row;
  ok("une ligne « À postuler » dans Suivi, liée à l'offre", tables.applications.length === 1 && a.status === "a_postuler" && a.offer_id === o.id && r.appId === a.id);
  ok("canal « Candidature spontanée », sans pourcentage, sans lien", a.channel === SPONTANEOUS_SOURCE && a.score === null && a.url === null);
  ok("aucune date de relance programmée", a.next_action_at === null && a.applied_at === null);
  ok("la cible choisie suit la ligne (cv_variant)", a.cv_variant === "data_bi");
  ok("rien n'est écrit dans Recommandées", !log.some((l) => l.includes("recommendations")));
}

// ---------- 2. La même candidature, saisie de nouveau ----------
{
  const { sb, tables } = fakeSupabase();
  const first = await createSpontaneous(sb, user, read({ contact: "Madame Dupont" }), profile);
  const again = await createSpontaneous(sb, user, read({ company: "KLÉSIA", role: "data analyst (H/F)", text: ctxA, contact: "", location: "Lyon" }), profile);
  ok("même entreprise, même poste : la même offre, pas de doublon", again.existing === true && again.id === first.id && tables.offers.length === 1);
  ok("la ligne de Suivi n'est pas doublée", tables.applications.length === 1 && again.appId === first.appId);
  const o = tables.offers[0] as Row;
  const x = o.extracted as { company_context?: string; spontaneous?: { contact?: string } };
  ok("le texte ajouté complète la fiche", String(x.company_context).includes("groupe de protection sociale") && String(o.raw_text).includes("groupe de protection sociale"));
  ok("le contact vidé est vidé, le lieu change", x.spontaneous?.contact === undefined && o.location === "Lyon");
  ok("le poste et l'entreprise gardent ce qui était écrit sur la ligne (pas « KLÉSIA »)", o.company === "Klesia" && o.title === "Data Analyst" && (o.extracted as { company: string }).company === "Klesia");
  const third = await createSpontaneous(sb, user, read({}), profile);
  ok("un texte laissé vide garde celui qui était noté", String((tables.offers[0].extracted as { company_context?: string }).company_context).includes("groupe de protection sociale") && third.existing === true);
}

// ---------- 3. Un autre poste, une autre entreprise ----------
{
  const { sb, tables } = fakeSupabase();
  await createSpontaneous(sb, user, read({}), profile);
  await createSpontaneous(sb, user, read({ role: "Business Analyst" }), profile);
  await createSpontaneous(sb, user, read({ company: "Orano" }), profile);
  ok("autre poste chez la même entreprise, ou même poste ailleurs : trois candidatures distinctes", tables.offers.length === 3 && tables.applications.length === 3);
}

// ---------- 4. Les offres ordinaires ne sont pas des spontanées ----------
{
  const { sb, tables } = fakeSupabase({ offers: [{ id: "o9", user_id: "u1", source: "linkedin", company: "Klesia", title: "Data Analyst", url: "https://x.test/1" }] });
  const r = await createSpontaneous(sb, user, read({}), profile);
  ok("une annonce du même poste chez la même entreprise n'est pas rouverte : c'est une autre démarche", r.existing === false && r.id !== "o9" && tables.offers.length === 2);
}

// ---------- 5. Une lecture ratée ne crée rien ----------
{
  const { sb, tables, log } = fakeSupabase({}, {}, { missing: ["offers"] });
  let failed = false;
  try { await createSpontaneous(sb, user, read({}), profile); } catch { failed = true; }
  ok("si la liste des spontanées ne peut pas être lue, rien n'est créé (pas de doublon par erreur)", failed && !log.includes("insert offers") && !(tables.applications ?? []).length);
}

done();
