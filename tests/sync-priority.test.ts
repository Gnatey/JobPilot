// COPIE ADAPTÉE du banc de tests/sync-suivi.test.ts pour le paquet 49 (14 décembre 2026) : IA gratuite à sa limite.
// (original : Synchro Gmail → Suivi, de bout en bout (7 décembre 2026) : faux Gmail, fausse IA qui applique la limite de débit du palier gratuit de Groq
// (8 000 jetons par minute, consigne + place de réponse), fausse base. Aucune vraie IA ni vrai Gmail.
//
// Juliana : « je continue à recevoir des réponses de recruteurs et mon onglet Suivi n'est pas à jour ». Le test du 2 décembre ne lisait que le texte du code ;
// celui-ci fait tourner la synchro et regarde ce qui arrive aux cartes.
import { ok, done } from "./helpers";
import { fakeSupabase, type Row } from "./fake-supabase";

const env = process.env as Record<string, string | undefined>;
env.GOOGLE_CLIENT_ID = "id"; env.GOOGLE_CLIENT_SECRET = "secret"; env.SUPABASE_SERVICE_ROLE_KEY = "service-test";
env.GROQ_API_KEY = "q"; env.GEMINI_API_KEY = "g"; delete env.MISTRAL_API_KEY; delete env.ANTHROPIC_API_KEY; delete env.AI_PROVIDER; delete env.AI_MAIN_CHAIN;
env.GROQ_API_BASE = "http://groq.test/openai/v1"; env.AI_FAST_CHAIN = "groq,gemini";

type Mail = { id: string; from: string; subject: string; snippet: string; at: number; category: string; company: string; job: string };
let mailbox: Mail[] = [];
const stats = { groqOk: 0, groqRejected: 0, gemini: 0, biggest: 0, served: 0, refused: 0 };
let allow = Infinity; // nombre de paquets d'e-mails que l'IA veut bien classer avant d'être « à sa limite »
const DAY = 864e5, NOW = Date.now();
const json = (status: number, body: unknown) => ({ ok: status < 300, status, headers: { get: () => null }, json: async () => body, text: async () => JSON.stringify(body) });

/** Le texte « Emails : [...] » du message, où qu'il soit dans la demande (Groq ou Gemini). */
function promptOf(o: unknown): string | null {
  if (typeof o === "string") return o.includes("Emails :\n") ? o : null;
  if (o && typeof o === "object") for (const v of Object.values(o as Record<string, unknown>)) { const r = promptOf(v); if (r) return r; }
  return null;
}
function classify(prompt: string) {
  const sent = JSON.parse(prompt.slice(prompt.indexOf("Emails :\n") + 9)) as { id: string }[];
  const items = sent.map((e) => { const m = mailbox.find((x) => x.id === e.id)!; return { id: m.id, category: m.category, company: m.company, job_title: m.job, is_job_related: m.category !== "autre" }; });
  return { items };
}

(globalThis as unknown as { fetch: unknown }).fetch = async (url: string, init?: { body?: string }) => {
  if (url.startsWith("https://oauth2.googleapis.com/token")) return json(200, { access_token: "at" });
  if (url.endsWith("/users/me/profile")) return json(200, { emailAddress: "moi@gmail.test" });
  if (url.includes("gmail.googleapis.com/gmail/v1/users/me/messages?")) {
    const p = new URL(url).searchParams;
    const days = Number(/newer_than:(\d+)d/.exec(p.get("q") ?? "")?.[1] ?? 9999);
    const all = mailbox.filter((m) => NOW - m.at <= days * DAY).sort((a, b) => b.at - a.at);
    const from = Number(p.get("pageToken") ?? 0), size = Number(p.get("maxResults") ?? 100);
    const page = all.slice(from, from + size).map((m) => ({ id: m.id, threadId: "t-" + m.id }));
    return json(200, { messages: page, ...(from + size < all.length ? { nextPageToken: String(from + size) } : {}) });
  }
  const meta = /\/users\/me\/messages\/([^?]+)\?/.exec(url);
  if (meta) {
    const m = mailbox.find((x) => x.id === meta[1]);
    if (!m) return json(404, {});
    return json(200, { id: m.id, threadId: "t-" + m.id, snippet: m.snippet, internalDate: String(m.at), labelIds: ["INBOX"], payload: { headers: [{ name: "From", value: m.from }, { name: "Subject", value: m.subject }, { name: "Date", value: new Date(m.at).toUTCString() }] } });
  }
  if (url.includes("groq") || url.includes("generativelanguage")) {
    if (stats.served >= allow) { stats.refused++; return url.includes("groq") ? json(429, { error: { message: "Rate limit reached for model `openai/gpt-oss-20b` in organization `org_x` service tier `on_demand` on tokens per minute (TPM): Limit 8000, Used 7997, Requested 4000. Please try again in 120s." } }) : json(429, { error: { code: 429, message: "quota", status: "RESOURCE_EXHAUSTED" } }); }
    stats.served++;
  }
  if (url.includes("groq")) {
    const body = JSON.parse(init!.body!) as { messages: unknown; max_completion_tokens: number };
    // Estimation prudente de ce que Groq compte : consigne (≈ 3 signes par jeton) + place de réponse demandée
    const requested = Math.ceil(JSON.stringify(body.messages).length / 3) + body.max_completion_tokens;
    stats.biggest = Math.max(stats.biggest, requested);
    if (requested > 8000) {
      stats.groqRejected++;
      return json(413, { error: { message: `Request too large for model \`openai/gpt-oss-20b\` in organization \`org_x\` service tier \`on_demand\` on tokens per minute (TPM): Limit 8000, Requested ${requested}, please reduce your message size and try again.` } });
    }
    stats.groqOk++;
    return json(200, { choices: [{ message: { content: JSON.stringify(classify(promptOf(body)!)) }, finish_reason: "stop" }] });
  }
  if (url.includes("generativelanguage")) {
    stats.gemini++;
    return json(200, { candidates: [{ content: { parts: [{ text: JSON.stringify(classify(promptOf(JSON.parse(init!.body!))!)) }] }, finishReason: "STOP" }] });
  }
  throw new Error("appel inattendu : " + url);
};

const { syncGmail } = await import("../lib/sync");

const recruiter = (n: number, daysAgo: number, company: string, job: string, category: string): Mail => ({
  id: `rec-${n}`, from: `rh${n}@${company.toLowerCase().replace(/\W/g, "")}.test`, subject: `Votre candidature : ${job}`, snippet: `Bonjour, suite à votre candidature pour le poste de ${job} chez ${company}…`,
  at: NOW - daysAgo * DAY, category, company, job,
});
const alert = (n: number, hoursAgo: number): Mail => ({
  id: `alt-${n}`, from: "Alertes emploi <jobalerts-noreply@exemple.test>", subject: `${10 + (n % 20)} nouvelles offres de data analyst pour vous`, at: NOW - hoursAgo * 36e5,
  snippet: "Data Analyst chez Alpha, Paris · Chargé de reporting chez Beta, Lyon · Consultant BI chez Gamma, Nantes · Analyste de données chez Delta, Lille · Voir toutes les offres et postuler directement depuis ce message",
  category: "alerte_offres", company: "", job: "",
});
const apps = (): Row[] => [
  { id: "a-wave", user_id: "u1", company: "Wavestone", title: "Chargé de projet IT", status: "postule", applied_at: "2026-11-20" },
  { id: "a-storm", user_id: "u1", company: "Storm Group", title: "Data Analyst", status: "postule", applied_at: "2026-11-21" },
  { id: "a-acme", user_id: "u1", company: "Acme", title: "Business Analyst", status: "postule", applied_at: "2026-11-22" },
];
const world = (lastSyncDaysAgo: number | null) => fakeSupabase({
  gmail_accounts: [{ user_id: "u1", refresh_token: "rt", email: "moi@gmail.test", last_sync_at: lastSyncDaysAgo == null ? null : new Date(NOW - lastSyncDaysAgo * DAY).toISOString() }],
  profiles: [{ user_id: "u1", data: {} }],
  applications: apps(),
  emails: [],
});
const status = (t: Record<string, Row[]>, id: string) => t.applications.find((a) => a.id === id)?.status;

const noise = (n: number, hoursAgo: number): Mail => ({ id: `bruit-${n}`, from: "Lettre d'information <news@exemple.test>", subject: "Votre talent est notre job : notre sélection de la semaine", snippet: "Découvrez nos conseils, nos webinaires et notre poste de la semaine…", at: NOW - hoursAgo * 36e5, category: "autre", company: "", job: "" });


const spent = () => stats.served;
const reset = () => { stats.groqOk = stats.groqRejected = stats.gemini = stats.biggest = stats.served = stats.refused = 0; };
const mailLines = (w: ReturnType<typeof world>) => w.tables.emails.length;

/* ---- 1. Les deux IA à leur limite après UN paquet : 100 alertes récentes, une invitation de Storm Group vieille de 3 jours ----
 * Avant : les alertes passaient les premières (plus récentes), l'IA s'arrêtait après le premier paquet de 12, l'invitation n'était pas lue
 * et la carte restait « Postulé ». */
mailbox = [recruiter(2, 3, "Storm Group", "Data Analyst", "entretien"), ...Array.from({ length: 100 }, (_, i) => alert(i, 1 + i / 4))];
reset(); allow = 1;
let w = world(1);
let r = (await syncGmail(w.sb, "u1")) as { scanned?: number; updated?: number; partial?: boolean; stopped?: string; left?: number };
ok("IA à sa limite : un seul paquet est classé", spent() === 1 && r.scanned === 12, `${spent()} paquet(s), ${r.scanned} lus`);
ok("IA à sa limite : l'invitation de Storm Group est lue la première et la carte passe en Entretien", status(w.tables, "a-storm") === "entretien", String(status(w.tables, "a-storm")));
ok("IA à sa limite : la synchro le dit (partielle, IA arrêtée) et la date de synchro n'avance pas", r.partial === true && r.stopped === "ia" && new Date(String(w.tables.gmail_accounts[0].last_sync_at)).getTime() < NOW - DAY / 2);
ok("IA à sa limite : le bilan dit combien d'e-mails restent à lire", r.left === 101 - 12, `left = ${r.left}`);

/* ---- 2. Une réponse « refus » plus ancienne que 40 alertes, avec le nom de l'entreprise seulement dans l'adresse de l'expéditeur ---- */
mailbox = [{ ...recruiter(1, 5, "Wavestone", "Chargé de projet IT", "refus"), from: "recrutement@wavestone.test", subject: "Suite donnée", snippet: "Nous avons le regret de vous informer…" }, ...Array.from({ length: 40 }, (_, i) => alert(i, 1 + i / 4))];
reset(); allow = 1;
w = world(1);
r = (await syncGmail(w.sb, "u1")) as { scanned?: number };
ok("adresse de l'expéditeur : le refus de Wavestone est lu avec un seul paquet", status(w.tables, "a-wave") === "refuse", String(status(w.tables, "a-wave")));

/* ---- 3. Les e-mails qui ne citent aucune entreprise suivie restent lus, aux passages suivants (rien n'est écarté) ---- */
mailbox = [recruiter(2, 3, "Storm Group", "Data Analyst", "entretien"), ...Array.from({ length: 30 }, (_, i) => alert(i, 1 + i / 4))];
reset(); allow = Infinity;
w = world(1);
for (let i = 0; i < 6; i++) { const x = (await syncGmail(w.sb, "u1")) as { partial?: boolean }; if (!x.partial) break; }
ok("rien n'est écarté : tous les e-mails finissent rangés", mailLines(w) === 31 && new Set(w.tables.emails.map((e) => e.gmail_id)).size === 31, `${mailLines(w)} rangés`);
ok("rien n'est écarté : la synchro complète avance la date de dernière synchro", new Date(String(w.tables.gmail_accounts[0].last_sync_at)).getTime() > NOW - 60_000);

/* ---- 4. Plus de 120 e-mails à lire : l'invitation, au-delà des 120 plus récents, est quand même vue (en-têtes lus au-delà de 120) ---- */
mailbox = [recruiter(2, 6, "Storm Group", "Data Analyst", "entretien"), ...Array.from({ length: 200 }, (_, i) => alert(i, 1 + i / 20))];
reset(); allow = 1;
w = world(1);
await syncGmail(w.sb, "u1");
ok("au-delà de 120 e-mails : l'invitation d'une entreprise suivie passe avant 200 alertes plus récentes", status(w.tables, "a-storm") === "entretien", String(status(w.tables, "a-storm")));

done();
