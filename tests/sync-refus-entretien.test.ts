// Synchro Gmail → Suivi, de bout en bout (18 décembre 2026) : deux REFUS (Thales, Bouygues Telecom) passés en « Entretien ».
// Faux Gmail (extrait coupé comme le vrai, message entier à part), fausse IA qui ne voit QUE l'extrait et y lit une avancée, fausse base.
// Aucune vraie IA ni vrai Gmail.
import { ok, done } from "./helpers";
import { fakeSupabase, type Row } from "./fake-supabase";

const env = process.env as Record<string, string | undefined>;
env.GOOGLE_CLIENT_ID = "id"; env.GOOGLE_CLIENT_SECRET = "secret"; env.SUPABASE_SERVICE_ROLE_KEY = "service-test";
env.GROQ_API_KEY = "q"; env.GEMINI_API_KEY = "g"; delete env.MISTRAL_API_KEY; delete env.ANTHROPIC_API_KEY; delete env.AI_PROVIDER; delete env.AI_MAIN_CHAIN;
env.GROQ_API_BASE = "http://groq.test/openai/v1"; env.AI_FAST_CHAIN = "groq,gemini";

type Mail = { id: string; from: string; subject: string; snippet: string; body: string; at: number; category: string; company: string; job: string; bodyFails?: boolean };
let mailbox: Mail[] = [];
let bodyReads = 0;
const NOW = Date.now();
const json = (status: number, body: unknown) => ({ ok: status < 300, status, headers: { get: () => null }, json: async () => body, text: async () => JSON.stringify(body) });
const b64 = (t: string) => Buffer.from(t, "utf8").toString("base64url");

function promptOf(o: unknown): string | null {
  if (typeof o === "string") return o.includes("Emails :\n") ? o : null;
  if (o && typeof o === "object") for (const v of Object.values(o as Record<string, unknown>)) { const r = promptOf(v); if (r) return r; }
  return null;
}
/** L'IA du banc lit l'EXTRAIT envoyé : « décidé d'avancer dans le » et « apprécié en apprendre davantage » se lisent comme une avancée (ce qui s'est passé pour de vrai). */
function classify(prompt: string) {
  const sent = JSON.parse(prompt.slice(prompt.indexOf("Emails :\n") + 9)) as { id: string; snippet: string }[];
  const items = sent.map((e) => { const m = mailbox.find((x) => x.id === e.id)!; return { id: m.id, category: m.category, company: m.company, job_title: m.job, is_job_related: true }; });
  return { items };
}

(globalThis as unknown as { fetch: unknown }).fetch = async (url: string, init?: { body?: string }) => {
  if (url.startsWith("https://oauth2.googleapis.com/token")) return json(200, { access_token: "at" });
  if (url.endsWith("/users/me/profile")) return json(200, { emailAddress: "moi@gmail.test" });
  if (url.includes("gmail.googleapis.com/gmail/v1/users/me/messages?")) {
    const all = mailbox.slice().sort((a, b) => b.at - a.at).map((m) => ({ id: m.id, threadId: "t-" + m.id }));
    return json(200, { messages: all });
  }
  const one = /\/users\/me\/messages\/([^?]+)\?(.*)/.exec(url);
  if (one) {
    const m = mailbox.find((x) => x.id === one[1]);
    if (!m) return json(404, {});
    const headers = [{ name: "From", value: m.from }, { name: "Subject", value: m.subject }, { name: "Date", value: new Date(m.at).toUTCString() }];
    if (one[2].includes("format=full")) {
      bodyReads++;
      if (m.bodyFails) return json(500, {});
      return json(200, { id: m.id, payload: { headers, mimeType: "multipart/alternative", parts: [{ mimeType: "text/plain", body: { data: b64(m.body) } }, { mimeType: "text/html", body: { data: b64(`<html><body><p>${m.body}</p></body></html>`) } }] } });
    }
    return json(200, { id: m.id, threadId: "t-" + m.id, snippet: m.snippet, internalDate: String(m.at), labelIds: ["INBOX"], payload: { headers } });
  }
  if (url.includes("groq")) {
    const body = JSON.parse(init!.body!) as { messages: unknown };
    return json(200, { choices: [{ message: { content: JSON.stringify(classify(promptOf(body)!)) }, finish_reason: "stop" }] });
  }
  if (url.includes("generativelanguage")) return json(200, { candidates: [{ content: { parts: [{ text: JSON.stringify(classify(promptOf(JSON.parse(init!.body!))!)) }] }, finishReason: "STOP" }] });
  throw new Error("appel inattendu : " + url);
};

const { syncGmail } = await import("../lib/sync");

const BOUYGUES_BODY = "Bonjour Juliana, Nous vous remercions pour votre candidature au poste de Data analyst Power BI et Anaplan F/H. Après avoir étudié attentivement votre profil, nous avons décidé d'avancer dans le processus de recrutement avec d'autres candidats dont les parcours et compétences correspondent davantage à nos attentes. Nous espérons que vous trouverez rapidement l’opportunité qui vous correspond.";
const THALES_BODY = "Bonjour Juliana, Merci beaucoup pour votre candidature au poste de Compensation HR Data Analyst - F/H (R0334306) et pour le temps que vous y avez consacré. Nous avons vraiment apprécié en apprendre davantage sur vous et votre expérience. Après un examen attentif de votre candidature, nous avons décidé de poursuivre le processus avec d’autres candidats pour ce poste.";

const bouygues = (over: Partial<Mail> = {}): Mail => ({
  id: "bt-1", from: "Les équipes recrutements du Groupe Bouygues Telecom <recrutement@sf.bouyguestelecom.fr>", subject: "BOUYGUES TELECOM – Votre candidature à l'offre Data analyst Power BI et Anaplan F/H",
  snippet: "Bonjour Juliana, Nous vous remercions pour votre candidature au poste de Data analyst Power BI et Anaplan F/H. Après avoir étudié attentivement votre profil, nous avons décidé d&#39;avancer dans le",
  body: BOUYGUES_BODY, at: NOW - 17 * 36e5, category: "entretien", company: "Bouygues Telecom", job: "Data analyst Power BI et Anaplan F/H", ...over,
});
const thales = (over: Partial<Mail> = {}): Mail => ({
  id: "th-1", from: "Thales <noreply@thalesgroup.test>", subject: "Thales | Mise à jour de votre candidature",
  snippet: "Bonjour Juliana, Merci beaucoup pour votre candidature au poste de Compensation HR Data Analyst - F/H (R0334306) et pour le temps que vous y avez consacré. Nous avons vraiment apprécié en apprendre davantage sur vous",
  body: THALES_BODY, at: NOW - 20 * 36e5, category: "entretien", company: "Thales", job: "Compensation HR Data Analyst", ...over,
});
const invite = (): Mail => ({
  id: "ac-1", from: "rh@acme.test", subject: "Votre candidature : Business Analyst", snippet: "Bonjour, nous avons étudié votre candidature avec attention et souhaiterions échanger avec vous. Pourriez-vous…",
  body: "Bonjour, nous avons étudié votre candidature avec attention et souhaiterions échanger avec vous. Pourriez-vous nous indiquer vos disponibilités cette semaine ?", at: NOW - 30 * 36e5, category: "entretien", company: "Acme", job: "Business Analyst",
});
const apps = (): Row[] => [
  { id: "a-bt", user_id: "u1", company: "Bouygues Telecom", title: "Data Analyst Power Bi et Anaplan H/F", status: "postule", applied_at: "2026-12-14" },
  { id: "a-th", user_id: "u1", company: "Thales", title: "Compensation HR Data Analyst", status: "postule", applied_at: "2026-12-10" },
  { id: "a-ac", user_id: "u1", company: "Acme", title: "Business Analyst", status: "postule", applied_at: "2026-12-12" },
];
const world = () => fakeSupabase({
  gmail_accounts: [{ user_id: "u1", refresh_token: "rt", email: "moi@gmail.test", last_sync_at: new Date(NOW - 864e5).toISOString() }],
  profiles: [{ user_id: "u1", data: {} }], applications: apps(), emails: [],
});
const status = (t: Record<string, Row[]>, id: string) => t.applications.find((a) => a.id === id)?.status;
const email = (t: Record<string, Row[]>, id: string) => t.emails.find((e) => e.gmail_id === id);

/* ---- 1. Les deux refus lus par une IA qui ne voit que l'extrait : les cartes ne passent plus en Entretien ---- */
mailbox = [bouygues(), thales(), invite()];
bodyReads = 0;
let w = world();
await syncGmail(w.sb, "u1");
ok("Bouygues Telecom : la carte passe en Refusé, pas en Entretien", status(w.tables, "a-bt") === "refuse", String(status(w.tables, "a-bt")));
ok("Thales : la carte passe en Refusé, pas en Entretien", status(w.tables, "a-th") === "refuse", String(status(w.tables, "a-th")));
ok("une vraie invitation (disponibilités demandées) passe toujours la carte en Entretien", status(w.tables, "a-ac") === "entretien", String(status(w.tables, "a-ac")));
ok("l'e-mail rangé de Bouygues est classé « refus »", email(w.tables, "bt-1")?.category === "refus", String(email(w.tables, "bt-1")?.category));
ok("l'e-mail rangé de Thales est classé « refus »", email(w.tables, "th-1")?.category === "refus");
const bs = String(email(w.tables, "bt-1")?.snippet ?? "");
ok("l'extrait rangé est le début du VRAI message : la phrase de refus y est, entités décodées", /avec d'autres candidats/.test(bs) && !/&#39;/.test(bs), bs.slice(0, 80));
ok("l'extrait rangé ne dépasse pas 600 signes (+ le « … »)", bs.length <= 601, String(bs.length));
ok("une requête de lecture du message par e-mail relu (3), pas une de plus", bodyReads === 3, String(bodyReads));

/* ---- 2. Gmail refuse de livrer le message : repli sur l'extrait (limite assumée) ---- */
mailbox = [bouygues({ bodyFails: true })];
w = world();
await syncGmail(w.sb, "u1");
ok("limite : message illisible, extrait coupé : la catégorie de l'IA est gardée (la carte avance comme avant, rien ne plante)", status(w.tables, "a-bt") === "entretien", String(status(w.tables, "a-bt")));
ok("limite : l'e-mail est tout de même rangé", !!email(w.tables, "bt-1"));
ok("limite : l'extrait rangé est décodé même sans le message", !/&#39;/.test(String(email(w.tables, "bt-1")?.snippet ?? "")));

/* ---- 3. Un extrait qui contient déjà le refus est corrigé même sans lire le message ---- */
mailbox = [bouygues({ snippet: "Nous avons décidé de poursuivre le processus avec d&#39;autres candidats pour ce poste.", bodyFails: true })];
w = world();
await syncGmail(w.sb, "u1");
ok("extrait complet + Gmail muet : le refus est reconnu quand même", status(w.tables, "a-bt") === "refuse", String(status(w.tables, "a-bt")));

/* ---- 4. Les catégories hors contrôle ne déclenchent aucune lecture de message ---- */
mailbox = [bouygues({ id: "x-1", category: "alerte_offres" }), bouygues({ id: "x-2", category: "refus" }), bouygues({ id: "x-3", category: "relance_recruteur" })];
bodyReads = 0;
w = world();
await syncGmail(w.sb, "u1");
ok("alerte, refus et relance de recruteur : aucune lecture de message", bodyReads === 0, String(bodyReads));

done();
