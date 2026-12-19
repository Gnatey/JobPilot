/**
 * Connecteur Claude (paquet 55, 18 décembre 2026) : ce que le jeton du connecteur a le droit de faire dans la base. Logique pure, testée par
 * tests/mcp-access.test.ts (règles) et tests/oauth-rls.test.ts (vraie base PGlite : chaque case du tableau est vérifiée en jeton réel).
 *
 * Un jeton émis par le serveur OAuth de Supabase est un jeton ordinaire (même clé, même `sub`) avec une revendication de plus : `client_id`.
 * Il ouvre donc, sans rien d'autre, toutes les tables par l'API publique de Supabase (clé « anon » + ce jeton), pas seulement notre route MCP.
 * La mise à jour 10 de la base (`scripts/upgrade.sql`) ajoute des politiques RESTRICTIVES qui ne laissent passer le jeton du connecteur que là où
 * ce tableau le dit ; une session normale (sans `client_id`) n'est jamais touchée.
 *
 * RÈGLE : toute nouvelle table doit être classée ici, sinon `tests/oauth-rls.test.ts` échoue. Dans le doute : tout refusé.
 */

export type Cmd = "select" | "insert" | "update" | "delete";
export const CMDS: readonly Cmd[] = ["select", "insert", "update", "delete"];

export type Access = Readonly<Record<Cmd, boolean>>;
const A = (...allowed: Cmd[]): Access => ({ select: allowed.includes("select"), insert: allowed.includes("insert"), update: allowed.includes("update"), delete: allowed.includes("delete") });

/**
 * Ce que le connecteur peut faire, table par table.
 *  - Rien : Gmail (jeton chiffré, e-mails rangés : règle « Limited Use » de Google, la page Confidentialité promet qu'ils ne partent qu'aux IA qui n'apprennent pas ; les tables
 *    `gmail_accounts` et `emails` restent fermées au jeton). Exception étroite (mise à jour 12) : la FONCTION `oauth_gmail_token()` rend au jeton SON propre jeton Gmail, chiffré,
 *    que seul le serveur peut ouvrir (lib/mcp/mail.ts) pour lire la boîte en lecture seule, à la demande de la personne ;
 *    photo, usage d'IA, diagnostics de CV, analyses d'auto-amélioration, recherches enregistrées, et le profil brut (il porte le lien secret de l'agenda :
 *    le connecteur lit le profil par la fonction `oauth_profile()`, qui le retire).
 *  - Lecture seule : historique des statuts, textes d'annonces gardés.
 *  - Offres : lecture, ajout et modification (le connecteur analyse une offre et la classe : paquet 57, mise à jour 11). Documents (CV, lettres, messages) : lecture et ajout,
 *    jamais de modification. Recommandations : lecture et modification (« analysée », « écartée »), jamais d'ajout ni d'effacement.
 *  - Aucune suppression, nulle part : le connecteur dépose du travail, il n'en efface pas.
 *  - Candidatures : lecture, création et changement (statut, notes…), jamais de suppression. Éléments du dossier : lecture et ajout (jamais de modification ni d'effacement).
 *  - Journal du connecteur (`mcp_log`) : le jeton n'écrit que dans ce journal, il ne peut ni le lire ni le corriger ni l'effacer.
 */
export const OAUTH_ACCESS: Readonly<Record<string, Access>> = {
  profiles: A(),
  gmail_accounts: A(),
  emails: A(),
  insights: A(),
  searches: A(),
  diagnostics: A(),
  ai_usage: A(),
  profile_photos: A(),
  offers: A("select", "insert", "update"),
  status_history: A("select"),
  documents: A("select", "insert"),
  recommendations: A("select", "update"),
  application_texts: A("select"),
  applications: A("select", "insert", "update"),
  application_entries: A("select", "insert"),
  mcp_log: A("insert"),
};

/** Tables sans aucune politique (personne n'y touche directement) : hors de ce tableau. */
export const NO_POLICY_TABLES: readonly string[] = ["rate_hits"];

/** Nom de la politique restrictive qui refuse une commande, ou toutes à la fois. */
export const policyName = (cmd: Cmd | "all") => (cmd === "all" ? "oauth_block" : `oauth_no_${cmd}`);

/** Les politiques restrictives que la mise à jour 10 doit créer, calculées d'après le tableau : [table, nom]. */
export function expectedPolicies(access: Readonly<Record<string, Access>> = OAUTH_ACCESS): [string, string][] {
  const out: [string, string][] = [];
  for (const [table, a] of Object.entries(access)) {
    const denied = CMDS.filter((c) => !a[c]);
    if (denied.length === CMDS.length) out.push([table, policyName("all")]);
    else for (const c of denied) out.push([table, policyName(c)]);
  }
  return out;
}

/** Tables sur lesquelles le connecteur écrit : sert à décrire ce que « Autoriser » accorde. */
export const writableTables = (access: Readonly<Record<string, Access>> = OAUTH_ACCESS) =>
  Object.entries(access).filter(([, a]) => a.insert || a.update).map(([t]) => t);
