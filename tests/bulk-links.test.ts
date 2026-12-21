import fs from "node:fs";
import { ok, done } from "./helpers";
import { parseLinks, linkKey, MAX_LINKS } from "../lib/bulk-links";

// Ses vrais messages (20 décembre 2026) : un lien seul, une annonce transférée de HelloWork, deux liens Indeed avec leur titre sur la ligne d'avant (chacun collé deux fois), un lien LinkedIn
const SAMPLE = `[04:02, 18/12/2026] Lady_J: https://careers.keolis.com/BORDEAUX/job/Bordeaux-Data-Analyst-FH-33000/1465618433
[11:21, 18/12/2026] Lady_J: Annonce transférée depuis Hellowork : Data Analyst - Bi - Power Bi & SQL H/F • Klanik • Toulouse - 31 • CDI. Pour accéder à l'offre et postuler, copiez ce lien dans votre navigateur : https://www.hellowork.com/fr-fr/emplois/86581223.html?utm_medium=appmobile&utm_source=hellowork&utm_campaign=transfert-ios&utm_term=86581223
[15:34, 18/12/2026] Lady_J: Data Engineer IA - F/H
https://fr.indeed.com/viewjob?jk=de86e3127c550a32&from=appshareios
https://fr.indeed.com/viewjob?jk=de86e3127c550a32&from=appshareios
[15:36, 18/12/2026] Lady_J: CDD Data Analyst SIRH et Interfaces
https://fr.indeed.com/viewjob?jk=3e0ee77d589c785e&from=appshareios
https://fr.indeed.com/viewjob?jk=3e0ee77d589c785e&from=appshareios
[10:43, 20/12/2026] Lady_J: https://www.linkedin.com/jobs/view/4502974015/`;

const r = parseLinks(SAMPLE);
ok("ses messages : 5 liens, les deux liens collés deux fois ne comptent qu'une fois", r.links.length === 5 && r.over === 0, JSON.stringify(r.links.map((l) => l.url)));
ok("l'en-tête WhatsApp n'entre jamais dans un poste", r.links.every((l) => !/Lady_J|\d{2}\/\d{2}\/\d{4}/.test(l.title + l.company)));
ok("un lien seul n'a pas de poste inventé", r.links[0].url.includes("keolis") && r.links[0].title === "" && r.links[4].title === "");
ok("« Annonce transférée depuis Hellowork » : le poste et l'entreprise sont lus, le lien garde son adresse complète", r.links[1].title === "Data Analyst - Bi - Power Bi & SQL H/F" && r.links[1].company === "Klanik" && r.links[1].url.startsWith("https://www.hellowork.com/fr-fr/emplois/86581223.html"));
ok("le texte de la ligne d'avant donne le poste du lien Indeed qui suit", r.links[2].title === "Data Engineer IA - F/H" && r.links[3].title === "CDD Data Analyst SIRH et Interfaces", JSON.stringify(r.links.map((l) => l.title)));
ok("le titre d'un lien ne passe pas au lien suivant", r.links[3].title !== r.links[2].title && r.links[4].title === "");
ok("l'adresse Indeed garde son identifiant (jk) et perd « from=appshareios » à la comparaison seulement", linkKey("https://fr.indeed.com/viewjob?jk=abc&from=appshareios") === linkKey("https://fr.indeed.com/viewjob?from=x&jk=abc") && linkKey("https://fr.indeed.com/viewjob?jk=abc") !== linkKey("https://fr.indeed.com/viewjob?jk=abd"));
ok("« www », barre finale, fragment, majuscules et paramètres de suivi ne font pas deux liens", linkKey("https://www.linkedin.com/jobs/view/4502974015/#top") === linkKey("https://linkedin.com/jobs/view/4502974015?utm_source=x"));
ok("deux offres d'un même site restent deux liens (l'identifiant fait la différence)", parseLinks("https://a.fr/emploi/1\nhttps://a.fr/emploi/2").links.length === 2);

// ponctuation et formes de collage
ok("un lien dans une phrase perd la ponctuation finale, entre parenthèses ou crochets aussi", (() => {
  const x = parseLinks("Regarde ça (https://a.fr/emploi/1). Et aussi [https://b.fr/job/2], merci !").links.map((l) => l.url);
  return x.join() === "https://a.fr/emploi/1,https://b.fr/job/2";
})());
ok("plusieurs liens sur une ligne sont tous pris", parseLinks("https://a.fr/1 https://b.fr/2 https://c.fr/3").links.length === 3);
ok("le poste écrit à côté d'une ligne à plusieurs liens ne sert qu'au premier", (() => { const x = parseLinks("Chef de projet data https://a.fr/1 https://b.fr/2").links; return x[0].title === "Chef de projet data" && x[1].title === ""; })());
ok("un texte qui n'est pas un poste (consigne, invitation à copier) n'en devient pas un", parseLinks("Pour accéder à l'offre, copiez ce lien dans votre navigateur :\nhttps://a.fr/1").links[0].title === "");
ok("un texte trop long n'est pas pris pour un poste", parseLinks(`${"mot ".repeat(40)}\nhttps://a.fr/1`).links[0].title === "");
ok("seuls http et https sont lus (jamais javascript:, mailto:, ftp:)", parseLinks("javascript:alert(1) mailto:a@b.fr ftp://x.fr/f http://ok.fr/1 https://ok.fr/2").links.map((l) => l.url).join() === "http://ok.fr/1,https://ok.fr/2");
ok("texte vide, absent ou sans lien : rien", parseLinks("").links.length === 0 && parseLinks("juste du texte, aucun lien ici").links.length === 0 && parseLinks(undefined as unknown as string).links.length === 0);
ok("retours à la ligne Windows et lignes vides acceptés", parseLinks("https://a.fr/1\r\n\r\nhttps://b.fr/2\r\n").links.length === 2);

// plafond
const many = Array.from({ length: MAX_LINKS + 7 }, (_, i) => `https://site.fr/emploi/${i}`).join("\n");
const cap = parseLinks(many);
ok("au plus 40 liens par collage, le reste est compté", MAX_LINKS === 40 && cap.links.length === 40 && cap.over === 7);
ok("la liste vue au-delà du plafond ne reprend pas deux fois le même lien", parseLinks(`${many}\n${many}`).links.length === 40);

// pas de réseau, pas de module serveur (la page l'importe côté navigateur)
const src = fs.readFileSync("lib/bulk-links.ts", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
ok("le module n'importe rien (il est lu côté navigateur : un import serveur casserait la construction)", !/^\s*import /m.test(src) && !/fetch\(|process\.env/.test(src));

done();
