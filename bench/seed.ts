// Données d'exemple du banc d'essai : une personne FICTIVE (Camille Martin, profil data / BI) et des entreprises inventées.
// Les dates sont relatives à « maintenant » pour que « il y a 3 jours », « entretien dans 2 jours », « relance due » aient un sens à chaque essai.
import type { Row } from "./fake-db";

const DAY = 86400_000;
const iso = (d: Date) => d.toISOString();
const ymd = (d: Date) => iso(d).slice(0, 10);

/** `scenario` : quelle carte l'accueil doit montrer en premier (variable BENCH_SCENARIO du banc) : « tri », « envoi », « relance », « vide » ; sans valeur, l'entretien à venir. */
export function makeSeed(now = new Date(), scenario = ""): Record<string, Row[]> {
  const ago = (days: number, h = 9) => { const d = new Date(now.getTime() - days * DAY); d.setUTCHours(h, 0, 0, 0); return d; };
  const uid = "u-demo";

  const profile = {
    identity: { name: "Camille Martin", email: "camille.martin@exemple.fr", phone: "06 12 34 56 78", city: "Montreuil (93)", mobility: "Île-de-France", availability: "Immédiate", links: [{ label: "LinkedIn", url: "https://www.linkedin.com/in/camille-martin-exemple" }, { label: "GitHub", url: "https://github.com/camille-exemple" }] },
    targets: [
      { id: "t1", title: "Data Analyst", pitch: "Analyste data orientée pilotage et tableaux de bord." },
      { id: "t2", title: "Analyste BI", pitch: "Modélisation décisionnelle et restitution Power BI." },
    ],
    experiences: [
      { id: "e1", company: "Banque du Lac", sector: "Banque", role: "Data Analyst", type: "CDI", location: "Paris", start: "2024-09", end: "Aujourd'hui", achievements: [
        { text: "Refonte de 12 tableaux de bord Power BI pour la direction commerciale", tags: ["Power BI", "DAX"] },
        { text: "Automatisation du reporting mensuel en Python et SQL", tags: ["Python", "SQL"] },
        { text: "Modèle de données unique pour 4 directions", tags: ["Modélisation"] },
      ] },
      { id: "e2", company: "Altéa Conseil", sector: "Conseil", role: "Consultante BI (alternance)", type: "Alternance", location: "Paris", start: "2022-09", end: "2024-08", achievements: [
        { text: "Mise en place d'un entrepôt de données pour un client industriel", tags: ["SQL", "ETL"] },
        { text: "Formation de 20 utilisateurs métier à Power BI", tags: ["Power BI"] },
      ] },
      { id: "e3", company: "Mairie de Bagnolet", sector: "Secteur public", role: "Chargée d'études statistiques (stage)", type: "Stage", location: "Bagnolet", start: "2022-03", end: "2022-08", achievements: [{ text: "Enquête de satisfaction auprès de 800 habitants", tags: ["Statistiques"] }] },
    ],
    education: [
      { degree: "Master Data Science et Business Analytics", school: "Université Paris Cité", start: "2022", end: "2024" },
      { degree: "DUT Statistique et Informatique Décisionnelle", school: "IUT de Montreuil", start: "2020", end: "2022" },
    ],
    projects: [{ name: "Observatoire des loyers", year: "2025", description: "Tableau de bord ouvert sur les loyers d'Île-de-France.", tags: ["Python", "Streamlit"], link: "https://exemple.fr/loyers", pin: true }],
    skills: { "Data & BI": ["Power BI", "DAX", "SQL", "Tableau"], Programmation: ["Python", "Pandas"], Outils: ["Git", "Excel"] },
    certifications: ["Microsoft PL-300 (Power BI Data Analyst)"],
    languages: [{ name: "Français", level: "Langue maternelle" }, { name: "Anglais", level: "B2" }],
    interests: ["Course à pied", "Cuisine", "Cinéma"],
    preferences: { contracts: ["CDI"], remote: "hybride", sectors: ["Banque", "Conseil"], max_years: 3, weekly_goal: 5, daily_quota: 5, onboarded: true, lang: "fr" },
    rules: ["Ne jamais inventer de chiffre, d'outil, d'employeur ou de responsabilité absent du profil.", "Un seul titre de poste, aligné sur l'intitulé de l'offre."],
    todo: ["Quel était le volume de données de la Banque du Lac ?", "Combien d'utilisateurs suivent tes tableaux de bord ?"],
  };

  const analysis = (score: number) => ({
    score, verdict: score >= 80 ? "Très bonne adéquation : le cœur du poste est ton quotidien." : "Adéquation correcte, quelques écarts à combler.", recommended_variant: "data_bi", company_type: "Grand groupe", recommended_template: "classique", template_reason: "Secteur financier.",
    breakdown: {
      hard_skills: { score: score + 3, comment: "Power BI, SQL et Python sont demandés et maîtrisés." },
      experience: { score: score - 4, comment: "Deux ans d'expérience pour trois demandés." },
      domain: { score: score + 6, comment: "Secteur proche de ton expérience." },
      education: { score: 90, comment: "Master en phase avec le poste." },
      soft_skills: { score: 78, comment: "Autonomie et communication." },
      logistics: { score: 85, comment: "Paris, hybride." },
    },
    matched_keywords: ["Power BI", "SQL", "Python"], missing_keywords: ["Snowflake", "dbt"], strengths: ["Power BI en production", "Reporting automatisé"],
    gaps: [{ gap: "Pas d'expérience Snowflake", how_to_address: "Citer l'entrepôt de données d'Altéa Conseil." }],
    should_apply: "oui", questions_to_expect: ["Comment gères-tu une demande urgente de la direction ?"],
  });
  const extracted = (title: string, company: string) => ({ title, company, location: "Paris", contract: "CDI", remote: "Hybride 2 jours", seniority: "2 à 4 ans", salary: "", domain: "Données", company_context: "Un acteur reconnu de son secteur.", missions: ["Construire des tableaux de bord", "Fiabiliser les données"], must_have: ["Power BI", "SQL"], nice_to_have: ["Python"], soft_skills: ["Rigueur"], keywords: ["Power BI", "SQL", "Python", "DAX"], red_flags: [] });

  const offers: Row[] = [
    { id: "o1", user_id: uid, url: "https://exemple.fr/emploi/1", source: "wttj", title: "Data Analyst", company: "Maison Verte", location: "Paris", contract: "CDI", score: 88, decision: "accepted", extracted: extracted("Data Analyst", "Maison Verte"), analysis: analysis(88), created_at: iso(ago(2)) },
    { id: "o2", user_id: uid, url: "https://exemple.fr/emploi/2", source: "linkedin", title: "Analyste BI", company: "Nordéa Assurances", location: "Lille", contract: "CDI", score: 81, decision: null, extracted: extracted("Analyste BI", "Nordéa Assurances"), analysis: analysis(81), created_at: iso(ago(3)) },
    { id: "o3", user_id: uid, url: "https://exemple.fr/emploi/3", source: "hellowork", title: "Consultant BI", company: "Axiome Conseil", location: "Paris", contract: "CDI", score: 74, decision: "accepted", extracted: extracted("Consultant BI", "Axiome Conseil"), analysis: analysis(74), created_at: iso(ago(5)) },
    { id: "o4", user_id: uid, url: "https://exemple.fr/emploi/4", source: "apec", title: "Data Analyst Marketing", company: "Studio Lumen", location: "Remote", contract: "CDI", score: 69, decision: null, extracted: extracted("Data Analyst Marketing", "Studio Lumen"), analysis: analysis(69), created_at: iso(ago(6)) },
    { id: "o5", user_id: uid, url: "https://exemple.fr/emploi/5", source: "indeed", title: "Data Engineer junior", company: "Port de Rouen", location: "Rouen", contract: "CDI", score: 58, decision: "rejected", extracted: extracted("Data Engineer junior", "Port de Rouen"), analysis: analysis(58), created_at: iso(ago(9)) },
  ];

  const app = (id: string, o: Partial<Row>): Row => ({ user_id: uid, offer_id: null, url: null, location: "Paris", contract: "CDI", channel: "WTTJ", cv_variant: "data_bi", score: null, applied_at: null, next_action_at: null, contact: null, salary: null, notes: null, last_email_at: null, created_at: iso(ago(12)), updated_at: iso(ago(1)), ...o, id });
  const applications: Row[] = [
    app("a1", { company: "Maison Verte", title: "Data Analyst", status: "a_postuler", offer_id: "o1", score: 88, updated_at: iso(ago(0, 8)) }),
    app("a2", { company: "Axiome Conseil", title: "Consultant BI", status: "a_postuler", offer_id: "o3", score: 74, updated_at: iso(ago(1)) }),
    app("a3", { company: "Nordéa Assurances", title: "Analyste BI", status: "postule", offer_id: "o2", score: 81, applied_at: ymd(ago(6)), updated_at: iso(ago(6)) }),
    app("a4", { company: "Studio Lumen", title: "Data Analyst Marketing", status: "postule", offer_id: "o4", score: 69, applied_at: ymd(ago(10)), updated_at: iso(ago(10)) }),
    app("a5", { company: "Crédit du Nord-Est", title: "Chargée de reporting", status: "entretien", score: 77, applied_at: ymd(ago(14)), interview_at: iso(new Date(now.getTime() + 2 * DAY)), interview_kind: "entretien", updated_at: iso(ago(2)) }),
    app("a6", { company: "Hexagone Santé", title: "Data Analyst", status: "entretien", score: 72, applied_at: ymd(ago(30)), interview_at: iso(ago(16)), interview_kind: "entretien", updated_at: iso(ago(16)) }),
    app("a7", { company: "Atelier Pixel", title: "BI Developer", status: "refuse", score: 61, applied_at: ymd(ago(25)), updated_at: iso(ago(8)) }),
    app("a8", { company: "Transports Lemaire", title: "Analyste de données", status: "relance", score: 66, applied_at: ymd(ago(24)), updated_at: iso(ago(9)) }),
  ];

  const reco = (i: number, title: string, company: string, loc: string, source: string, q: number, days: number, extra: Partial<Row> = {}): Row => ({
    id: `r${i}`, user_id: uid, source, origin: "search", dedupe_key: `k${i}`, title, company, location: loc, url: `https://exemple.fr/offre/${i}`, snippet: "Rejoignez une équipe data en pleine croissance : Power BI, SQL, Python.", quick_score: q, matched: ["Power BI", "SQL", "Python"].slice(0, 1 + (i % 3)),
    status: "new", senior: false, offer_id: null, received_at: iso(ago(days)), created_at: iso(ago(days)), ...extra,
  });
  const recommendations: Row[] = [
    reco(1, "Data Analyst H/F", "Banque Atlas", "Paris 8e", "WTTJ", 86, 0),
    reco(2, "Analyste BI Power BI", "Cobalt Énergie", "La Défense", "LinkedIn", 83, 0),
    reco(3, "Data Analyst Reporting", "Mutuelle Horizon", "Paris 15e", "HelloWork", 79, 1),
    reco(4, "Chargé d'études data", "Institut Cervin", "Montreuil", "APEC", 76, 1),
    reco(5, "Business Analyst Data", "Orbite Logistique", "Saint-Denis", "Indeed", 71, 2),
    reco(6, "Analytics Engineer junior", "Fabrik", "Paris 10e", "WTTJ", 68, 2),
    reco(7, "Data Analyst CRM", "Maison Dorée", "Paris 2e", "LinkedIn", 64, 3),
    reco(8, "Responsable reporting", "Groupe Vauban", "Nanterre", "APEC", 52, 4),
    reco(9, "Data Analyst", "Maison Verte", "Paris", "WTTJ", 88, 2, { status: "analyzed", offer_id: "o1" }),
    reco(10, "Analyste BI", "Nordéa Assurances", "Lille", "LinkedIn", 81, 3, { status: "analyzed", offer_id: "o2" }),
    reco(11, "Data Analyst Marketing", "Studio Lumen", "Remote", "APEC", 69, 6, { status: "analyzed", offer_id: "o4" }),
  ];

  if (scenario === "relance") applications.splice(0, applications.length, ...applications.filter((a) => !(a.id === "a5" || a.status === "a_postuler")));
  if (scenario === "envoi") applications.splice(0, applications.length, ...applications.filter((a) => !(a.id === "a5" || a.id === "a6")));
  if (scenario === "tri") applications.splice(0, applications.length, ...applications.filter((a) => !["a1", "a2", "a5", "a6"].includes(a.id as string)));
  if (scenario === "vide") { applications.splice(0, applications.length, ...applications.filter((a) => a.status === "refuse")); recommendations.length = 0; }
  return {
    profiles: [{ user_id: uid, data: profile, updated_at: iso(ago(1)), cron_at: iso(ago(0, 5)) }],
    offers, applications, recommendations,
    status_history: applications.filter((a) => a.status !== "a_postuler").map((a, i) => ({ id: `h${i}`, user_id: uid, application_id: a.id, status: a.status, changed_at: a.updated_at, created_at: a.updated_at })),
    documents: [
      { id: "d1", user_id: uid, offer_id: "o1", application_id: "a1", kind: "cv", variant: "data_bi", template: "classique", content: { headline: "Data Analyst" }, created_at: iso(ago(1)) },
      { id: "d2", user_id: uid, offer_id: "o2", application_id: "a3", kind: "cv", variant: "data_bi", template: "moderne", content: { headline: "Analyste BI" }, created_at: iso(ago(6)) },
      { id: "d3", user_id: uid, offer_id: "o2", application_id: "a3", kind: "lettre", variant: "data_bi", template: "sobre", content: { subject: "Candidature", body: "Madame, Monsieur…" }, created_at: iso(ago(6)) },
    ],
    gmail_accounts: [{ user_id: uid, email: "camille.martin@exemple.fr", refresh_token: "enc:bench", last_sync_at: iso(ago(0, 7)), created_at: iso(ago(30)) }],
    emails: [
      { id: "m1", user_id: uid, gmail_id: "g1", from_addr: "recrutement@credit-nord-est.exemple", subject: "Confirmation de votre entretien", category: "entretien", application_id: "a5", received_at: iso(ago(2)), created_at: iso(ago(2)) },
      { id: "m2", user_id: uid, gmail_id: "g2", from_addr: "talent@atelier-pixel.exemple", subject: "Suite à votre candidature", category: "refus", application_id: "a7", received_at: iso(ago(8)), created_at: iso(ago(8)) },
      { id: "m3", user_id: uid, gmail_id: "g3", from_addr: "alertes@wttj.exemple", subject: "5 nouvelles offres pour vous", category: "alerte_offres", application_id: null, received_at: iso(ago(0)), created_at: iso(ago(0)) },
    ],
    searches: [{ id: "s1", user_id: uid, name: "Recherche du matin", criteria: { roles: ["Data Analyst", "Analyste BI"], contracts: ["CDI"], publishedWithin: "7" }, auto: true, created_at: iso(ago(20)) }],
    diagnostics: [{ id: "dg1", user_id: uid, kind: "onboarding", answers: null, files: ["cv-camille.pdf"], content: { overall_score: 78, summary: "Un profil data solide." }, proposed_profile: null, applied: true, created_at: iso(ago(20)) }],
    insights: [],
    ai_usage: [{ id: "u1", user_id: uid, day: ymd(now), count: 6 }],
    application_texts: [],
    application_entries: [],
    rate_hits: [],
  };
}
