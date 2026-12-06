// CV maître en PDF (lib/master-pdf.ts, components/master-cv-sheet.tsx, components/master-cv-view.tsx, app/profil/cv-maitre, bouton de app/profil/page.tsx) :
// tout le parcours du profil, sans réduction ni choix, sans IA, sans rien de ce qui n'est pas le parcours. Sans réseau ni base.
import { readFileSync } from "node:fs";
import { ok, done } from "./helpers";
import { masterCounts, masterDoc, masterFileName } from "../lib/master-pdf";
import { EMPTY_PROFILE } from "../lib/empty-profile";
import type { Profile } from "../lib/types";

const read = (p: string) => readFileSync(p, "utf8"); // les tests tournent depuis la racine du dépôt

const exp = (n: number, bullets: number, start: string, end: string, extra: object = {}) => ({
  id: `e${n}`, company: `Société ${n}`, role: `Poste ${n}`, type: n % 2 ? "Alternance" : "CDI", sector: "Santé", location: "Paris", start, end,
  achievements: Array.from({ length: bullets }, (_, k) => ({ text: `Réalisation ${n}.${k} avec Power BI`, tags: ["SECRET_TAG"], sources: ["SECRET_SOURCE"] })), ...extra,
});

const profile: Profile = {
  ...EMPTY_PROFILE,
  identity: { name: "Juliana NIAPOH", email: "j@exemple.fr", phone: "+33 6 12 34 56 78", city: "Aubervilliers", mobility: "France entière", availability: "Immédiate",
    links: [{ label: "LinkedIn", url: "https://linkedin.com/in/j" }, { label: "GitHub", url: "https://github.com/j" }, { label: "Streamlit", url: "Streamlit" },
      { label: "Portfolio", url: "https://j.netlify.app" }, { label: "Kaggle", url: "https://kaggle.com/j" }, { label: "Malt", url: "https://malt.fr/j" }, { label: "Comet", url: "https://comet.co/j" }] },
  targets: [{ id: "t1", title: "Data Analyst", pitch: "Analyste de données orientée BI." }],
  // volontairement dans le désordre : l'ordre du profil n'est pas chronologique
  experiences: [
    exp(1, 3, "sept. 2022", "sept. 2023"),
    exp(2, 5, "oct. 2026", "aujourd'hui", { role_base: "Chargée de projets", role_precisions: ["SIRH"], role_officiel: "SECRET_OFFICIEL" }),
    exp(3, 2, "janv. 2026", "sept. 2026"),
    exp(4, 4, "sept. 2024", "sept. 2025"),
    exp(5, 1, "mars 2024", "juin 2024"),
    exp(6, 3, "juin 2023", "août 2023"),
    exp(7, 2, "été 2021", "été 2021"),
    exp(8, 6, "sept. 2020", "août 2022"),
  ],
  education: [
    { degree: "DUT Statistiques", school: "Sorbonne Paris Nord", start: "2020", end: "2022", details: ["Mention bien"] },
    { degree: "Master Data Management", school: "PSB", start: "2023", end: "2025" },
  ],
  projects: [
    { name: "JobPilot", year: "2026", description: "Suivi de candidatures.", tags: ["Next.js", "Supabase"], link: "https://jobpilot-ashy.vercel.app" },
    { name: "Somnium", description: "Jeu web.", tags: [], link: "Streamlit" },
  ],
  skills: { "Data & BI": ["Power BI", "SQL", "DAX"], "Outils": ["Jira", "Excel"], "Vide": [] },
  certifications: ["DataCamp : SQL, Python, SQL", "OpenClassrooms : Gestion de projet"],
  languages: [{ name: "Français", level: "Langue maternelle" }, { name: "Anglais", level: "B1-B2 (intermédiaire)" }],
  interests: ["Voyages", "Lecture"],
  rules: ["SECRET_REGLE : ne jamais inventer"], todo: ["SECRET_TODO"], settled: [{ question: "SECRET_QUESTION", answer: "SECRET_REPONSE" }],
};
const doc = masterDoc(profile);
const all = JSON.stringify(doc);

/* ---------- Tout le parcours, rien de choisi ---------- */
ok("master : les 8 expériences y sont (aucun plafond de 5)", doc.experiences.length === 8);
const wantBullets = profile.experiences.reduce((n, e) => n + e.achievements.length, 0);
ok("master : TOUTES les réalisations y sont, mot pour mot", doc.experiences.reduce((n, e) => n + e.bullets.length, 0) === wantBullets
  && profile.experiences.every((e) => e.achievements.every((a) => all.includes(a.text))));
ok("master : du plus récent au plus ancien (l'ordre du profil n'est pas gardé)", doc.experiences.map((e) => e.company).join(",") ===
  ["Société 2", "Société 3", "Société 4", "Société 5", "Société 1", "Société 6", "Société 8", "Société 7"].join(","),
  doc.experiences.map((e) => e.company).join(","));
ok("master : contrat, secteur et lieu sur la ligne du poste", doc.experiences[0].place === "Paris · CDI · Santé" && doc.experiences[0].dates === "oct. 2026 - aujourd'hui");
ok("master : formations du plus récent au plus ancien, avec leurs années et détails", doc.education.map((e) => e.degree).join("|") === "Master Data Management|DUT Statistiques"
  && doc.education[0].dates === "2023-2025" && doc.education[1].details[0] === "Mention bien");
ok("master : compétences par catégorie (une catégorie vide disparaît)", doc.skills.length === 2 && doc.skills[0].items === "Power BI, SQL, DAX");
ok("master : certifications sans doublon d'intitulé", doc.certifications[0] === "DataCamp – SQL, Python" && doc.certifications.length === 2, doc.certifications.join("|"));
ok("master : langues au format d'un CV (niveau nettoyé)", doc.languages === "Français (langue maternelle) · Anglais (B1-B2)", doc.languages);
ok("master : centres d'intérêt, projets avec année et outils", doc.interests === "Voyages, Lecture" && doc.projects[0].year === "2026" && doc.projects[0].tags === "Next.js, Supabase");
ok("master : coordonnées complètes (e-mail, téléphone, ville, mobilité, disponibilité)", doc.contact.map((c) => c.text).join("|") === "j@exemple.fr|+33 6 12 34 56 78|Aubervilliers|Mobilité : France entière|Disponibilité : Immédiate", doc.contact.map((c) => c.text).join("|"));
ok("master : TOUS les liens valides (6, pas les 4 d'un CV pour une offre), jamais un simple mot", doc.links.length === 6 && !doc.links.some((l) => /^Streamlit$/i.test(l.text) || l.href === "Streamlit"), doc.links.map((l) => l.text).join("|"));
ok("master : le lien d'un projet n'est écrit que s'il est valide", doc.projects[0].link?.href === "https://jobpilot-ashy.vercel.app" && doc.projects[1].link === null);
ok("master : les profils visés sont fournis (l'écran les montre seulement si la personne coche)", doc.targets.length === 1 && doc.targets[0].title === "Data Analyst");

/* ---------- Ce qui n'y est jamais ---------- */
ok("master : ni règles, ni tâches, ni questions réglées, ni intitulé officiel, ni étiquettes, ni sources", !/SECRET_/.test(all), (all.match(/SECRET_\w+/g) ?? []).join(","));
ok("master : rien des préférences ni de la recherche (zone, salaire, liste du jour)", !/daily_quota|search_zone|criteria|contracts|"day"/.test(all));

/* ---------- Profil abîmé (JSON écrit à la main) : jamais une erreur ---------- */
const broken = { identity: null, experiences: "oups", education: [null, { degree: 4 }], projects: [{ name: null }], skills: { a: "texte", b: [1, "ok"] }, certifications: "x", languages: [null], interests: 3, targets: [undefined] } as unknown as Profile;
let d2: ReturnType<typeof masterDoc> | null = null, threw = false;
try { d2 = masterDoc(broken); } catch { threw = true; }
ok("master : un profil abîmé ne fait pas planter la page", !threw && !!d2 && d2.experiences.length === 0 && d2.education.length === 0);
ok("master : profil vide = feuille vide, sans erreur", masterDoc(EMPTY_PROFILE).experiences.length === 0 && masterCounts(masterDoc(EMPTY_PROFILE)).startsWith("0 expérience,"));
const exp2 = masterDoc({ ...profile, experiences: [{ ...exp(1, 2, "2020", "2021"), achievements: [{ text: "Tiret‑insécable CI‑CD", tags: [] }, { text: "   ", tags: [] }] }] });
ok("master : tirets insécables remplacés, puce vide ignorée", exp2.experiences[0].bullets.length === 1 && exp2.experiences[0].bullets[0] === "Tiret-insécable CI-CD", exp2.experiences[0].bullets.join("|"));
const noDate = masterDoc({ ...profile, experiences: [exp(1, 1, "", ""), exp(2, 1, "2024", "2025")] });
ok("master : une date absente ne change pas l'ordre du profil (on ne devine pas)", noDate.experiences.map((e) => e.company).join(",") === "Société 1,Société 2");

/* ---------- Nom du fichier et compte ---------- */
ok("master : nom du fichier lisible, sans accent ni espace", masterFileName(profile.identity) === "CV_NIAPOH_Juliana_Maitre_complet", masterFileName(profile.identity));
ok("master : le compte dit ce que la feuille contient", masterCounts(doc) === `8 expériences, ${wantBullets} réalisations, 2 formations, 2 projets, 5 compétences`, masterCounts(doc));

/* ---------- Câblage : aucune réduction, aucune IA, bouton sous le JSON ---------- */
const sheet = read("components/master-cv-sheet.tsx"), view = read("components/master-cv-view.tsx"), page = read("app/profil/cv-maitre/page.tsx"), lib = read("lib/master-pdf.ts"), profil = read("app/profil/page.tsx");
ok("master : aucune réduction à une page (ni FitPage ni budget de page ni choix d'expériences)", ![sheet, view, page, lib].some((s) => /FitPage|fit-page|fitToPage|cv-budget|enforceFacts|pinProjects|MAX_EXPERIENCES/.test(s.replace(/\/\*[\s\S]*?\*\//g, ""))));
ok("master : aucune IA, aucun quota, aucun appel réseau", ![sheet, view, page, lib].some((s) => /lib\/(llm|ai|quota)|from "\.\/(llm|ai|quota)"|fetch\(|spend_ai|AI_COST/.test(s)));
ok("master : la feuille n'est pas modifiable (le profil est la source)", !/contentEditable|<F |<E /.test(sheet));
ok("master : la page lit le profil en base et ne passe au navigateur que le parcours (masterDoc)", /getProfile\(supabase, user\)/.test(page) && /doc=\{masterDoc\(profile\)\}/.test(page) && !/profile=\{/.test(page));
ok("master : titre d'onglet propre à la page", /title: "CV maître en PDF"/.test(page));
ok("master : coupures de page (titre avec sa suite, puce entière) et impression par la même mécanique que les CV",
  /break-after-avoid/.test(sheet) && /break-inside-avoid/.test(sheet) && /window\.print\(\)/.test(view) && /document\.title = fileName/.test(view) && /print-sheet/.test(view) && /no-print/.test(view));
ok("master : le nom du fichier PDF vient du titre de la page", /masterFileName/.test(view));
const jsonEnd = profil.indexOf("Appliquer le JSON");
const btn = profil.indexOf("/profil/cv-maitre?pdf=1");
ok("master : le bouton est sous le bloc JSON de la page Profil", jsonEnd > 0 && btn > jsonEnd && profil.indexOf("</details>", jsonEnd) < btn);
ok("master : le profil tapé est enregistré AVANT d'ouvrir le PDF (la page lit la base), et un échec d'enregistrement n'ouvre rien",
  /persist\(latest\.current\)\)\) return;\s*router\.push\("\/profil\/cv-maitre\?pdf=1"\)/.test(profil));
ok("master : l'impression automatique ne se rejoue pas au rechargement", /history\.replaceState/.test(view));

/* ---------- Photo (6 décembre : « le cv maître doit accepter la photo ») ---------- */
const photoLib = read("lib/photo.ts");
ok("master photo : la photo n'est JAMAIS dans le document du parcours (table à part, lue par la page seulement)", !/photo|data:image|profile_photos/i.test(lib.replace(/\/\*[\s\S]*?\*\//g, "")) && !/data:image/.test(all));
ok("master photo : la page lit la photo par loadPhoto, la passe telle quelle et seulement à l'écran du CV maître",
  /import \{ loadPhoto \} from "@\/lib\/photo-db"/.test(page) && /loadPhoto\(supabase\)/.test(page) && /photo=\{photo\}/.test(page) && !/hasPhoto/.test(page));
ok("master photo : la feuille place la photo (30 × 40 mm, composant Photo des modèles) AVANT le nom, donc à gauche, sans changer l'en-tête quand il n'y en a pas",
  /import \{ A, Photo \} from "\.\/cv-templates"/.test(sheet) && sheet.indexOf("<Photo src={photo} />") > 0 && sheet.indexOf("<Photo src={photo} />") < sheet.indexOf("<h1")
  && /photo \? "flex items-center gap-5" : ""/.test(sheet) && /photo = null/.test(sheet));
ok("master photo : l'en-tête n'est jamais coupé entre deux pages", /<header className=\{`break-inside-avoid /.test(sheet));
ok("master photo : la même case « Photo » que sur un CV (à droite de la feuille dès 1380 px), éteinte ou allumée sans rien d'autre à lire",
  /import \{ PhotoToggle \} from "\.\/photo-toggle"/.test(view) && /<PhotoToggle photo=\{photo\} on=\{withPhoto\} onChange=\{setWithPhoto\} \/>/.test(view) && /min-\[1380px\]:w-\[210mm\]/.test(view));
ok("master photo : cochée d'office seulement s'il existe une photo, et la feuille ne la reçoit que si la case est cochée", /useState\(!!photo\)/.test(view) && /photo=\{withPhoto \? photo : null\}/.test(view));
ok("master photo : l'impression automatique attend que la photo soit décodée (sinon la page 1 pourrait sortir sans elle) puis retire ?pdf=1",
  /img\.decode\(\)\.catch[^]*?history\.replaceState[^]*?\n\s*print\(\);/.test(view));
ok("master photo : la photo ne va jamais vers une IA ni vers un autre site (aucun fetch, aucun fichier d'IA ne la nomme)", ![sheet, view, page].some((x) => /fetch\(|lib\/(llm|ai|quota)/.test(x)) && /readPhotoData/.test(photoLib));

done();
