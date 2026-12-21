/**
 * Bouton « Demander à Claude » (réservé au propriétaire) : lance à la demande la routine « JobPilot du matin » par l'appel web des routines de
 * Claude Code (`POST https://api.anthropic.com/v1/claude_code/routines/<trig_…>/fire`, jeton propre à CETTE routine, qui ne peut rien lire ni rien
 * déclencher d'autre). Logique pure, testée par `tests/claude-run.test.ts` : le serveur ne fait que `fetch` avec ce que cette fonction prépare.
 *
 * Règles : l'adresse DOIT être exactement celle de l'endpoint Anthropic (jamais une adresse libre : pas de requête vers un autre serveur avec le jeton) ;
 * le jeton ne sort jamais (ni réponse, ni journal, ni message d'erreur) ; la session lancée ne reçoit qu'un NOMBRE (la demande « encore N »), une ligne fixe
 * (« DEMANDE_SYNCHRO ») ou un mot de quatre + un identifiant d'offre (« DEMANDE_PIECE »), jamais un texte libre.
 */

const FIRE_URL = /^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/trig_[A-Za-z0-9]{8,64}\/fire$/;
const TOKEN = /^sk-ant-oat01-[A-Za-z0-9_-]{20,400}$/;

export const MIN_MORE = 1;
export const MAX_MORE = 30;
export const DEFAULT_MORE = 10;

/** Retire guillemets, espaces, « Bearer » et « NOM= » collés avec la valeur dans Vercel. */
export function cleanSecret(raw: string | undefined | null): string {
  const unquote = (x: string) => x.replace(/^["'`]+|["'`]+$/g, "").trim();
  let v = unquote((raw ?? "").trim());
  v = v.replace(/^[A-Z_]+\s*=\s*/, "");
  v = unquote(v).replace(/^bearer\s+/i, "");
  return unquote(v);
}

export type RunConfig = { ok: true; url: string; token: string } | { ok: false; why: "absent" | "url" | "token" };

/** Lit la configuration (deux variables d'environnement) : absente = bouton caché ; mal formée = on le dit à l'administratrice. */
export function readRunConfig(env: { url?: string | null; token?: string | null }): RunConfig {
  const url = cleanSecret(env.url);
  const token = cleanSecret(env.token);
  if (!url && !token) return { ok: false, why: "absent" };
  if (!FIRE_URL.test(url)) return { ok: false, why: "url" };
  if (!TOKEN.test(token)) return { ok: false, why: "token" };
  return { ok: true, url, token };
}

/** Nombre demandé : entier de 1 à 30, 10 par défaut ; tout le reste est refusé (jamais arrondi en silence). */
export function readMore(v: unknown): number | null {
  if (v === undefined || v === null || v === "") return DEFAULT_MORE;
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d{1,3}$/.test(v.trim()) ? Number(v.trim()) : NaN;
  return Number.isInteger(n) && n >= MIN_MORE && n <= MAX_MORE ? n : null;
}

/** Le texte transmis à la session : une demande normalisée, rien de libre. La routine ne retient que le nombre. */
export function askText(n: number): string {
  return `DEMANDE_A_LA_DEMANDE encore=${n}`;
}

/** « Tout synchroniser » : la routine travaille sur le STOCK seulement (aucune recherche sur internet), trie, rédige les pièces et met le Suivi à jour. Aucun paramètre. */
export const SYNC_TEXT = "DEMANDE_SYNCHRO";

/**
 * Ce que les boutons de l'appli peuvent demander à Claude : quatre pièces rédigées pour une offre (mêmes mots que `generer_document` du connecteur) et l'analyse
 * d'une offre (`analyse` : refaire celle d'une offre, analyser le texte gardé d'une ligne « À analyser », ou une offre de Recommandées).
 */
export const PIECE_TYPES = ["cv", "lettre", "message", "preparation", "analyse"] as const;
export type PieceType = (typeof PIECE_TYPES)[number];
/** Ce que la session doit lire : une offre (toutes les pièces), une ligne de Suivi ou une recommandation (analyse seulement). Un seul des trois. */
export type PieceTarget = { offre: string } | { ligne: string } | { reco: string };
export type Piece = { type: PieceType } & PieceTarget;
export type TargetKind = "offre" | "ligne" | "reco";
/** La table qui porte chaque cible (la route vérifie qu'elle est à la personne avant tout lancement). */
export const TARGET_TABLE: Record<TargetKind, "offers" | "applications" | "recommendations"> = { offre: "offers", ligne: "applications", reco: "recommendations" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Une demande : un type parmi la liste ET l'identifiant (UUID) d'UNE cible (offre, ligne ou recommandation ; ligne et recommandation seulement pour l'analyse).
 * Tout autre texte est refusé : rien de libre ne part vers la session.
 */
export function readPiece(type: unknown, offre: unknown, ligne?: unknown, reco?: unknown): Piece | null {
  if (typeof type !== "string" || !(PIECE_TYPES as readonly string[]).includes(type)) return null;
  const given = ([["offre", offre], ["ligne", ligne], ["reco", reco]] as [TargetKind, unknown][]).filter(([, v]) => v !== undefined && v !== null && v !== "");
  if (given.length !== 1) return null;
  const [kind, id] = given[0];
  if (typeof id !== "string" || !UUID.test(id)) return null;
  if (kind !== "offre" && type !== "analyse") return null;
  return { type: type as PieceType, [kind]: id.toLowerCase() } as Piece;
}

/** Le genre de cible et son identifiant. */
export function pieceTarget(p: Piece): { kind: TargetKind; id: string } {
  if ("ligne" in p) return { kind: "ligne", id: p.ligne };
  if ("reco" in p) return { kind: "reco", id: p.reco };
  return { kind: "offre", id: p.offre };
}

/** La ligne de départ d'une demande : un mot de la liste, le genre de cible et un identifiant, rien d'autre. */
export function pieceText(p: Piece): string {
  const t = pieceTarget(p);
  return `DEMANDE_PIECE type=${p.type} ${t.kind}=${t.id}`;
}

/** « Plusieurs liens d'un coup » (Analyser une offre) : UNE session analyse toutes les lignes « À analyser » (celles que la personne vient de ranger), rien d'autre. Aucun paramètre. */
export const LINKS_TEXT = "DEMANDE_LIENS";

/** Mode demandé par le navigateur : « sync » (Tout synchroniser), « piece » (un bouton de la page d'une offre), « links » (plusieurs liens collés) ou rien (« Préparer ma journée », avec un nombre). Tout autre texte est refusé. */
export function readMode(v: unknown): "sync" | "piece" | "links" | "ask" | null {
  if (v === undefined || v === null || v === "") return "ask";
  if (v === "sync") return "sync";
  if (v === "piece") return "piece";
  if (v === "links") return "links";
  return null;
}

/** `ask` = un nombre (« encore N »), `"sync"`, `"links"` ou une pièce (type + cible). */
export function fireRequest(cfg: { url: string; token: string }, ask: number | "sync" | "links" | Piece): { url: string; init: RequestInit } {
  return {
    url: cfg.url,
    init: {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        "anthropic-version": "2026-10-21",
        "anthropic-beta": "experimental-cc-routine-2026-04-01",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ text: typeof ask === "number" ? askText(ask) : ask === "sync" ? SYNC_TEXT : ask === "links" ? LINKS_TEXT : pieceText(ask) }),
      redirect: "error",
    },
  };
}

export type FireResult = { ok: true; sessionUrl: string | null } | { ok: false; status: number; message: string };

/** Traduit la réponse d'Anthropic en phrase claire. N'écrit JAMAIS le corps brut (il peut citer le jeton ou l'identifiant). */
export function readFireResponse(status: number, body: unknown, retryAfter?: string | null): FireResult {
  if (status === 200) {
    const url = (body as { claude_code_session_url?: unknown } | null)?.claude_code_session_url;
    const ok = typeof url === "string" && /^https:\/\/claude\.ai\/code\/session_[A-Za-z0-9_-]+$/.test(url);
    return { ok: true, sessionUrl: ok ? (url as string) : null };
  }
  if (status === 401) return { ok: false, status: 502, message: "Le jeton de la routine est refusé : génère-en un nouveau dans claude.ai/code/routines et remplace-le dans Vercel." };
  if (status === 403) return { ok: false, status: 502, message: "Ton compte Claude n'autorise pas ce lancement (offre ou Claude Code sur le web)." };
  if (status === 404) return { ok: false, status: 502, message: "La routine n'existe plus : vérifie l'adresse enregistrée dans Vercel." };
  if (status === 400) return { ok: false, status: 502, message: "La routine est en pause ou la demande est refusée : vérifie-la dans claude.ai/code/routines." };
  if (status === 429) {
    const s = Number(retryAfter);
    const wait = Number.isFinite(s) && s > 0 ? ` Réessaie dans ${s >= 120 ? `${Math.ceil(s / 60)} minutes` : `${Math.ceil(s)} secondes`}.` : " Réessaie plus tard.";
    return { ok: false, status: 429, message: `Claude a atteint sa limite de lancements pour cette heure.${wait}` };
  }
  if (status === 503 || status === 500) return { ok: false, status: 502, message: "Claude est surchargé en ce moment : réessaie dans quelques minutes." };
  return { ok: false, status: 502, message: "Le lancement n'a pas abouti : réessaie dans un instant." };
}
