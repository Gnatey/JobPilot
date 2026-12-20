/** `sources` : les CV d'où vient cette réalisation (« CV Data », « CV AMOA »…), pour retrouver l'origine d'une information. */
export type Achievement = { text: string; tags: string[]; sources?: string[] };

export type Experience = {
  id: string;
  company: string;
  sector?: string;
  role: string;
  type?: string; // Alternance, CDI, Freelance, Stage...
  location?: string;
  start: string;
  end: string;
  achievements: Achievement[];
  /**
   * Intitulé à précision variable (lib/cv-roles.ts) : `role_base` est la partie fixe de l'intitulé, `role_precisions` la liste des précisions que le CV a le droit
   * d'écrire après la base (« Chargée de projet numérique – SIRH »), `role_officiel` l'intitulé du contrat (mémoire, jamais proposé à l'IA). `role` reste l'intitulé par défaut.
   * Sans `role_base`, l'expérience garde son intitulé unique. Se remplissent dans le JSON du profil (Mode expert) ou dans la fiche de l'expérience.
   */
  role_base?: string;
  role_precisions?: string[];
  role_officiel?: string;
};

export type Education = { degree: string; school: string; start?: string; end?: string; details?: string[] };
/** `pin` : « Toujours sur mes CV » (case du profil). Le projet figure sur chaque CV généré, même si l'offre ne le cite pas (lib/cv-edit.ts › pinProjects). */
export type Project = { name: string; year?: string; description: string; tags: string[]; link?: string; pin?: boolean };
export type Target = { id: string; title: string; pitch: string };

export type Profile = {
  identity: {
    name: string;
    email: string;
    phone?: string;
    city?: string;
    mobility?: string;
    availability?: string;
    links: { label: string; url: string }[];
  };
  targets: Target[];
  experiences: Experience[];
  education: Education[];
  projects: Project[];
  skills: Record<string, string[]>;
  certifications: string[];
  languages: { name: string; level: string }[];
  interests: string[];
  preferences: {
    contracts: string[]; remote?: string; salary?: string; sectors?: string[]; max_years?: number | null; weekly_goal?: number; ics_token?: string;
    daily_recap?: boolean; recap_send_ok?: boolean;   // récap du matin par Gmail : activé / permission d'envoi accordée
    recap_last?: { at: string; ok: boolean; note?: string };
    gmail_issue?: { at: string };  // Google a coupé l'accès à Gmail : Réglages et l'accueil proposent « Reconnecter » (effacé à la reconnexion)
    search_zone?: SearchZone;   // où chercher (questionnaire d'accueil), reprise par défaut dans Recherche
    onboarded?: boolean;        // questionnaire d'accueil terminé (avec ou sans diagnostic)
    dismissed_skills?: string[]; // suggestions de compétences refusées : on ne les repropose pas
    daily_quota?: number;       // candidatures visées par jour : taille de la liste du jour
    lang?: "fr" | "en" | "tr";  // langue choisie (sélecteur) : les textes écrits par l'IA pour la personne et les e-mails la suivent
    criteria?: SavedCriteria;   // critères de recherche validés (page Recherche) ; remplacent les précédents
    day?: DayList | null;       // liste du jour (offres préparées par Recherche, restées dans Recommandées › À trier)
    fit_sig?: string;           // empreinte du dernier tri « offres adaptées à mon profil » (voir lib/fit.ts)
    refused_phrases?: string[]; // phrases refusées (Réglages) : une offre dont le texte en contient une est masquée (voir lib/refused-phrases.ts)
    refused_dismissed?: string[]; // phrases que la personne a retirées de sa liste : jamais reprises toutes seules depuis ses notes « Autre »
    alerts_made?: Record<string, ("Indeed" | "LinkedIn")[]>; // alertes e-mail que la personne dit avoir créées sur les sites (Recherche › Alertes) : alerte → sites (voir lib/alerts.ts)
  };
  rules: string[];
  todo: string[];
  /** Questions de « À compléter » que la personne a réglées, avec sa réponse : le diagnostic et l'audit ne les reposent pas (lib/profile-fix.ts › addSettled). Jamais envoyé aux IA qui rédigent, jamais compté comme un chiffre connu du profil. */
  settled?: Settled[];
};

export type Settled = { question: string; answer: string };

/** Critères de recherche validés : un seul jeu à la fois, le dernier enregistré remplace le précédent. */
export type SavedCriteria = {
  roles: string[];                       // 5 postes au maximum
  zone: SearchZone | null;
  contracts: string[];                   // codes des sources : CDI, CDD, MIS, LIB, ALT, STG ; vide = tous
  publishedWithin: "0" | "1" | "3" | "7" | "14" | "31"; // « 0 » : période décochée, pas de limite de date
  remoteOnly?: boolean;
  exclude?: string;
  maxYears?: number | null;
  saved_at: string;
};
/** Offres préparées pour aujourd'hui (identifiants des recommandations), dans l'ordre de présentation. */
export type DayList = { date: string; ids: string[]; batches: number };

export const STATUSES = [
  { id: "a_postuler", label: "À postuler", color: "bg-slate-400" },
  { id: "postule", label: "Postulé", color: "bg-sky-500" },
  { id: "entretien", label: "Entretien", color: "bg-amber-500" },
  { id: "test", label: "Test / Cas", color: "bg-orange-500" },
  { id: "relance", label: "Relancé", color: "bg-indigo-500" },
  { id: "offre", label: "Offre", color: "bg-emerald-500" },
  { id: "refuse", label: "Refusé", color: "bg-rose-500" },
  { id: "abandonne", label: "Abandonné", color: "bg-zinc-400" },
  { id: "expiree", label: "Offre plus disponible", color: "bg-stone-400" },
] as const;
export type StatusId = (typeof STATUSES)[number]["id"];
// Anciennes saisies : « expire » (sans e final) est lu comme « Offre plus disponible ».
// « Relancé » (après Test / Cas) est une étape comme les autres, choisie à la main : JobPilot ne la pose jamais tout seul.
const STATUS_ALIAS: Record<string, string> = { expire: "expiree", expiré: "expiree", expiree: "expiree" };
/** Statut tel que l'app le connaît aujourd'hui : à appliquer à toute ligne lue dans la base qui peut dater d'avant le changement. */
export const canonicalStatus = (id: string) => STATUS_ALIAS[id] ?? id;
export const statusLabel = (id: string) => {
  const k = canonicalStatus(id);
  return STATUSES.find((s) => s.id === k)?.label ?? id;
};
/** Offre écartée ou plus disponible sans jamais avoir postulé : ce n'est pas une candidature, elle n'entre dans aucune statistique. */
export const isNeverSent = (a: { status: string; applied_at?: string | null }) =>
  ["abandonne", "expiree"].includes(STATUS_ALIAS[a.status] ?? a.status) && !a.applied_at;

export const CHANNELS = [
  "LinkedIn",
  "Indeed",
  "Glassdoor",
  "France Travail",
  "Welcome to the Jungle",
  "APEC",
  "HelloWork",
  "Meteojob",
  "Site entreprise",
  "Candidature spontanée",
  "Cooptation / réseau",
  "Cabinet / ESN",
  "Malt / freelance",
  "Autre",
];

export type Application = {
  id: string;
  offer_id: string | null;
  company: string;
  title: string;
  url: string | null;
  location: string | null;
  contract: string | null;
  status: StatusId;
  channel: string | null;
  cv_variant: string | null;
  score: number | null;
  applied_at: string | null;
  next_action_at: string | null;
  interview_at?: string | null;
  /** « contact » (appel, premier échange : pas de relance) ou « entretien » ; sert de repère pour le plus récent. Colonne de la mise à jour 8. */
  interview_kind?: string | null;
  /** Client final quand la candidature passe par un cabinet ou une ESN (« Predicteam » pour « Jeety »). Colonne de la mise à jour 13 : absente d'une base pas à jour. */
  client?: string | null;
  contact: string | null;
  salary: string | null;
  notes: string | null;
  last_email_at: string | null;
  created_at: string;
  updated_at: string;
};

export type OfferExtract = {
  title: string;
  company: string;
  location: string;
  contract: string;
  remote: string;
  seniority: string;
  salary: string;
  domain: string;
  company_context: string;
  missions: string[];
  must_have: string[];
  nice_to_have: string[];
  soft_skills: string[];
  keywords: string[];
  red_flags: string[];
  /** Champs remplis à la main (lib/offer-fiche.ts) : jamais écrasés par une relecture de l'annonce, jamais envoyés aux IA. */
  hand?: string[];
  /**
   * Écarts avec l'offre déjà traités par la personne (lib/offer-gaps.ts) : `yes` = « je l'ai fait » (une ligne a été ajoutée au profil),
   * `no` = « pas fait » (le CV et la lettre ne doivent jamais le revendiquer). Jamais écrasé par une relecture de l'annonce, jamais envoyé tel quel aux IA.
   */
  gaps?: { yes?: string[]; no?: string[] };
  /**
   * Candidature spontanée (lib/spontaneous.ts) : cette fiche n'est pas lue d'une annonce, elle est écrite par le code d'après ce que la personne a dit.
   * `variant` = la cible du profil la plus proche du poste, `contact` = « À l'attention de », `page` = la page de l'entreprise lue. Les IA ne voient que `spontaneous: true`.
   */
  spontaneous?: { variant?: string; contact?: string; page?: string };
};

export type ScoreBlock = { score: number; comment: string };
export const TEMPLATES = [
  { id: "classique", label: "Classique", for: "Banque, finance, assurance, secteur public, grands groupes industriels" },
  { id: "moderne", label: "Moderne", for: "Startups, scale-ups, tech, marketing, médias" },
  { id: "esn", label: "ESN / Conseil", for: "ESN, cabinets de conseil, portage : format dossier de compétences" },
  { id: "compact", label: "Compact ATS", for: "Grosses plateformes RH, offres très filtrées, candidatures en ligne" },
  { id: "colonnes", label: "Deux colonnes", for: "PME, industrie, commerce, logistique : compétences et langues dans une colonne latérale" },
  { id: "timeline", label: "Chronologique", for: "Parcours long, reconversion, missions : les dates en marge se lisent d'un coup d'œil" },
  { id: "elegant", label: "Élégant", for: "Luxe, mode, communication, culture, cabinets : sobre, avec une touche de serif" },
  { id: "bandeau", label: "Bandeau couleur", for: "Marketing, e-commerce, design, médias : en-tête coloré, compétences en pastilles" },
] as const;
export type TemplateId = (typeof TEMPLATES)[number]["id"];
/** Deux modèles n'existent que pour les lettres (voir lib/letter.ts) ; les autres noms sont ceux des modèles de CV. */
const LETTER_ONLY: Record<string, string> = { sobre: "Sobre", colonne: "Colonne" };
export const templateLabel = (id?: string | null) => TEMPLATES.find((t) => t.id === id)?.label ?? LETTER_ONLY[id ?? ""] ?? id ?? "";

/** Compétence que la personne a probablement sans l'avoir écrite : elle doit la confirmer avant qu'elle entre dans son profil. */
export type SkillSuggestion = {
  skill: string;
  category: string;   // catégorie de compétences du profil où la ranger
  evidence: string;   // l'élément exact du profil qui rend cette compétence plausible
  confidence: "forte" | "moyenne";
};

export type OfferAnalysis = {
  score: number;
  verdict: string;
  recommended_variant: string;
  company_type: string;
  recommended_template: TemplateId;
  template_reason: string;
  breakdown: {
    hard_skills: ScoreBlock;
    experience: ScoreBlock;
    domain: ScoreBlock;
    education: ScoreBlock;
    soft_skills: ScoreBlock;
    logistics: ScoreBlock;
  };
  matched_keywords: string[];
  missing_keywords: string[];
  strengths: string[];
  gaps: { gap: string; how_to_address: string }[];
  should_apply: "oui" | "oui_avec_effort" | "non";
  questions_to_expect: string[];
  skill_suggestions?: SkillSuggestion[]; // mots-clés manquants que le profil rend plausibles, à confirmer
  /** Analyse faite d'après un simple extrait de l'annonce (Indeed…) : le pourcentage est une estimation, jusqu'à ce que l'annonce entière soit lue. */
  estimated?: boolean;
};

export type CvDoc = {
  headline: string;
  summary: string;
  experiences: { company: string; role: string; location?: string; dates: string; bullets: string[] }[];
  education: { degree: string; school: string; dates: string }[];
  skills: { label: string; items: string }[];
  projects: { name: string; description: string; link?: string }[];
  /** Liens choisis pour CE CV (LinkedIn, portfolio, GitHub, puis ceux qui servent l'offre). Absent sur les anciens CV. */
  links?: { label: string; url: string }[];
  certifications: string[];
  languages: string;
  extras?: string;
  /** Photo sur CE CV (case à droite du CV). Absent = pas de photo : un CV généré n'en a jamais tant qu'on ne l'ajoute pas. La photo elle-même est dans `profile_photos`, jamais dans le CV. */
  show_photo?: boolean;
  ats_keywords_used: string[];
  notes_for_candidate: string[];
};

/**
 * Lettre de motivation. Les lettres récentes sont découpées en parties (salutation, paragraphes, formule, destinataire, date) pour être mises en page
 * par un modèle ; `body` en garde le texte complet. Les anciennes lettres n'ont que `body` : voir lib/letter.ts.
 */
export type LetterDoc = {
  subject: string;
  body: string;
  notes_for_candidate: string[];
  greeting?: string;
  paragraphs?: string[];
  signoff?: string;
  recipient?: string;
  /** Date de la lettre : AAAA-MM-JJ, ou un texte libre si la personne l'a réécrite. */
  date?: string;
  /** Titre affiché sous le nom, le même que sur le CV de la même offre. */
  headline?: string;
};
/** Message court à envoyer en message privé (MP LinkedIn ou autre messagerie) : un seul texte, sans mise en page ni PDF (lib/direct-message.ts). */
export type MessageDoc = {
  body: string;
  notes_for_candidate: string[];
};
export type PrepDoc = {
  pitch_60s: string;
  likely_questions: { question: string; angle: string }[];
  questions_to_ask: string[];
  company_research_todo: string[];
};

export const REJECT_REASONS = [
  { id: "trop_senior", label: "Trop senior" },
  { id: "metier", label: "Pas mon métier" },
  { id: "lieu", label: "Lieu / trajet" },
  { id: "salaire", label: "Salaire" },
  { id: "contrat", label: "Type de contrat" },
  { id: "secteur", label: "Secteur" },
  { id: "entreprise", label: "Cette entreprise" },
  { id: "doublon", label: "Déjà vue" },
  { id: "expiree", label: "Offre plus disponible" },
  { id: "autre", label: "Autre" },
] as const;
/** Raisons qui ne disent rien de tes goûts (annonce retirée, déjà vue, tri en lot) : l'app n'en tire aucune règle. */
/** Raison d'une sélection écartée en lot sans que la personne en ait choisi une (Recommandées › « Écarter la sélection ») : neutre, elle ne dit rien des goûts. */
export const BULK_REASON = "en_lot";
export const NEUTRAL_REASONS: readonly string[] = ["score_bas", "expiree", "doublon", "ancienne", "fit_stage", "fit_alternance", "fit_metier", "fit_phrase", "fit_texte", "garde", BULK_REASON];

/**
 * « Autre » peut s'accompagner d'un pourquoi libre, facultatif (ex. « offre entièrement en anglais »).
 * Il est rangé dans la même colonne que la raison, sous la forme « autre: texte » : aucune migration de base à faire.
 */
export const OTHER_REASON = "autre";
export const REASON_NOTE_MAX = 200;
export function withReasonNote(id: string, note?: string | null): string {
  const n = (note ?? "").replace(/\s+/g, " ").trim().slice(0, REASON_NOTE_MAX);
  return id === OTHER_REASON && n ? `${OTHER_REASON}: ${n}` : id;
}
/** La raison sans son pourquoi libre : c'est elle qu'on compte et dont l'app apprend. */
/** Raisons posées par l'app avec leur détail (« fit_phrase:anglais courant », « fit_texte:demande 5 ans d'expérience ») : comptées sous leur nom seul. */
export const DETAILED_REASONS = ["fit_phrase", "fit_texte"] as const;
export const reasonKey = (r?: string | null): string | null => {
  if (!r) return r ?? null;
  if (r.startsWith(`${OTHER_REASON}:`)) return OTHER_REASON;
  const d = DETAILED_REASONS.find((x) => r.startsWith(`${x}:`));
  return d ?? r;
};
/** Le détail d'une raison posée par l'app (« anglais courant »), sans son nom. */
export const reasonDetail = (r?: string | null): string => {
  const d = r && DETAILED_REASONS.find((x) => r.startsWith(`${x}:`));
  return d && r ? r.slice(d.length + 1).trim() : "";
};
export const reasonNote = (r?: string | null): string => (r && r.startsWith(`${OTHER_REASON}:`) ? r.slice(OTHER_REASON.length + 1).trim() : "");
/** Raison reçue du navigateur : une des raisons connues, ou « autre » avec son pourquoi, borné. */
export function cleanReason(r?: string | null): string | null {
  if (!r || typeof r !== "string") return null;
  return r.startsWith(`${OTHER_REASON}:`) ? withReasonNote(OTHER_REASON, reasonNote(r)) : r.slice(0, 40);
}

// « score_bas » vient du tri en lot : pas proposé comme choix, mais affiché dans les stats
export const rejectLabel = (id?: string | null) => {
  const note = reasonNote(id);
  if (note) return `Autre : ${note}`;
  if (reasonKey(id) === "fit_phrase") return reasonDetail(id) ? `Phrase refusée : « ${reasonDetail(id)} »` : "Phrase refusée";
  if (reasonKey(id) === "fit_texte") return reasonDetail(id) ? `Annonce lue : ${reasonDetail(id)}` : "Annonce lue";
  return id === "score_bas" ? "Score trop bas" : id === BULK_REASON ? "Écartée en lot" : id === "fit_stage" ? "Stage" : id === "fit_alternance" ? "Alternance" : id === "fit_metier" ? "Métier éloigné" : REJECT_REASONS.find((r) => r.id === id)?.label ?? id ?? "";
};
/** Pour l'insérer dans une phrase : « trop senior », mais le pourquoi libre garde sa casse. */
export const rejectLabelInline = (id?: string | null) => (reasonNote(id) ? rejectLabel(id) : rejectLabel(id).toLowerCase());

/* ---------- Questionnaire d'accueil et diagnostic ---------- */

/** Zone de recherche : tout le pays, des départements ou des villes (une ville se cherche dans son département). */
export type SearchZone = {
  scope: "france" | "departement" | "ville";
  departments: { code: string; name: string }[];
  cities: { name: string; dept: string; deptName?: string }[];
};

export type OnboardingAnswers = {
  target_roles: string[];      // métiers visés (liste ou saisie libre)
  contracts: string[];         // CDI, CDD, Freelance, Alternance, Stage, Intérim
  zone: SearchZone | null;     // où chercher
  location: string;            // villes visées, en clair (déduit de la zone)
  mobility: string;            // zone en clair (déduit de la zone)
  remote: string[];            // Présentiel, Hybride, Full remote ; vide = peu importe
  experience_years: string[];  // tranches d'expérience, plusieurs possibles
  availability: string;        // Immédiate, Sous 1 mois, Sous 3 mois
  salary: string;              // prétentions, libre
  search_since: string;        // depuis combien de temps
  applications_per_week: string;
  daily_quota: string;         // candidatures visées par jour (« 15 ») ; vide = pas de réponse, 10 par défaut
  responses: string;           // Aucune réponse, Refus sans entretien, Entretiens sans offre, Ça avance
  blockers: string;            // ce qui coince selon la personne
  sectors: string[];
};

export type Diagnostic = {
  /** 0-100 : qualité du CV pour les cibles visées. `null` pour un CV maître : aucune note (il n'est pas fait pour être envoyé, voir `master`). */
  overall_score: number | null;
  /** Diagnostic d'un CV MAÎTRE (case cochée au dépôt) : complétude pour nourrir le profil, sans note ni « prêt à envoyer » ni conseil de raccourcir. */
  master?: boolean;
  verdict: string;                     // 3-4 phrases franches
  positioning: { recommended_targets: { title: string; why: string }[]; comment: string };
  strengths: string[];
  issues: { issue: string; severity: "bloquant" | "important" | "mineur"; fix: string }[];
  inconsistencies: string[];
  missing_metrics: string[];
  ats: { ok: string[]; problems: string[] };
  search_strategy: string;             // lecture des réponses au questionnaire : où ça bloque
  actions: { action: string; why: string; priority: "haute" | "moyenne" | "basse" }[];
  changes_since_last?: string[];       // pour un CV redéposé : ce qui a changé / progressé
};

/** Nom lisible d'une variante de CV (ex : data_bi → « CV Data BI »). */
export function variantLabel(v: string | null | undefined) {
  if (!v) return "";
  if (v === "data_bi") return "CV Data BI";
  if (v === "ba_amoa") return "CV BA / AMOA";
  const t = v.replace(/_/g, " ").trim();
  return `CV ${t.charAt(0).toUpperCase()}${t.slice(1)}`; // ex : data_analyst → « CV Data analyst »
}
