/**
 * Photo d'identité du profil maître, et choix de l'afficher ou non SUR CHAQUE CV (logique pure, testée par `tests/photo.test.ts`).
 *
 * - La photo n'est PAS dans le profil (`profiles.data`) : elle vit dans sa table `profile_photos` (mise à jour 9 de la base). Le profil est lu partout et
 *   recopié dans les consignes des IA : une image n'a rien à y faire, et rien ne doit pouvoir la leur envoyer (`tests/photo.test.ts` le vérifie).
 * - Le choix « avec / sans photo » est une case du CV lui-même (`CvDoc.show_photo`), éteinte par défaut : un CV généré n'a jamais de photo tant qu'on ne
 *   l'ajoute pas. Les modèles reçoivent la photo en propriété (`photo`) et ne l'affichent que si ce choix est fait.
 * - Une image décorative : texte alternatif vide, jamais citée dans le texte du CV ; un logiciel de tri (ATS) l'ignore, le PDF garde son texte.
 */
import type { CvDoc } from "./types";

/** Cadre 3:4 (comme une photo d'identité), en pixels : 300 × 400 donne environ 250 points par pouce à 30 × 40 mm (taille sur le CV). */
export const PHOTO_W = 300;
export const PHOTO_H = 400;
/** Taille maximale de la photo rangée (adresse `data:` en base 64). Une photo de 300 × 400 en JPEG pèse environ 60 000 signes ; le reste est une marge. */
export const MAX_PHOTO_CHARS = 150_000;
const PREFIX = "data:image/jpeg;base64,";

/**
 * Rend la photo si c'est bien une image JPEG en base 64 d'une taille raisonnable, sinon null. Le navigateur convertit toujours en JPEG avant l'envoi
 * (`components/photo-frame.tsx`) : le serveur n'accepte que cela (« /9j/ » est le début de tout fichier JPEG), jamais un SVG ni une autre adresse.
 */
export function readPhotoData(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (value.length < 200 || value.length > MAX_PHOTO_CHARS) return null;
  if (!value.startsWith(PREFIX + "/9j/")) return null;
  return /^[A-Za-z0-9+/]+={0,2}$/.test(value.slice(PREFIX.length)) ? value : null;
}

/** Zone de l'image d'origine à garder pour remplir un cadre 3:4 : centrée en largeur, un peu vers le haut en hauteur (un visage est dans la partie haute). */
export function cropBox(width: number, height: number, topBias = 0.2): { sx: number; sy: number; sw: number; sh: number } | null {
  if (!(width > 0) || !(height > 0)) return null;
  const target = PHOTO_W / PHOTO_H;
  if (width / height > target) {
    const sw = Math.round(height * target);
    return { sx: Math.round((width - sw) / 2), sy: 0, sw, sh: height };
  }
  const sh = Math.round(width / target);
  return { sx: 0, sy: Math.round((height - sh) * topBias), sw: width, sh };
}

/** La photo à donner au modèle du CV : seulement si la case « photo » de CE CV est cochée ET qu'une photo existe. */
export function photoForCv(cv: Pick<CvDoc, "show_photo"> | null | undefined, photo: string | null | undefined): string | null {
  return cv?.show_photo === true && photo ? photo : null;
}

/** Allume ou éteint la photo d'un CV (éteint = le champ disparaît, comme sur un CV qui n'en a jamais eu). */
export function setShowPhoto(cv: CvDoc, on: boolean): void {
  if (on) cv.show_photo = true;
  else delete cv.show_photo;
}
