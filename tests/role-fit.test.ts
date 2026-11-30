// « Cette offre dit-elle un poste demandé, et est-elle de MON domaine ? » (30 novembre, Juliana : « il doit sortir les meilleures offres, pas seulement piquer ici et là »).
// Un « Chef de projet » du BTP ou de l'événementiel ne doit pas remplir la liste d'un profil data ; un « Chargé de projet digital » doit y entrer. Sans réseau ni base.
import { ok, done } from "./helpers";
import { completeProfile } from "../lib/profile";
import { roleContext, roleFit, rankOffer, titleSaysRoles, titleSaysDayRole } from "../lib/role-fit";

const ROLES = ["assistant chef de projet", "Chef de projet Data", "Chef de projet", "Chef de projet IT", "Product Owner"];
const data = completeProfile({
  skills: { "Bases de données": ["SQL", "Power BI", "Python", "Excel", "Word", "PostgreSQL"] },
  targets: [{ title: "Data Analyst" }, { title: "Business Analyst" }, { title: "Data Engineer" }],
  experiences: [{ company: "ORANO", role: "Data Analyst", start: "2023", end: "2024", achievements: [] }],
});
const ctx = roleContext(data, ROLES);
const fit = (title: string, text = "", skills: string[] = []) => roleFit(ctx, title, text, skills);

// ---------- Le domaine de la personne ----------
ok("un profil data : le domaine est le numérique et la donnée (mots du poste saisi et du métier de la personne)", ctx.domain.has("data") && ctx.domain.has("informatique") && ctx.domain.has("digital") && ctx.domain.has("erp"));
ok("sans cible ni expérience ni domaine saisi, aucune preuve n'est exigée (rien ne permet de juger)", roleContext(completeProfile({}), ["Chef de projet"]).domain.size === 0);
ok("un profil qui n'est pas du numérique garde ses propres mots (comptable), pas ceux de l'informatique", (() => {
  const c = roleContext(completeProfile({ targets: [{ title: "Comptable fournisseurs" }] }), ["Chef de projet"]);
  return c.domain.has("comptable") && !c.domain.has("informatique");
})());

// ---------- Un « Chef de projet » sans domaine : preuve exigée ----------
{
  const btp = fit("Chef de projet BTP", "Pilotage de chantiers, planning, budgets, coordination des corps de métier. Maîtrise d'Excel et de Word.", ["Excel", "Word"]);
  ok("« Chef de projet BTP » : mis de côté (Excel et Word ne prouvent rien), pas écarté en silence : compté", btp.score === null && btp.aside === true, JSON.stringify(btp));
  const event = fit("Chef de projet événementiel H/F", "Organisation de salons et de séminaires pour nos clients, gestion des fournisseurs.");
  ok("« Chef de projet événementiel » : mis de côté", event.aside === true);
  const digital = fit("Chargé de projet digital", "Refonte du site web et suivi des prestataires.");
  ok("« Chargé de projet digital » : le mot « digital » dans le titre est la preuve ; équivalent du « Chef de projet » (0,9)", digital.aside === false && digital.score === 0.9, JSON.stringify(digital));
  const erp = fit("Responsable de projet", "Déploiement d'un ERP SAP et d'applications métiers auprès de 200 utilisateurs.");
  ok("deux mots du numérique dans l'extrait (ERP, SAP, application) : preuve suffisante, même sans mot dans le titre", erp.aside === false && erp.score !== null, JSON.stringify(erp));
  const one = fit("Responsable de projet", "Conduite du changement. Un outil informatique de suivi est utilisé.");
  ok("un seul mot du numérique dans l'extrait : pas assez (un chef de projet industriel cite aussi « informatique »)", one.aside === true);
  const skills = fit("Chef de projet", "Reporting mensuel avec SQL et Power BI auprès de la direction.", ["SQL", "Power BI"]);
  ok("deux compétences du profil dans l'extrait (hors Excel, Word…) : preuve suffisante", skills.aside === false && skills.score === 1, JSON.stringify(skills));
  const bare = fit("Chef de projet H/F", "");
  ok("alerte e-mail réduite au titre (aucun extrait) : on ne peut pas juger son domaine, elle n'est pas écartée (elle sera classée sans preuve)", bare.aside === false && bare.score === 1 && bare.signals === 0, JSON.stringify(bare));
  const conj = fit("Chef de projet", "Si vous aimez le terrain, rejoignez-nous. Si vous êtes rigoureux, candidatez.");
  ok("le mot « si » d'un extrait est la conjonction, pas « système d'information » : aucune preuve", conj.aside === true);
}

// ---------- Un poste qui dit son domaine, ou un titre qui le porte : pas de preuve en plus ----------
{
  const q = fit("Chargée de projet data", "Missions variées.");
  ok("« Chef de projet Data » : le domaine est dans le poste saisi, un titre équivalent suffit", q.aside === false && q.score !== null, JSON.stringify(q));
  ok("« Chef de projet Data » ne laisse pas passer « Data Analyst » ni un chef de projet sans domaine ni BTP", fit("Data Analyst", "SQL Power BI Python", ["SQL", "Power BI", "Python"]).score === null && fit("Chef de projet BTP", "Pilotage de chantiers, planning, budgets et sous-traitants.").score === null);
  const po = fit("Product Owner H/F", "Backlog, équipe agile.");
  ok("« Product Owner » est déjà un métier du numérique : aucune preuve en plus", po.aside === false && po.score === 1, JSON.stringify(po));
  ok("… mais un « Chef de produit » équivalent en exige une (agroalimentaire)", fit("Chef de produit alimentaire", "Gamme de yaourts, marges, linéaires et promotions en magasin.").aside === true);
}

// ---------- Les règles d'avant, pour un poste sans famille ----------
{
  const c = roleContext(data, ["Data Analyst"]);
  const r = (t: string, mode: "day" | "store" = "day") => roleFit(c, t, "", [], mode).score;
  ok("« Data Analyst » (sans famille) : un mot qui dit le métier suffit à la liste du jour, comme avant", r("Analyste BI") !== null && r("Analyste de données") !== null && r("Data Engineer") !== null && r("Cuisinier") === null);
  ok("… mais le rangement exige tous les mots (« Data Engineer » n'est pas « Data Analyst »)", r("Data Engineer", "store") === null && r("Data Analyst Junior", "store") === 1);
  ok("un poste avec « projet » hors famille garde la règle du matin : « projet » ET ses autres mots", roleFit(roleContext(data, ["Gestion de projet data"]), "Data Analyst", "", []).score === null);
}
ok("sans poste demandé : la liste du jour n'écarte rien, le rangement ne garde rien « sur le titre »", titleSaysRoles("N'importe quoi", [], "day") && !titleSaysRoles("N'importe quoi", [], "store") && titleSaysDayRole("Autre", []));

// ---------- Le classement ----------
{
  const exact = fit("Chef de projet digital", "Site web.");
  const near = fit("Chargé de projet digital", "Site web.");
  const rich = fit("Chargé de projet digital ERP", "ERP SAP CRM applications agile.");
  ok("à valeur égale, le poste exact passe avant l'équivalent", rankOffer(exact, 50, 3) > rankOffer(near, 50, 3));
  ok("plus de preuves de domaine : mieux classé (au plus 4 preuves comptent)", rankOffer(rich, 50, 3) > rankOffer(near, 50, 3) && rankOffer(rich, 50, 3) - rankOffer(near, 50, 3) <= 16);
  ok("la compatibilité avec le profil compte autant que le titre exact : un équivalent à 80 passe devant un exact à 40", rankOffer(near, 80, 3) > rankOffer(exact, 40, 3));
  ok("à valeur égale, l'offre du jour passe avant celle d'il y a deux semaines ; sans date, aucune fraîcheur", rankOffer(near, 50, 0) > rankOffer(near, 50, 14) && rankOffer(near, 50, 14) === rankOffer(near, 50, null));
}
done();
