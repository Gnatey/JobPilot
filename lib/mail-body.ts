/**
 * Lecture du corps d'un message Gmail (format « full »), partagée par la lecture des alertes (`lib/mail-offers.ts`) et la vérification des e-mails de
 * recruteurs de la synchro (`lib/sync.ts`, `lib/mail-text.ts`). Sans IA.
 */
import { appendText, attr, body, byTag, parseHtml, removeTags, text } from "./html";
import { HttpError } from "./supabase/server";

export type Part = { mimeType?: string; body?: { data?: string }; parts?: Part[] };

function findPart(p: Part, mime: string): string | null {
  if (p.mimeType === mime && p.body?.data) return Buffer.from(p.body.data, "base64url").toString("utf8");
  for (const c of p.parts ?? []) {
    const r = findPart(c, mime);
    if (r) return r;
  }
  return null;
}

/** Texte d'un message Gmail (format « full ») : le HTML nettoyé, avec l'adresse de chaque lien écrite entre crochets, sinon le texte brut. */
export function bodyText(payload: Part): string {
  const html = findPart(payload, "text/html");
  if (html) {
    const doc = parseHtml(html);
    removeTags(doc, "style", "script");
    for (const a of byTag(doc, "a")) {
      const href = attr(a, "href");
      if (href?.startsWith("http")) appendText(a, ` [${href}] `);
    }
    return text(body(doc)).replace(/\s{2,}/g, " ").trim();
  }
  return findPart(payload, "text/plain") ?? "";
}

/** Texte d'un e-mail de recruteur, sans les adresses de liens (inutiles ici) : texte brut d'abord, sinon HTML nettoyé. */
export function plainText(payload: Part): string {
  const plain = findPart(payload, "text/plain");
  if (plain && plain.trim()) return plain;
  const html = findPart(payload, "text/html");
  if (!html) return "";
  const doc = parseHtml(html);
  removeTags(doc, "style", "script", "head");
  return text(body(doc));
}

export async function fetchBody(token: string, id: string): Promise<string> {
  const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=full`, { headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 404) return ""; // supprimé de Gmail : rien à lire
  if (!r.ok) throw new HttpError(502, `Gmail : lecture impossible (${r.status})`);
  const j = (await r.json()) as { payload: Part };
  return bodyText(j.payload);
}

/** Message d'un recruteur : texte seulement, lu en entier côté Gmail mais rendu tel quel (l'appelant en garde le début). */
export async function fetchMailText(token: string, id: string): Promise<string> {
  const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=full`, { headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 404) return "";
  if (!r.ok) throw new HttpError(502, `Gmail : lecture impossible (${r.status})`);
  const j = (await r.json()) as { payload: Part };
  return plainText(j.payload);
}

export type FullMail = { id: string; threadId: string; from: string; to: string; subject: string; date: string; labels: string[]; text: string };

/** Un message en entier (en-têtes et texte, adresses de liens comprises) pour le connecteur Claude. Absent de Gmail (supprimé) : null. */
export async function fetchMessage(token: string, id: string): Promise<FullMail | null> {
  const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=full`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new HttpError(502, `Gmail : lecture impossible (${r.status})`);
  const j = (await r.json()) as { id: string; threadId: string; internalDate?: string; labelIds?: string[]; payload: Part & { headers?: { name: string; value: string }[] } };
  const h = (n: string) => j.payload.headers?.find((x) => x.name.toLowerCase() === n.toLowerCase())?.value ?? "";
  return {
    id: j.id, threadId: j.threadId, from: h("From"), to: h("To"), subject: h("Subject"),
    date: j.internalDate ? new Date(Number(j.internalDate)).toISOString() : "", labels: j.labelIds ?? [], text: bodyText(j.payload),
  };
}
