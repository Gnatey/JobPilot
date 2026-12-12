// Intitulé « poste + lieu + contrat » (13 décembre 2026) : « Chef de Projet SI / Data Junior » et « Chef de Projet SI / Data Junior – Brest 29 – CDI – F/H »
// (la capture de Suivi de Juliana, CAPOLEA 81 % et 76 %) sont la même annonce. Logique pure, aucun réseau.
import { roleTitle, compatibleRoles, titleKey, findDuplicates, type DupItem } from "../lib/offer-dups";
import { findAppDuplicates, extras, preChecked, type DupLine } from "../lib/app-dups";
import { suiviStatusFor, type SuiviLine } from "../lib/offers-todo";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ok, done } from "./helpers";

const src = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
const SHORT = "Chef de Projet SI / Data Junior";
const LONG = "Chef de Projet SI / Data Junior – Brest 29 – CDI – F/H";

// ---------- roleTitle : ce qui est le poste, ce qui n'en est pas ----------
{
  const l = roleTitle(LONG), s = roleTitle(SHORT);
  ok("AVANT : `titleKey` donnait deux clés (cause du doublon non repéré)", titleKey(SHORT) !== titleKey(LONG));
  ok("`titleKey` reste inchangé pour les autres usages (lieu et contrat gardés)", titleKey(LONG) === "chefdeprojetsidatajuniorbrest29cdi");
  ok("le lieu, le contrat et « F/H » sortent de la clé", l.key === s.key && l.key === "chefdeprojetsidatajunior");
  ok("le lieu et le contrat sont rangés à part", l.place === "brest29" && l.contract === "cdi" && s.place === "" && s.contract === "");
  ok("séparateurs « - », « — » et « | » comme « – »", roleTitle("Data Analyst - Paris 75 | CDD — H/F").key === "dataanalyst");
  ok("lieu ou contrat entre parenthèses", roleTitle("Data Analyst (Paris 75)").key === "dataanalyst" && roleTitle("Data Analyst (CDI) (H/F)").contract === "cdi");
  ok("code postal à 5 chiffres, lieu avec parenthèses", roleTitle("BI Developer – Paris 75008").place === "paris75008" && roleTitle("BI Developer – Lyon (69)").place === "lyon69");
  ok("contrat avec durée", roleTitle("Data Analyst – CDD 12 mois").contract === "cdd12mois" && roleTitle("Data Analyst – CDD 12 mois").key === "dataanalyst");
  ok("télétravail, Île-de-France : sortent de la clé", roleTitle("Data Analyst – Full Remote").key === "dataanalyst" && roleTitle("Data Analyst – Île-de-France – CDI").key === "dataanalyst");
  ok("une PRÉCISION du poste reste dans la clé (« Marketing », « Data Services Factory »)",
    roleTitle("Data Analyst – Marketing").key === "dataanalystmarketing" && roleTitle("Data Analyst - Data Services Factory (F/H)").key !== roleTitle("Data Analyst").key);
  ok("une année n'est pas un lieu", roleTitle("Data Analyst – 2026").key === "dataanalyst2026");
  ok("le premier morceau est toujours gardé, même s'il ressemble à un contrat", roleTitle("CDI – Data Analyst").key === "cdidataanalyst");
  ok("intitulé vide : clé vide", roleTitle("").key === "" && roleTitle("   ").key === "");
  // lieu de la ligne
  ok("sans la colonne lieu, « – Lyon » reste dans la clé", roleTitle("Data Analyst – Lyon").key === "dataanalystlyon");
  ok("avec la colonne lieu (« Lyon 3e »), « – Lyon » est le lieu", roleTitle("Data Analyst – Lyon", "Lyon 3e").key === "dataanalyst" && roleTitle("Data Analyst – Lyon", "Lyon 3e").place === "lyon");
  ok("un morceau qui CONTIENT le lieu reste le poste (« Orange Lyon »)", roleTitle("Data Analyst – Orange Lyon", "Lyon").key === "dataanalystorangelyon");
}

// ---------- compatibleRoles ----------
{
  const c = (a: string, b: string, la?: string, lb?: string) => compatibleRoles(roleTitle(a, la), roleTitle(b, lb));
  ok("avec et sans suffixe : même poste", c(SHORT, LONG));
  ok("deux lieux différents dans l'intitulé : deux offres", !c("Data Analyst – Paris 75", "Data Analyst – Lyon 69"));
  ok("deux contrats différents : deux offres", !c("Data Analyst – CDI", "Data Analyst – CDD"));
  ok("un lieu absent d'un côté ne sépare rien", c("Data Analyst – Paris 75", "Data Analyst"));
  ok("« Paris 75 » et « Paris 75008 » : même lieu", c("Data Analyst – Paris 75", "Data Analyst – Paris 75008"));
  ok("précisions différentes : deux postes", !c("Data Analyst – Marketing", "Data Analyst – Finance"));
  ok("clé vide : jamais compatible", !c("", ""));
}

// ---------- Suivi : le cas de la capture ----------
let n = 0;
const line = (title: string, status: string, score: number | null, over: Partial<DupLine> = {}): DupLine => ({
  id: `l${++n}`, offer_id: `o${n}`, title, company: "CAPOLEA", location: null, status, score, applied_at: status === "a_postuler" ? null : "2026-12-10T10:00:00Z",
  contact: null, salary: null, notes: null, last_email_at: null, created_at: "2026-12-10T10:00:00Z", ...over,
});
{
  const a = line(SHORT, "a_postuler", 81), b = line(LONG, "postule", 76);
  const g = findAppDuplicates([a, b]);
  ok("CAPOLEA : « À postuler » 81 % et « Postulé » 76 % forment UN groupe de doublons", g.length === 1 && g[0].items.length === 2 && g[0].reason === "title");
  ok("la ligne « Postulé » est gardée (la plus avancée)", g[0].keepId === b.id);
  ok("la ligne « À postuler » nue est proposée et cochée d'office", extras(g[0]).length === 1 && extras(g[0])[0].id === a.id && preChecked(g[0]).length === 1);
}
{
  const a = line("Data Analyst – Paris 75 – CDI", "postule", 70), b = line("Data Analyst – Lyon 69 – CDI", "postule", 70);
  ok("Paris et Lyon dans l'intitulé : deux candidatures, aucun doublon", findAppDuplicates([a, b]).length === 0);
  const c = line("Data Analyst – CDI", "postule", 70), d = line("Data Analyst – CDD", "postule", 70);
  ok("CDI et CDD dans l'intitulé : aucun doublon", findAppDuplicates([c, d]).length === 0);
  const e = line("Data Analyst", "a_postuler", 70), f = line("Data Analyst – Paris 75", "postule", 70), g = line("Data Analyst – Lyon 69", "postule", 70);
  const r = findAppDuplicates([e, f, g]);
  ok("une ligne SANS lieu ne relie pas deux lignes de villes différentes", r.every((x) => !(x.items.some((l) => l.id === f.id) && x.items.some((l) => l.id === g.id))));
  ok("…mais elle est rapprochée d'une des deux", r.length === 1 && r[0].items.length === 2);
}
{
  const a = line(SHORT, "refuse", 81), b = line(LONG, "postule", 76);
  ok("une ligne close n'est toujours jamais comparée", findAppDuplicates([a, b]).length === 0);
  const far = line(SHORT, "postule", 80, { applied_at: "2026-06-01T10:00:00Z" });
  ok("deux envois à plus de 90 jours : toujours deux candidatures", findAppDuplicates([far, b]).length === 0);
  const other = line(LONG, "postule", 76, { company: "Autre société" });
  ok("entreprise différente : jamais un doublon", findAppDuplicates([line(SHORT, "postule", 80), other]).length === 0);
}
{
  // chaîne de dates : A et C sont à plus de 90 jours, B entre les deux : pas un seul groupe de trois
  const a = line("Data Analyst", "postule", 70, { applied_at: "2026-01-01T10:00:00Z" });
  const b = line("Data Analyst", "postule", 70, { applied_at: "2026-03-15T10:00:00Z" });
  const c = line("Data Analyst", "postule", 70, { applied_at: "2026-05-28T10:00:00Z" });
  const g = findAppDuplicates([a, b, c]);
  ok("A et C à plus de 90 jours ne sont jamais dans le même groupe, même reliées par B", g.every((x) => !(x.items.some((l) => l.id === a.id) && x.items.some((l) => l.id === c.id))));
}

// ---------- Offres & CV ----------
let k = 0;
const item = (title: string, company: string, over: Partial<DupItem> = {}): DupItem => ({
  key: `i${++k}`, kind: "app", title, company, href: `/x/${k}`, ad: null, score: null, at: `2026-12-${String(10 + (k % 15)).padStart(2, "0")}T10:00:00Z`, cv: 0, ...over,
} as DupItem);
{
  const g = findDuplicates([item(SHORT, "CAPOLEA"), item(LONG, "Capolea")]);
  ok("Offres & CV : le même poste avec et sans suffixe est un doublon SÛR", g.length === 1 && g[0].sure && g[0].items.length === 2);
  ok("Offres & CV : Paris et Lyon ne sont pas des doublons", findDuplicates([item("Data Analyst – Paris 75", "Atos"), item("Data Analyst – Lyon 69", "Atos")]).length === 0);
  ok("Offres & CV : CDI et CDD ne sont pas des doublons", findDuplicates([item("Data Analyst – CDI", "Atos"), item("Data Analyst – CDD", "Atos")]).length === 0);
  const a = item("Data Analyst", "Atos"), p = item("Data Analyst – Paris 75", "Atos"), l = item("Data Analyst – Lyon 69", "Atos");
  const r = findDuplicates([a, p, l]);
  ok("Offres & CV : une ligne sans lieu ne relie pas Paris et Lyon", r.every((x) => !(x.items.some((i) => i.key === p.key) && x.items.some((i) => i.key === l.key))) && r.length === 1);
  ok("Offres & CV : deux lieux d'une même entreprise ne finissent pas dans « à relire »", r.every((x) => x.sure));
}

// ---------- Offres déjà postulées qui reviennent ----------
{
  const offers = (title: string, location: string | null) => [{ id: "o1", decision: null, url: null, title, company: "CAPOLEA", location, created_at: "2026-12-10T10:00:00Z" }];
  const sent = (title: string, location: string | null): SuiviLine[] => [{ offer_id: null, status: "postule", url: null, title, company: "Capolea", location, applied_at: "2026-12-10", created_at: "2026-12-10T10:00:00Z" }];
  const norm = (u: string) => u;
  ok("offre analysée « sans suffixe » rapprochée de la ligne envoyée « avec suffixe »", suiviStatusFor(offers(SHORT, "Brest"), sent(LONG, null), new Map(), norm).get("o1") === "postule");
  ok("offre « avec suffixe » rapprochée de la ligne envoyée « sans suffixe »", suiviStatusFor(offers(LONG, null), sent(SHORT, null), new Map(), norm).get("o1") === "postule");
  ok("Paris dans l'intitulé de l'offre, Lyon dans celui de la ligne : pas rapprochées", !suiviStatusFor(offers("Data Analyst – Paris 75", null), sent("Data Analyst – Lyon 69", null), new Map(), norm).has("o1"));
  ok("CDI contre CDD : pas rapprochées", !suiviStatusFor(offers("Data Analyst – CDI", null), sent("Data Analyst – CDD", null), new Map(), norm).has("o1"));
}

// ---------- Câblage : les trois écrans passent par roleTitle ----------
{
  for (const f of ["lib/app-dups.ts", "lib/offer-dups.ts", "lib/offers-todo.ts"]) ok(`${f} compare les intitulés par roleTitle`, /roleTitle\(/.test(src(f)));
  ok("app-dups et offers-todo n'utilisent plus la clé exacte `titleKey`", !/titleKey\(/.test(src("lib/app-dups.ts").replace(/\/\*[\s\S]*?\*\//g, "")) && !/titleKey\(/.test(src("lib/offers-todo.ts")));
}

done();
