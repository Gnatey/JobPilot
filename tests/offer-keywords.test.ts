// Mots-clés d'une offre : les plus importants d'abord, sans nom d'entreprise, lieu ni disponibilité (lib/offer-noise.ts, lib/offer-importance.ts, lib/offer-keywords.ts, lib/offer-gaps.ts).
// Cas de départ : l'offre « Business Analyst H/F » de Crédit Agricole CIB (SQY Park), 14 décembre 2026. Juliana : « je sais utiliser les IA générative mais ça ne me le propose pas
// dans les mots clés » et « savoir faire la différence entre mots-clés pour le poste et mots pas importants (nom de l'entreprise, localisation, disponible immédiatement) ».
// Sans réseau ni IA ; le profil est un profil d'essai (le vrai n'est pas lisible depuis l'atelier).
import { readFileSync } from "node:fs";
import { ok, done } from "./helpers";
import { EMPTY_PROFILE } from "../lib/empty-profile";
import { offerGaps, notASkill } from "../lib/offer-gaps";
import { normConcepts, isOfferNoise, saidByJob } from "../lib/offer-noise";
import { importance, rankTerms } from "../lib/offer-importance";
import { cleanKeywords, keywordStatus } from "../lib/offer-keywords";
import { forPrompt } from "../lib/offer-fiche";
import type { OfferExtract, Profile } from "../lib/types";

const read = (p: string) => readFileSync(p, "utf8");

const TEXT = `Business Analyst H/F
Vous recherchez un stage en Intelligence Artificielle, Data & Gestion de Projet et vous avez un intérêt pour les nouvelles technologies, l'IA générative et la conduite de projets innovants ? Alors postulez !
Intégrez l'équipe IA de DIA (Data Intelligence Artificielle), au coeur des projets stratégiques du groupe Crédit Agricole.
Notre campus de Saint-Quentin en Yvelines, " SQY Park ", regroupe 5 entités du Groupe Crédit Agricole et compte aujourd'hui 4.800 collaborateurs.
Spécifier, analyser, concevoir des solutions IA (avec les référents techniques) en réponse aux besoins métier ;
Contribuer à la rédaction de la documentation projet (Cahier de recette, Spécifications techniques, Bilans de tests, etc.) ;
Contribuer à la campagne de COMMUNICATION et à l'amélioration de ses canaux (News Letter, présentations, Supports, ..);
Animer les cérémonies AGILE : Daily meetings, Sprint Planning, Rétrospectives, etc.
Rejoignez les équipes de Crédit Agricole CIB, la banque de financement et d'investissement du groupe Crédit Agricole, 10e groupe bancaire mondial en taille de bilan.`;

const offer: Partial<OfferExtract> = {
  title: "Business Analyst H/F", company: "Crédit Agricole CIB", location: "Saint-Quentin-en-Yvelines", contract: "CDI", remote: "", seniority: "Non précisé", salary: "",
  domain: "Banque de financement et d'investissement",
  company_context: "Crédit Agricole CIB est la banque de financement et d'investissement du groupe Crédit Agricole. Campus SQY Park, 4 800 collaborateurs.",
  missions: [
    "Spécifier, analyser, concevoir des solutions IA en réponse aux besoins métier",
    "Participer aux ateliers de cadrage des besoins métiers",
    "Contribuer à la rédaction de la documentation projet (Cahier de recette, Spécifications techniques, Bilans de tests)",
    "Piloter les développements",
    "Contribuer à la campagne de communication (News Letter, présentations, supports)",
    "Participer à la mise en place des bonnes pratiques IA",
    "Animer les cérémonies AGILE : Daily meetings, Sprint Planning, Rétrospectives",
  ],
  must_have: ["Intérêt pour l'IA générative"],
  nice_to_have: [],
  keywords: [
    "Newsletter", "Crédit Agricole CIB", "Banque de financement", "SQY Park", "Daily meetings", "Intelligence Artificielle", "Data", "Gestion de Projet", "Agile",
    "Cahier de recette", "Spécifications fonctionnelles", "IA générative", "Crédit Agricole", "Disponible immédiatement", "Saint-Quentin-en-Yvelines", "CDI",
  ],
};

/** Un profil comme celui de Juliana : il parle d'IA (JobPilot : « IA gratuite », « générer des CV »), mais jamais d'IA GÉNÉRATIVE. */
const profile: Profile = {
  ...EMPTY_PROFILE,
  experiences: [
    { id: "e1", company: "SNCF", role: "Assistante cheffe de projet numérique", start: "sept. 2024", end: "sept. 2025", achievements: [
      { text: "Rédigé les cahiers de recette et les spécifications fonctionnelles, animé les cérémonies Agile (daily, sprint planning)", tags: [] },
    ] },
  ],
  projects: [{ name: "JobPilot", description: "Application web de suivi de candidatures : IA gratuite (Gemini, Groq) pour générer des CV et des lettres", tags: [] }],
  skills: { "Data & IA": ["Data", "Intelligence Artificielle", "Gestion de projet", "Agile", "Cahier de recette", "Spécifications fonctionnelles", "Newsletter", "Daily meetings"] },
};

/* ---------- Le cas de départ ---------- */
const gaps = offerGaps(offer, profile).map((g) => g.term);
ok("« IA générative » est proposée : le profil parle d'IA et de « générer » des CV, pas d'IA générative", gaps.includes("IA générative"));
ok("« Crédit Agricole » (une partie du nom de l'entreprise) n'est pas proposée", !gaps.includes("Crédit Agricole"));
ok("« Crédit Agricole CIB » (le nom) n'est pas proposé", !gaps.includes("Crédit Agricole CIB"));
ok("« SQY Park » (le campus) n'est pas proposé", !gaps.includes("SQY Park"));
ok("« Banque de financement » (présentation de l'entreprise) n'est pas proposée", !gaps.includes("Banque de financement"));
ok("« Disponible immédiatement », « Saint-Quentin-en-Yvelines » et « CDI » ne sont pas proposés", !gaps.some((g) => /disponible|quentin|^cdi$/i.test(g)));
ok("avec ce profil, le seul écart est « IA générative »", gaps.join("|") === "IA générative");

/* ---------- Les concepts écrits de plusieurs façons ---------- */
ok("« IA générative » = « GenAI » = « Generative AI » = « intelligence artificielle générative »", ["IA générative", "GenAI", "Generative AI", "intelligence artificielle générative", "IA génératives", "AI générative"].every((t) => normConcepts(t) === "genai"));
ok("« Intelligence Artificielle » = « IA »", normConcepts("Intelligence Artificielle") === "ia" && normConcepts("IA") === "ia");
ok("« générer » n'est PAS « générative » (cause du bug : cinq lettres communes)", normConcepts("générer des CV") !== normConcepts("IA générative") && !/genai/.test(normConcepts("générer des CV")));
ok("« Business Intelligence » = « BI » et « ressources humaines » = « RH »", normConcepts("Business Intelligence") === "bi" && normConcepts("Ressources Humaines") === "rh");
ok("un profil qui dit « IA générative » la couvre", !offerGaps({ keywords: ["IA générative"] }, { ...profile, projects: [{ name: "Assistant", description: "Prototype d'IA générative pour résumer des documents", tags: [] }] }).length);
ok("un profil qui dit « GenAI » ou « Generative AI » la couvre aussi", !offerGaps({ keywords: ["IA générative"] }, { ...profile, skills: { IA: ["GenAI"] }, projects: [] }).length && !offerGaps({ keywords: ["IA générative"] }, { ...profile, skills: { IA: ["Generative AI"] }, projects: [] }).length);
ok("« Intelligence Artificielle » est couverte par un profil qui dit « IA » (et l'inverse)", !offerGaps({ keywords: ["Intelligence Artificielle"] }, { ...EMPTY_PROFILE, skills: { x: ["IA"] } }).length && !offerGaps({ keywords: ["IA"] }, { ...EMPTY_PROFILE, skills: { x: ["Intelligence Artificielle"] } }).length);
ok("« Business Intelligence » est couverte par « Power BI »", !offerGaps({ keywords: ["Business Intelligence"] }, { ...EMPTY_PROFILE, skills: { x: ["Power BI"] } }).length);

/* ---------- Ce qui n'est pas un mot-clé de poste ---------- */
const noise = (t: string, x: Partial<OfferExtract> = offer) => isOfferNoise(t, x);
ok("nom de l'entreprise : le nom entier, une partie de deux mots, avec « Groupe »", noise("Crédit Agricole CIB") && noise("Crédit Agricole") && noise("Groupe Crédit Agricole") && noise("crédit agricole"));
ok("« Groupe » ou « Entreprise » seuls ne sont jamais une compétence (quand l'entreprise est connue)", noise("Groupe") && noise("Entreprise"));
ok("un mot SEUL du nom reste un mot-clé (« Recruitment » pour « LHH Recruitment Solutions »)", !noise("Recruitment", { company: "LHH Recruitment Solutions", title: "Gestionnaire Base de données" }));
ok("une partie du nom que l'intitulé dit lui-même reste un mot-clé (« Power BI » chez « Power BI Partners »)", !noise("Power BI", { company: "Power BI Partners", title: "Analyste Power BI" }));
ok("lieu ou campus : « SQY Park », « Campus », « La Défense », « Paris », « Paris 8 », « 75008 Paris », « Île-de-France »", ["SQY Park", "Campus de Saint-Quentin", "La Défense", "Paris", "Paris 8", "75008 Paris", "Île-de-France", "Saint-Quentin"].every((t) => noise(t)));
ok("« Défense » (le secteur) n'est pas un lieu", !noise("Défense", { company: "Thales" }) && !noise("Aéronautique et Défense", { company: "Thales" }));
ok("disponibilité : « Disponible immédiatement », « dès que possible », « ASAP », « Démarrage », « préavis », « poste à pourvoir »", ["Disponible immédiatement", "Disponible dès que possible", "ASAP", "Démarrage", "Préavis", "Poste à pourvoir", "Démarrage immédiat", "Prise de poste"].every((t) => noise(t)));
ok("avantages et mentions légales : tickets restaurant, mutuelle, RTT, permis B, politique handicap", ["Tickets restaurant", "Mutuelle", "RTT", "Permis B", "Politique handicap", "Postulez", "Candidature spontanée", "13e mois", "Avantages"].every((t) => noise(t)));
ok("des mots proches qui SONT des compétences restent des mots-clés (haute disponibilité, permis de construire, gestion des candidatures, inclusion financière)", ["Haute disponibilité", "Permis de construire", "Gestion des candidatures", "Inclusion financière", "Démarrage de projet", "Déploiement"].every((t) => !noise(t)));
ok("présentation de l'entreprise : « Banque de financement » est écartée, sauf si l'annonce la demande (exigence, mission)", noise("Banque de financement") && !noise("Banque de financement", { ...offer, must_have: ["Expérience en banque de financement"] }) && saidByJob("Banque de financement", { missions: ["Support aux équipes de la banque de financement"] }));
ok("les compétences de l'offre ne sont pas du bruit", ["Newsletter", "Daily meetings", "Intelligence Artificielle", "Data", "Gestion de Projet", "Agile", "Cahier de recette", "Spécifications fonctionnelles", "IA générative", "Workshops"].every((t) => !noise(t)));
ok("notASkill passe par le même filtre (page, CV, écarts) et garde les règles d'avant (durée, contrat, diplôme)", notASkill("SQY Park", offer) && notASkill("Crédit Agricole", offer) && notASkill("3 ans", offer) && notASkill("MIAGE", offer) && !notASkill("IA générative", offer));
ok("sans extrait connu, la disponibilité et les lieux sont quand même écartés", notASkill("Disponible immédiatement", null) && notASkill("La Défense", undefined) && !notASkill("SQL", null));

/* ---------- Le classement par importance ---------- */
const ranked = cleanKeywords(offer.keywords, offer, TEXT);
ok("cleanKeywords : plus aucun mot de décor (entreprise, campus, secteur, lieu, contrat, disponibilité)", !ranked.some((k) => /cr[ée]dit|sqy|banque|quentin|disponible|^cdi$/i.test(k)));
ok("cleanKeywords : toutes les compétences restent", ["Newsletter", "Daily meetings", "Intelligence Artificielle", "Data", "Gestion de Projet", "Agile", "Cahier de recette", "Spécifications fonctionnelles", "IA générative"].every((k) => ranked.includes(k)));
ok("« IA générative » (exigence + annonce) passe devant « Newsletter » et « Daily meetings » (écrits avant elle par l'IA)", ranked.indexOf("IA générative") < ranked.indexOf("Newsletter") && ranked.indexOf("IA générative") < ranked.indexOf("Daily meetings"));
ok("« Intelligence Artificielle » (missions IA, première phrase de l'annonce) est dans les trois premiers", ranked.indexOf("Intelligence Artificielle") <= 2);
ok("l'intitulé compte le plus : un mot-clé du titre passe devant tout le reste", rankTerms(["Newsletter", "Business Analyst", "Agile"], offer, TEXT)[0] === "Business Analyst");
ok("importance : une exigence vaut plus qu'une mission, une mission plus qu'un mot absent", importance("IA générative", offer, null) > importance("Daily meetings", offer, null) && importance("Daily meetings", offer, null) > importance("Kubernetes", offer, null));
ok("importance : un mot dit dans l'ouverture de l'annonce passe devant un mot dit seulement plus bas", importance("Workshops", { keywords: [] }, "Workshops et ateliers.\n" + "x".repeat(900) + "\nSprint planning chaque semaine.", 0, 1) > importance("Sprint planning", { keywords: [] }, "Workshops et ateliers.\n" + "x".repeat(900) + "\nSprint planning chaque semaine.", 0, 1));
ok("à égalité, l'ordre de l'IA est gardé", rankTerms(["Alpha", "Beta", "Gamma"], {}, null).join() === "Alpha,Beta,Gamma");
ok("cleanKeywords : doublons (accents, majuscules), vides, non textuels et liste illisible", cleanKeywords(["SQL", "sql", " SQL ", "", "x", 5, null, "Power BI"], {}).join() === "SQL,Power BI" && cleanKeywords("SQL", {}).length === 0 && cleanKeywords(undefined, null).length === 0);
ok("cleanKeywords : 25 mots au plus par défaut, 20 si on le demande", cleanKeywords(Array.from({ length: 40 }, (_, i) => `compétence${i}rare`), {}).length === 25 && cleanKeywords(Array.from({ length: 40 }, (_, i) => `compétence${i}rare`), {}, null, 20).length === 20);

/* ---------- Les mots-clés de la page ---------- */
const st = keywordStatus(
  ["Intelligence Artificielle", "Data", "Gestion de Projet", "Agile", "Cahier de recette", "Spécifications fonctionnelles"],
  ["IA générative", "Crédit Agricole CIB", "Banque de financement", "SQY Park", "Disponible immédiatement"],
  offer, TEXT,
);
ok("page : plus de nom d'entreprise, de campus, de secteur ni de disponibilité", !st.some((k) => /cr[ée]dit|sqy|banque|disponible/i.test(k.term)));
ok("page : « IA générative » (absente du profil) est AVANT « Spécifications fonctionnelles » (couverte)", st.findIndex((k) => k.term === "IA générative") < st.findIndex((k) => k.term === "Spécifications fonctionnelles"));
ok("page : chaque mot garde son état (vert = couvert, pointillés = absent)", st.find((k) => k.term === "IA générative")?.have === false && st.find((k) => k.term === "Agile")?.have === true);
ok("page : un mot présent dans les deux listes est compté une fois, comme couvert", keywordStatus(["SQL"], ["sql", "SQL"], {}).length === 1 && keywordStatus(["SQL"], ["sql"], {})[0].have === true);
ok("page : listes illisibles = aucun mot, aucune erreur", keywordStatus(undefined, "SQL", null).length === 0);

/* ---------- Les écarts proposés : les plus importants d'abord, le plafond ne les chasse plus ---------- */
const many: Partial<OfferExtract> = {
  title: "Data Analyst", keywords: [...Array.from({ length: 11 }, (_, i) => `outil${i}rare`), "IA générative"], must_have: ["Pratique de l'IA générative"], missions: ["Déployer l'IA générative"],
};
const manyGaps = offerGaps(many, EMPTY_PROFILE, 8, "Data analyst : IA générative et outils.");
ok("plafond de 8 : un mot décisif écrit en dernier par l'IA est proposé EN PREMIER", manyGaps.length === 8 && manyGaps[0].term === "IA générative");
ok("« Intérêt pour X » demande X : l'exigence n'est pas proposée en double du mot-clé X", !offerGaps({ keywords: ["IA générative"], must_have: ["Intérêt pour l'IA générative", "Curiosité pour l'IA générative"] }, EMPTY_PROFILE).some((g) => g.from === "must_have"));
ok("les exigences viennent toujours après les mots-clés", offerGaps({ keywords: ["SQL"], must_have: ["Expérience des nomenclatures industrielles"] }, EMPTY_PROFILE).map((g) => g.from).join() === "keyword,must_have");
ok("un mot de décor dans « Indispensable » n'est pas non plus proposé", !offerGaps({ company: "Crédit Agricole CIB", must_have: ["Disponible immédiatement", "Crédit Agricole"], keywords: [] }, EMPTY_PROFILE).length);

/* ---------- Les IA et les CV reçoivent des mots-clés propres ---------- */
const sent = forPrompt({ ...offer, hand: ["title"], gaps: { yes: [], no: [] } }) as unknown as OfferExtract;
ok("forPrompt : l'IA du CV, de la lettre et de l'analyse ne reçoit plus le nom de l'entreprise ni le campus comme mots-clés", !sent.keywords.some((k) => /cr[ée]dit|sqy|banque|disponible/i.test(k)) && sent.keywords.includes("IA générative"));
ok("forPrompt : mots-clés classés (importance)", sent.keywords.indexOf("IA générative") < sent.keywords.indexOf("Newsletter"));
ok("forPrompt : une liste de mots-clés écrite à la main n'est pas touchée", (forPrompt({ ...offer, hand: ["keywords"], keywords: ["Crédit Agricole", "SQL"] }) as unknown as OfferExtract).keywords.join() === "Crédit Agricole,SQL");
ok("forPrompt : sans mots-clés, rien n'est ajouté ; les autres champs sont intacts", !("keywords" in (forPrompt({ title: "X" }) as object)) && sent.title === offer.title && sent.missions.length === offer.missions!.length);

/* ---------- Câblage (lu dans le code) ---------- */
const ai = read("lib/ai.ts");
ok("extractOffer : le prompt dit du plus important au moins important, sans entreprise, lieu ni disponibilité", /"keywords" : 12 à 20 mots-clés de COMPÉTENCE/.test(ai) && /du PLUS important au MOINS important/.test(ai) && /Jamais le nom de l'entreprise ou du groupe \(même une partie/.test(ai) && /disponible immédiatement/.test(ai));
ok("extractOffer : le code nettoie et classe ce que l'IA rend (cleanKeywords, avec le texte de l'annonce)", /cleanKeywords\(extracted\.keywords, extracted, text, 20\)/.test(ai));
ok("analyseur : les mots-clés couverts et absents sont demandés par ordre d'importance, sans entreprise ni lieu", /couverts par le profil, du plus important au moins important/.test(ai) && /jamais l'entreprise, un lieu ni une disponibilité/.test(ai));
const page = read("app/offres/[id]/page.tsx");
ok("page de l'offre : la liste vient de keywordStatus, plus de liste verte puis de liste en pointillés", /keywordStatus\(a\.matched_keywords, a\.missing_keywords, fx, offer\.raw_text\)/.test(page) && !/matched\.map|missing\.map/.test(page));
ok("page de l'offre : les écarts sont classés avec le texte de l'annonce, les suggestions de l'IA passent par le même filtre", /offerGaps\(fx, profile, undefined, offer\.raw_text\)/.test(page) && /notASkill\(sg\.skill, fx\)/.test(page));
ok("page de l'offre : l'extrait est complété par les colonnes de l'offre (entreprise, lieu)", /withColumns\(offer\.extracted, offer\)/.test(page));
const view = read("components/document-view.tsx");
ok("CV : la couverture des mots-clés ne compte plus le nom de l'entreprise comme « manquant »", /cleanKeywords\(ex\.keywords, ex\)/.test(view));

done();
