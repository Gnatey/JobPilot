// Lecture de HTML sans cheerio (23 décembre 2026) : cheerio 1.2.0 dépendait de versions de parse5, htmlparser2 et domutils touchées par des
// failles de déni de service, sans version corrigée compatible ; `npm audit` faisait échouer la vérification « failles » de GitHub à chaque envoi.
// Ces tests figent le comportement qu'avaient les appels cheerio remplacés (pages d'annonces, e-mails). Sans réseau.
import { readFileSync } from "node:fs";
import { ok, done } from "./helpers";
import { attr, body, byTag, findAll, fragmentText, parseHtml, removeTags, text } from "../lib/html";
import { bodyText, plainText } from "../lib/mail-body";
import { readOffer } from "../lib/fetch-offer";

const page = `<!doctype html><html><head><title>Data Analyst H/F</title><style>.x{color:red}</style>
<script type="application/ld+json">{"@type":"JobPosting","title":"Data Analyst","datePosted":"2026-12-20","description":"<p>SQL &amp; <b>Power BI</b></p>"}</script></head>
<body><nav>Menu</nav><main><h1 id="t">Data Analyst</h1><p class="d">Missions : SQL, <b>Power BI</b>, émojis 😀</p><a href="/postuler?x=1&amp;y=2">Postuler</a></main><footer>Pied</footer></body></html>`;

const doc = parseHtml(page);
ok("text() met bout à bout tous les nœuds texte, entités décodées", text(byTag(doc, "p")) === "Missions : SQL, Power BI, émojis 😀");
ok("attr() lit un attribut, entités décodées", attr(byTag(doc, "a")[0], "href") === "/postuler?x=1&y=2");
ok("findAll() trouve le bloc JSON-LD par son type", findAll(doc, (n) => n.tagName === "script" && attr(n, "type") === "application/ld+json").length === 1);
ok("fragmentText() : texte d'une description HTML de JSON-LD", fragmentText("<p>SQL &amp; <b>Power BI</b></p>") === "SQL & Power BI");
ok("plusieurs éléments : leurs textes mis bout à bout (comme $(\"li\").text())", text(byTag(parseHtml("<ul><li>A</li><li>B</li></ul>"), "li")) === "AB");
removeTags(doc, "script", "style", "nav", "footer");
ok("removeTags() retire les balises et tout leur contenu", !text(body(doc)).includes("Menu") && !text(body(doc)).includes("Pied") && !text(doc).includes("color:red"));
ok("body existe toujours, même sans balise <body> dans la source", text(body(parseHtml("<p>seul</p>"))) === "seul");
ok("le contenu d'un <template> est lu (comme cheerio)", text(body(parseHtml("<body><template><p>tpl</p></template>fin</body>"))) === "tplfin");
ok("entrée vide ou illisible : pas d'erreur", text(body(parseHtml(""))) === "" && fragmentText(undefined as unknown as string) === "");

// E-mail Gmail : adresse des liens écrite entre crochets, styles et scripts retirés
const part = (html: string) => ({ mimeType: "text/html", body: { data: Buffer.from(html).toString("base64url") } });
const mail = bodyText(part(`<html><head><style>p{}</style></head><body><p>Nouvelle offre :</p><a href="https://exemple.fr/offre/1">Data Analyst</a><script>x()</script></body></html>`));
ok("e-mail : lien suivi de son adresse, sans le style ni le script", mail === "Nouvelle offre :Data Analyst [https://exemple.fr/offre/1]", mail);
ok("e-mail : un lien relatif ou mailto n'est pas recopié", !bodyText(part(`<body><a href="mailto:a@b.fr">x</a><a href="/y">y</a></body>`)).includes("["));
ok("e-mail de recruteur : le texte brut passe avant le HTML", plainText({ parts: [{ mimeType: "text/plain", body: { data: Buffer.from("Bonjour").toString("base64url") } }, part("<p>HTML</p>")] }) === "Bonjour");
ok("e-mail de recruteur : HTML sans head ni script", plainText(part("<html><head><title>T</title></head><body>Merci <script>z</script></body></html>")).trim() === "Merci");

// Page d'annonce complète : JSON-LD préféré, date de publication lue
const long = "Missions détaillées ".repeat(20);
const ldPage = page.replace("SQL &amp; <b>Power BI</b>", long);
const read = await readOffer("https://exemple.fr/offre/1", async () => ({ status: 200, body: ldPage }));
ok("readOffer : le texte vient du JSON-LD", !!read.text && read.text.startsWith("Data Analyst") && read.text.includes("Missions détaillées"), read.text?.slice(0, 80));
const noLd = `<html><body><nav>menu</nav><article>${"Annonce complète, ".repeat(30)}</article><footer>pied</footer></body></html>`;
const r2 = await readOffer("https://exemple.fr/offre/2", async () => ({ status: 200, body: noLd }));
ok("readOffer sans JSON-LD : texte de <article>, sans menu ni pied", !!r2.text && r2.text.startsWith("Annonce complète") && !r2.text.includes("menu") && !r2.text.includes("pied"));

const src = readFileSync("package.json", "utf8");
ok("cheerio n'est plus une dépendance", !/"cheerio"/.test(src));
ok("aucun fichier de lib/ n'importe cheerio", !/from "cheerio"/.test(readFileSync("lib/fetch-offer.ts", "utf8") + readFileSync("lib/mail-body.ts", "utf8")));

done();
