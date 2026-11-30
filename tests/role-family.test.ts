// Familles de métiers (30 novembre, Juliana : « quand je recherche chef de projet il doit aussi prendre chargé de projet, assistant chef de projet etc… »).
// Un poste saisi vaut toute sa famille, à la lecture d'un titre comme à la recherche sur les sites. Sans réseau ni base.
import { ok, done } from "./helpers";
import { parseRole, familyMatch, sameFamily, familyQueries, MAX_FAMILY_VARIANTS } from "../lib/role-family";
import { titleMatchesRoles, titleTokens } from "../lib/fit";

const says = (title: string, role: string) => familyMatch(title, role) !== null;

// ---------- Lire un poste saisi ----------
{
  const a = parseRole("Chef de projet Data");
  ok("« Chef de projet Data » : famille projet, domaine « data »", a?.family.id === "projet" && a.qualifiers.join() === "data", JSON.stringify(a?.qualifiers));
  ok("« assistant chef de projet » : famille projet, aucun domaine (« assistant » est un niveau, pas un domaine)", parseRole("assistant chef de projet")?.qualifiers.length === 0);
  ok("« Chef de projet IT » : domaine « it »", parseRole("Chef de projet IT")?.qualifiers.join() === "it");
  ok("« Product Owner » : famille produit ; « Data Analyst » : aucune famille (règle d'avant)", parseRole("Product Owner")?.family.id === "produit" && parseRole("Data Analyst") === null && parseRole("Consultant SI") === null);
  ok("« Comptable fournisseurs » : famille comptabilité, domaine « fournisseurs »", parseRole("Comptable fournisseurs")?.family.id === "comptabilite" && parseRole("Comptable fournisseurs")?.qualifiers.join() === "fournisseurs");
  ok("féminin et pluriel ramenés au même poste : « Cheffe de projets », « Chargée de projet »", titleTokens("Cheffe de projets").join() === "chef,projet" && titleTokens("Chargée de projet").join() === "charge,projet");
}

// ---------- « Chef de projet » : toute la famille, rien d'autre ----------
for (const t of ["Chargé de projet digital", "Chargée de projet", "Responsable de projets", "Digital Project Manager", "Assistant(e) chef de projet", "Cheffe de projet SIRH", "Gestionnaire de projet", "Coordinateur de projet IT", "PMO", "Chef de projets transverses"]) {
  ok(`« ${t} » est un « Chef de projet »`, says(t, "Chef de projet"));
}
for (const t of ["Chef de chantier", "Chef de produit digital", "Assistant administratif", "Data Analyst", "Product Marketing Manager", "Directeur de projet BTP junior".replace("Directeur de projet", "Directeur de chantier"), "Projet de fin d'études"]) {
  ok(`« ${t} » n'est PAS un « Chef de projet »`, !says(t, "Chef de projet"));
}
ok("l'équivalent prend un peu moins de points que le titre exact (classement)", familyMatch("Chef de projet digital", "Chef de projet")?.score === 1 && familyMatch("Chargé de projet digital", "Chef de projet")?.score === 0.9);
ok("« assistant chef de projet » demandé : le chef de projet et le chargé de projet sont acceptés aussi, comme elle l'a demandé", says("Chef de projet", "assistant chef de projet") && says("Chargé de projet junior", "assistant chef de projet") && says("Assistante cheffe de projet", "assistant chef de projet"));

// ---------- Le domaine saisi est exigé, avec ses voisins ----------
ok("« Chef de projet Data » accepte data, BI, décisionnel, reporting sous n'importe quel titre de la famille", ["Chargé de projet data", "Chef de projet BI", "Responsable de projet décisionnel", "Chef de projet Data/BI", "Project Manager Data", "Chef de projet reporting"].every((t) => says(t, "Chef de projet Data")));
ok("… mais ni « Data Analyst », ni un chef de projet sans domaine, ni un autre domaine", !says("Data Analyst", "Chef de projet Data") && !says("Chef de projet", "Chef de projet Data") && !says("Chef de projet marketing", "Chef de projet Data") && !says("Data Engineer", "Chef de projet Data"));
ok("« Chef de projet IT » accepte informatique, digital, SI, système d'information, web et « IT Project Manager »", ["IT Project Manager", "Chef de projet informatique", "Chargé de projet digital", "Chef de projet SI", "Chef de projet Système d'Information", "Responsable de projet web"].every((t) => says(t, "Chef de projet IT")));
ok("… mais pas BTP, marketing ni événementiel", !says("Chef de projet BTP", "Chef de projet IT") && !says("Chef de projet marketing", "Chef de projet IT") && !says("Chargé de projet événementiel", "Chef de projet IT"));
ok("un domaine hors des groupes doit être écrit tel quel : « Chef de projet marketing »", says("Chargée de projet marketing digital", "Chef de projet marketing") && !says("Chef de projet digital", "Chef de projet marketing"));

// ---------- « Product Owner » ----------
ok("« Product Owner » : product manager, chef de produit, responsable produit ; pas « Product Marketing Manager » ni un chef de projet", ["Product Manager", "Data Product Owner", "Chef de produit digital", "Responsable produit"].every((t) => says(t, "Product Owner")) && !says("Product Marketing Manager", "Product Owner") && !says("Chef de projet", "Product Owner"));
ok("la preuve de domaine : « Chef de projet » nu en exige une, « Chef de projet Data » non, « Product Owner » (métier du numérique) non, « Chef de produit » oui",
  familyMatch("Chef de projet", "Chef de projet")?.needsDomain === true && familyMatch("Chargé de projet data", "Chef de projet Data")?.needsDomain === false
  && familyMatch("Product Owner", "Product Owner")?.needsDomain === false && familyMatch("Chef de produit alimentaire", "Product Owner")?.needsDomain === true);

// ---------- Les autres familles ----------
ok("comptabilité, paie, RH, achats, recrutement, administratif : les équivalents sont reconnus, les voisins éloignés non",
  says("Assistant comptable", "Comptable") && says("Gestionnaire comptable", "Comptable") && !says("Responsable financier", "Comptable")
  && says("Assistant paie", "Gestionnaire de paie") && says("Chargée de ressources humaines", "Assistant RH") && says("Gestionnaire RH", "Assistant RH") && !says("Responsable recrutement international", "Assistant RH")
  && says("Chargé d'achats", "Acheteur") && says("Acheteuse", "Acheteur") && says("Recruteuse IT", "Chargé de recrutement")
  && says("Assistante administrative", "Assistant administratif") && says("Gestionnaire administratif", "Assistant administratif") && !says("Assistant commercial", "Assistant administratif"));
ok("un domaine précisé reste exigé : « Comptable fournisseurs » n'accepte pas « Assistant comptable »", !says("Assistant comptable", "Comptable fournisseurs") && says("Comptable fournisseurs", "Comptable fournisseurs"));

// ---------- Le filtre large « adapté à mon profil » ----------
ok("« PMO » et « Chef de produit » ne partagent aucun mot avec leur poste, mais ne sont plus masqués comme « éloignés »", sameFamily("PMO", "Chef de projet") && sameFamily("Chef de produit", "Product Owner") && titleMatchesRoles("PMO", ["Chef de projet"]) && titleMatchesRoles("Chef de produit digital", ["Product Owner"]));
ok("… et un métier sans rapport reste éloigné", !titleMatchesRoles("Cuisinier", ["Chef de projet"]) && !sameFamily("Cuisinier", "Chef de projet") && !sameFamily("Chef de projet", "Data Analyst"));

// ---------- Les titres voisins envoyés aux sites ----------
const ROLES = ["assistant chef de projet", "Chef de projet Data", "Chef de projet", "Chef de projet IT", "Product Owner"];
{
  const q = familyQueries(ROLES);
  ok("jamais plus que la limite, jamais un poste déjà saisi, jamais deux fois la même requête", q.length <= MAX_FAMILY_VARIANTS && new Set(q.map((x) => titleTokens(x).join(" "))).size === q.length && !q.some((x) => ROLES.some((r) => titleTokens(r).join(" ") === titleTokens(x).join(" "))), q.join(" | "));
  ok("les titres voisins portent le domaine saisi : « Chargé de projet data » et « … it », à tour de rôle (pas tous ceux de « data » d'abord)", q[0] === "chargé de projet data" && q[1] === "chargé de projet it", q.join(" | "));
  ok("chaque famille a sa part : « Product Owner » reçoit aussi un titre voisin", q.some((x) => /product manager|chef de produit|responsable produit/.test(x)), q.join(" | "));
  ok("aucun titre voisin d'un poste qui n'est pas d'une famille : « Data Analyst » ne change rien", familyQueries(["Data Analyst", "consultant SI"]).length === 0);
  const solo = familyQueries(["Chef de projet"]);
  ok("« Chef de projet » seul (sans domaine) : les titres voisins seuls, du plus courant au plus rare", solo[0] === "chargé de projet" && solo.includes("project manager") && !solo.includes("chef de projet"), solo.join(" | "));
  ok("un poste sans famille ni poste vide ne casse rien", familyQueries([]).length === 0 && familyQueries(["", "   "]).length === 0);
}
done();
