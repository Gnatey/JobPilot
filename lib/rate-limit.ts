import type { SupabaseClient } from "@supabase/supabase-js";
import { HttpError } from "./supabase/server";

/**
 * Limitation des requêtes par personne (le compteur vit dans la base : fonction rate_limit, voir la fin de scripts/upgrade.sql).
 * Pour les routes sensibles ou lourdes qui n'ont pas déjà un budget d'IA. Tant que la mise à jour de la base n'est pas lancée
 * (Administration › Installation), ou si la base est en panne, aucune limite n'est appliquée : on ne bloque jamais quelqu'un à cause d'un problème de notre côté.
 */
export const LIMITS = {
  /** Vérification de l'ancien mot de passe : sans plafond, un compte volé pourrait servir à deviner le mot de passe, et le plafond de l'authentification est partagé entre tous les comptes (même adresse du serveur). */
  password: { max: 6, windowSec: 600 },
  deleteAccount: { max: 3, windowSec: 3600 },
  /** Export : une dizaine de lectures complètes de tables à chaque appel. */
  exportData: { max: 6, windowSec: 3600 },
  /** Test des sources d'offres (administration) : chaque appel consomme une requête du quota gratuit d'Adzuna et de Jooble. */
  testSources: { max: 10, windowSec: 3600 },
  /** Lancement de la routine de Claude par le bouton (une session par appel, comptée dans l'abonnement Claude ; Anthropic limite à 30 par heure). */
  claudeRun: { max: 6, windowSec: 3600 },
  /** Un bouton de la page d'une offre (CV, lettre, message, préparation) lancé chez Claude : une session par clic, dans l'abonnement Claude (Anthropic : 30 par heure et par routine, tous lancements confondus). */
  claudePiece: { max: 15, windowSec: 3600 },
  /** « Vérifier les annonces » : chaque appel lit jusqu'à 6 pages de sites d'emploi (84 lignes = 14 appels). */
  checkAds: { max: 60, windowSec: 3600 },
  /** Photo du profil : chaque envoi range jusqu'à 150 Ko dans la base. */
  photo: { max: 20, windowSec: 3600 },
  /** Candidature spontanée : chaque appel avec un lien lit une page d'un site d'entreprise. */
  spontaneous: { max: 30, windowSec: 3600 },
  /** Connecteur Claude (/api/mcp) : chaque message (ouverture, liste des outils, appel) compte ; une conversation en fait quelques dizaines, une boucle folle en ferait des milliers. */
  mcp: { max: 600, windowSec: 3600 },
  /** Connecteur Claude, outils qui appellent l'IA ou les sources d'offres (chercher, analyser, rédiger) : chaque appel use le quota gratuit partagé des IA et des sources. */
  mcpAi: { max: 80, windowSec: 3600 },
  /** Lectures de la boîte Gmail par le connecteur Claude (lister ou lire un e-mail : chacune parle à Google). */
  mcpMail: { max: 300, windowSec: 3600 },
  /** Connecteur Claude, `lire_annonce` : chaque appel lit une page d'un site d'emploi ou d'entreprise depuis le serveur (la session de la routine n'atteint presque aucun site). */
  mcpPage: { max: 300, windowSec: 3600 },
  /** Décision sur la page de consentement du connecteur (autoriser / refuser) : quelques essais suffisent. */
  oauthDecision: { max: 20, windowSec: 600 },
} as const;

export type Bucket = keyof typeof LIMITS;

/** Message affiché à la personne (clair, sans mot technique). */
export const tooMany = (bucket: Bucket) => {
  const min = Math.ceil(LIMITS[bucket].windowSec / 60);
  return `Trop de tentatives en peu de temps. Réessaie dans ${min >= 60 ? `${Math.round(min / 60)} h` : `${min} minutes`}.`;
};

/** Compte une demande ; lève une erreur 429 si la personne dépasse la limite de ce seau. */
export async function rateLimit(supabase: SupabaseClient, bucket: Bucket): Promise<void> {
  const { max, windowSec } = LIMITS[bucket];
  const { data, error } = await supabase.rpc("rate_limit", { p_bucket: bucket, p_max: max, p_window: windowSec });
  if (error) return; // script SQL pas encore lancé (ou panne) : pas de limite
  if (data === false) throw new HttpError(429, tooMany(bucket));
}
