// Alerte Indeed du 19 décembre 2026 : l'IA gratuite avait recollé les entreprises sur les mauvais intitulés
// (« Product Owner IA » = Eddyfi alors que c'est ALTEN ; « UTPA » = Open SAS alors que c'est Eddyfi).
// Le texte de l'e-mail est reconstitué avec la structure de celui de la vraie alerte (entreprise et ville collées, un lien après chaque intitulé), liens inventés.
import { readFileSync } from "node:fs";
import { ok, done } from "./helpers";
import { alignAlertOffers, parseGlued, fold, type AlertItem } from "../lib/alert-align";

const read = (f: string) => readFileSync(f, "utf8");
const link = (n: number) => `https://fr.indeed.com/rc/clk?jk=job${n}&tk=abc`;
const card = (n: number, title: string, rest: string) => `${title} [${link(n)}] ${rest}`;
const BODY = [
  "De 55 000 € à 61 000 € par an. METALINE est une ESN spécialisée dans l’infogérance… ͏­ ͏­ ͏­ ͏­ ͏­ ͏­",
  "Rechercher [https://fr.indeed.com/] Connexion [https://secure.indeed.com/auth] 10 nouveaux emplois Product OwnerCes annonces correspondent à l'alerte Emploi que vous avez enregistrée ¹",
  card(1, "Scrum Master / Proxy PO – Cloud hybride (H/F/X) - Montpellier", "MetalineMontpellier (34)De 55 000 € à 61 000 € par anil y a 1 jour"),
  card(2, "Data Product Owner H/F", "GeodisLevallois-Perret (92)Publié à l'instant"),
  card(3, "Product Owner", "EniLevallois-Perret (92)Publié à l'instant"),
  card(4, "Data product owner F/H", "EnedisCourbevoie (92)De 50 000 € à 72 000 € par anEmployeur réactifil y a 2 jours"),
  card(5, "Responsable de produits - Product Owner UTPA", "Eddyfi TechnologiesVillebon-sur-Yvette (91)Candidature simplifiéePublié à l'instant"),
  card(6, "Product Owner IA", "ALTENBoulogne-Billancourt (92)De 40 000 € à 50 000 € par anCandidature simplifiéePublié à l'instant"),
  card(7, "Product Owner Station AI (ML Ops) - CortAIx Factory F/H", "ThalesIssy-les-Moulineaux (92)Publié à l'instant"),
  card(8, "PRODUCT OWNER (F/H)", "ConsertoSaint-Herblain (44)De 45 000 € à 55 000 € par anil y a 1 jour"),
  card(9, "Product Owner expérimenté en Banque", "Open SASLevallois-Perret (92)Candidature simplifiéePublié à l'instant"),
  card(10, "Lead Product Owner - Cyber Threat Intelligence F/H", "Orange CyberdefenseLyon (69)il y a 1 jour"),
  "Afficher tous les emplois [https://fr.indeed.com/jobs] Gérer cette alerte Emploi [https://fr.indeed.com/alert]",
].join(" ");

const o = (n: number, title: string, company: string, location: string, snippet = ""): AlertItem => ({ title, company, location, url: link(n), snippet });
const GOOD: AlertItem[] = [
  o(1, "Scrum Master / Proxy PO – Cloud hybride (H/F/X) - Montpellier", "Metaline", "Montpellier (34)"),
  o(2, "Data Product Owner H/F", "Geodis", "Levallois-Perret (92)"),
  o(3, "Product Owner", "Eni", "Levallois-Perret (92)"),
  o(4, "Data product owner F/H", "Enedis", "Courbevoie (92)"),
  o(5, "Responsable de produits - Product Owner UTPA", "Eddyfi Technologies", "Villebon-sur-Yvette (91)"),
  o(6, "Product Owner IA", "ALTEN", "Boulogne-Billancourt (92)"),
  o(7, "Product Owner Station AI (ML Ops) - CortAIx Factory F/H", "Thales", "Issy-les-Moulineaux (92)"),
  o(8, "PRODUCT OWNER (F/H)", "Conserto", "Saint-Herblain (44)"),
  o(9, "Product Owner expérimenté en Banque", "Open SAS", "Levallois-Perret (92)"),
  o(10, "Lead Product Owner - Cyber Threat Intelligence F/H", "Orange Cyberdefense", "Lyon (69)"),
];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/* ---- 1. Le cas de Juliana : deux offres avec l'entreprise d'une autre ---- */
const scrambled = GOOD.map((x) => ({ ...x }));
scrambled[5] = { ...scrambled[5], company: "Eddyfi Technologies", location: "Villebon-sur-Yvette (91)", url: link(5), snippet: "Responsable de produits, ultrasons" }; // « Product Owner IA » avec Eddyfi
scrambled[4] = { ...scrambled[4], company: "Open SAS", location: "Levallois-Perret (92)", url: link(9), snippet: "Product Owner expérimenté en banque" }; // « UTPA » avec Open SAS
const r = alignAlertOffers(scrambled, BODY);
ok("« Product Owner IA » redevient ALTEN, Boulogne-Billancourt (92)", r.offers[5].company === "ALTEN" && r.offers[5].location === "Boulogne-Billancourt (92)", JSON.stringify(r.offers[5]));
ok("« Product Owner UTPA » redevient Eddyfi Technologies, Villebon-sur-Yvette (91)", r.offers[4].company === "Eddyfi Technologies" && r.offers[4].location === "Villebon-sur-Yvette (91)", JSON.stringify(r.offers[4]));
ok("chaque offre reprend l'adresse de SON intitulé (celle d'une autre offre est remplacée)", r.offers[5].url === link(6) && r.offers[4].url === link(5), `${r.offers[5].url} | ${r.offers[4].url}`);
ok("la phrase d'accroche venue du mélange est retirée", r.offers[5].snippet === "" && r.offers[4].snippet === "");
ok("les huit autres offres ne bougent pas (Conserto n'est pas prise pour « Data product owner F/H »)", [0, 1, 2, 3, 6, 7, 8, 9].every((i) => same(r.offers[i], GOOD[i])), JSON.stringify(r.offers.map((x) => x.company)));
ok("bilan : 2 corrigées, rien de vidé, 2 adresses remises", r.fixed === 2 && r.blanked === 0 && r.relinked === 2, JSON.stringify({ f: r.fixed, b: r.blanked, l: r.relinked }));

/* ---- 2. Une lecture juste n'est jamais touchée, quel que soit l'ordre de la liste ---- */
const clean = alignAlertOffers(GOOD, BODY);
ok("lecture juste : rien ne change", same(clean.offers, GOOD) && clean.fixed === 0 && clean.blanked === 0 && clean.relinked === 0);
const reversed = [...GOOD].reverse();
ok("lecture juste dans le désordre (Conserto avant Enedis) : rien ne change", same(alignAlertOffers(reversed, BODY).offers, reversed));
ok("l'entrée n'est pas modifiée", same(scrambled[5].company, "Eddyfi Technologies"));

/* ---- 3. Ce qui ne peut pas être vérifié reste tel quel ---- */
const unknown = [{ ...GOOD[5], title: "Titre absent de l'e-mail", company: "Zorglub", location: "Mars" }];
ok("intitulé introuvable dans le texte : jamais contrôlé", same(alignAlertOffers(unknown, BODY).offers, unknown));
ok("rien à lire : même liste rendue", alignAlertOffers(GOOD, "").offers === GOOD && alignAlertOffers([], BODY).offers.length === 0);

/* ---- 4. Autre mise en page, entreprise non collée : vidée plutôt que fausse ---- */
const LI = `Data Analyst [https://www.linkedin.com/jobs/view/11] Acme · Paris (Hybride) Business Analyst [https://www.linkedin.com/jobs/view/22] Zeta · Lyon (Sur site) Voir tous les emplois`;
const liGood: AlertItem[] = [
  { title: "Data Analyst", company: "Acme", location: "Paris", url: "https://www.linkedin.com/jobs/view/11", snippet: "" },
  { title: "Business Analyst", company: "Zeta", location: "Lyon", url: "https://www.linkedin.com/jobs/view/22", snippet: "" },
];
ok("autre site, lecture juste : rien ne change", same(alignAlertOffers(liGood, LI).offers, liGood));
const liBad: AlertItem[] = [{ ...liGood[0], company: "Zeta", location: "Lyon" }, { ...liGood[1], company: "Acme", location: "Paris" }];
const lb = alignAlertOffers(liBad, LI);
ok("entreprises permutées sur un site non collé : entreprise, lieu et accroche vidés (jamais une entreprise fausse)", lb.offers.every((x) => x.company === "" && x.location === "" && x.snippet === "") && lb.blanked === 2 && lb.fixed === 0, JSON.stringify(lb.offers));
ok("les intitulés et les adresses de ces offres restent", lb.offers[0].title === "Data Analyst" && lb.offers[0].url === liGood[0].url);
const liPlace = [{ ...liGood[0], location: "Île-de-France" }, liGood[1]];
ok("entreprise juste, lieu plus général que le texte et illisible en code : gardé tel quel", same(alignAlertOffers(liPlace, LI).offers, liPlace));

/* ---- 5. Le lieu seul est contredit, le texte le dit ---- */
const placeOnly = GOOD.map((x) => ({ ...x }));
placeOnly[5] = { ...placeOnly[5], location: "Paris", snippet: "x" };
const po = alignAlertOffers(placeOnly, BODY);
ok("entreprise juste mais lieu faux : le lieu du texte le remplace", po.offers[5].company === "ALTEN" && po.offers[5].location === "Boulogne-Billancourt (92)" && po.fixed === 1, JSON.stringify(po.offers[5]));

/* ---- 6. Site qui écrit l'entreprise AVANT l'intitulé ---- */
const BEFORE = `Acme Paris Data Analyst [https://x.test/1] Zeta Lyon Business Analyst [https://x.test/2] Gamma Nice Sales Analyst [https://x.test/3] Delta Metz Product Analyst [https://x.test/4] Fin`;
const bGood: AlertItem[] = [
  { title: "Data Analyst", company: "Acme", location: "Paris", url: "https://x.test/1", snippet: "" },
  { title: "Business Analyst", company: "Zeta", location: "Lyon", url: "https://x.test/2", snippet: "" },
  { title: "Sales Analyst", company: "Gamma", location: "Nice", url: "https://x.test/3", snippet: "" },
  { title: "Product Analyst", company: "Delta", location: "Metz", url: "https://x.test/4", snippet: "" },
];
ok("entreprise écrite avant l'intitulé, lecture juste : rien ne change", same(alignAlertOffers(bGood, BEFORE).offers, bGood));
const bBad = [{ ...bGood[0], company: "Zeta", location: "Lyon" }, ...bGood.slice(1)];
ok("entreprise écrite avant l'intitulé, entreprise d'une autre offre : vidée", alignAlertOffers(bBad, BEFORE).offers[0].company === "" && alignAlertOffers(bBad, BEFORE).offers[1].company === "Zeta");

/* ---- 7. Lecture du collé « EntrepriseLieu (dép) » ---- */
const g = (s: string) => JSON.stringify(parseGlued(s));
ok("ALTENBoulogne-Billancourt (92)", g("ALTENBoulogne-Billancourt (92)De 40 000 €") === JSON.stringify({ company: "ALTEN", location: "Boulogne-Billancourt (92)" }), g("ALTENBoulogne-Billancourt (92)"));
ok("Open SASLevallois-Perret (92)", g("Open SASLevallois-Perret (92)Candidature") === JSON.stringify({ company: "Open SAS", location: "Levallois-Perret (92)" }), g("Open SASLevallois-Perret (92)"));
ok("Eddyfi TechnologiesVillebon-sur-Yvette (91)", g("Eddyfi TechnologiesVillebon-sur-Yvette (91)") === JSON.stringify({ company: "Eddyfi Technologies", location: "Villebon-sur-Yvette (91)" }));
ok("Orange CyberdefenseLyon (69) / ThalesIssy-les-Moulineaux (92) / ConsertoSaint-Herblain (44)",
  parseGlued("Orange CyberdefenseLyon (69)")?.company === "Orange Cyberdefense" && parseGlued("ThalesIssy-les-Moulineaux (92)")?.location === "Issy-les-Moulineaux (92)" && parseGlued("ConsertoSaint-Herblain (44)")?.company === "Conserto");
ok("sans département ou sans séparation : null (jamais de devinette)", parseGlued("Acme · Paris Hybride") === null && parseGlued("ACME (75)") === null && parseGlued("Capgemini (92)") === null);
ok("fold : un caractère donne un caractère (les positions restent)", fold("Île-de-France  É") .length === "Île-de-France  É".length && fold("ÉCOLE") === "ecole");

/* ---- 8. Branché dans la lecture des alertes, avec une fausse IA qui se trompe comme la vraie ---- */
const env = process.env as Record<string, string | undefined>;
env.GROQ_API_KEY = "q"; delete env.GEMINI_API_KEY; delete env.MISTRAL_API_KEY; delete env.ANTHROPIC_API_KEY; delete env.AI_PROVIDER; delete env.AI_MAIN_CHAIN;
env.GROQ_API_BASE = "http://groq.test/openai/v1"; env.AI_FAST_CHAIN = "groq";
let asked = "";
(globalThis as unknown as { fetch: unknown }).fetch = async (_url: string, init: { body: string }) => {
  asked = init.body;
  const body = { choices: [{ message: { content: JSON.stringify({ offers: scrambled }) }, finish_reason: "stop" }] };
  return { ok: true, status: 200, headers: { get: () => null }, json: async () => body, text: async () => JSON.stringify(body) };
};
const { extractAlertOffers } = await import("../lib/ai");
const got = await extractAlertOffers("Indeed <donotreply@jobalert.indeed.com>", "Product Owner à Geodis. 5 offres d'emploi supplémentaires", BODY);
ok("extractAlertOffers rend les offres corrigées", got.length === 10 && got[5].company === "ALTEN" && got[4].company === "Eddyfi Technologies" && got[5].url === link(6), JSON.stringify(got.map((x) => x.company)));
ok("la consigne dit à l'IA de prendre l'entreprise à côté de l'intitulé et d'en laisser vide plutôt que de prendre celle d'à côté", /JUSTE À CÔTÉ/.test(asked) && /laisse-la vide/.test(asked));
const ai = read("lib/ai.ts");
ok("lib/ai.ts appelle le contrôle sur la réponse de l'IA", /import \{ alignAlertOffers \} from "\.\/alert-align"/.test(ai) && /alignAlertOffers\(r\.offers\.filter\(\(o\) => o\.title\), body\)/.test(ai));
const lib = read("lib/alert-align.ts");
ok("le contrôle est de la logique pure : aucun import, aucun appel réseau ni base", !/^import /m.test(lib) && !/fetch\(|supabase/i.test(lib));
done();
