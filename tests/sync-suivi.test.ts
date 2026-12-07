// Synchro Gmail → Suivi, de bout en bout (7 décembre 2026) : faux Gmail, fausse IA qui applique la limite de débit du palier gratuit de Groq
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
const stats = { groqOk: 0, groqRejected: 0, gemini: 0, biggest: 0 };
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
const reset = () => { stats.groqOk = stats.groqRejected = stats.gemini = stats.biggest = 0; };
const noise = (n: number, hoursAgo: number): Mail => ({ id: `bruit-${n}`, from: "Lettre d'information <news@exemple.test>", subject: "Votre talent est notre job : notre sélection de la semaine", snippet: "Découvrez nos conseils, nos webinaires et notre poste de la semaine…", at: NOW - hoursAgo * 36e5, category: "autre", company: "", job: "" });

/* ---- 1. Cas courant : quelques réponses de recruteurs au milieu d'alertes ---- */
mailbox = [recruiter(1, 0.2, "Wavestone", "Chargé de projet IT", "refus"), recruiter(2, 0.3, "Storm Group", "Data Analyst", "entretien"), recruiter(3, 0.4, "Acme", "Business Analyst", "accuse_reception"), ...Array.from({ length: 20 }, (_, i) => alert(i, 1 + i))];
reset();
let w = world(1);
let r = (await syncGmail(w.sb, "u1")) as { updated?: number; partial?: boolean };
ok("cas courant : le refus de Wavestone passe la carte en Refusé", status(w.tables, "a-wave") === "refuse", String(status(w.tables, "a-wave")));
ok("cas courant : l'invitation de Storm Group passe la carte en Entretien", status(w.tables, "a-storm") === "entretien", String(status(w.tables, "a-storm")));
ok("cas courant : l'accusé de réception d'une carte déjà Postulé ne la fait pas reculer ni avancer", status(w.tables, "a-acme") === "postule");
ok("cas courant : les alertes sont rangées sans offre (aucune recommandation écrite)", (w.tables.recommendations ?? []).length === 0 && w.tables.emails.filter((e) => e.category === "alerte_offres").length === 20);
ok("cas courant : la synchro est complète et la date de dernière synchro avance", !r.partial && new Date(String(w.tables.gmail_accounts[0].last_sync_at)).getTime() > NOW - 60_000);

/* ---- 2. Groq (palier gratuit, 8 000 jetons par minute) : un paquet d'e-mails ne doit pas lui être refusé ---- */
mailbox = [recruiter(1, 0.2, "Wavestone", "Chargé de projet IT", "refus"), recruiter(2, 0.3, "Storm Group", "Data Analyst", "entretien"), ...Array.from({ length: 100 }, (_, i) => alert(i, 1 + i / 4))];
reset();
w = world(1);
r = (await syncGmail(w.sb, "u1")) as { updated?: number; partial?: boolean };
ok("Groq : la plus grosse demande de classement reste sous la limite de 8 000 jetons par minute", stats.biggest <= 7000, `plus grosse demande estimée : ${stats.biggest}`);
ok("Groq : aucune demande de classement refusée (413) et rejouée ailleurs", stats.groqRejected === 0, `${stats.groqRejected} refusée(s), ${stats.groqOk} acceptée(s), ${stats.gemini} chez Gemini`);
ok("Groq : c'est Groq qui classe (Gemini n'est qu'un secours)", stats.groqOk > 0 && stats.gemini === 0, `${stats.groqOk} chez Groq, ${stats.gemini} chez Gemini`);
ok("Groq : les deux cartes avancent quand même", status(w.tables, "a-wave") === "refuse" && status(w.tables, "a-storm") === "entretien");

/* ---- 3. Retard : plusieurs jours de synchros incomplètes, puis beaucoup d'e-mails d'un coup ----
 * Dernière synchro complète il y a 9 jours ; 200 alertes arrivées depuis hier ; 3 réponses de recruteurs, plus anciennes (3 à 6 jours).
 * Avant : la synchro ne regardait que les 150 e-mails les plus récents (tous des alertes), en traitait 120, puis avançait sa date : les réponses
 * plus anciennes n'étaient JAMAIS lues. */
mailbox = [...Array.from({ length: 200 }, (_, i) => alert(i, 1 + i / 10)), recruiter(1, 3, "Wavestone", "Chargé de projet IT", "refus"), recruiter(2, 4.5, "Storm Group", "Data Analyst", "entretien"), recruiter(3, 6, "Acme", "Business Analyst", "offre")];
reset();
w = world(9);
const runs: boolean[] = [];
for (let i = 0; i < 8; i++) {
  const x = (await syncGmail(w.sb, "u1")) as { partial?: boolean };
  runs.push(!!x.partial);
  if (!x.partial) break;
}
ok("retard : les trois réponses de recruteurs finissent toutes par être lues", status(w.tables, "a-wave") === "refuse" && status(w.tables, "a-storm") === "entretien" && status(w.tables, "a-acme") === "offre", `${status(w.tables, "a-wave")} / ${status(w.tables, "a-storm")} / ${status(w.tables, "a-acme")}`);
ok("retard : la date de dernière synchro n'avance pas tant qu'il reste des e-mails à lire", runs.slice(0, -1).every(Boolean) && runs.length > 1 && !runs[runs.length - 1], runs.join(","));
ok("retard : tous les e-mails rangés ne le sont qu'une fois (pas de doublon)", new Set(w.tables.emails.map((e) => e.gmail_id)).size === w.tables.emails.length);

/* ---- 4. Des e-mails sans rapport (lettres d'information qui contiennent « job », « poste », « talent »…) ne prennent pas la place des réponses ---- */
mailbox = [...Array.from({ length: 170 }, (_, i) => noise(i, 1 + i / 10)), recruiter(1, 3, "Wavestone", "Chargé de projet IT", "refus")];
reset();
w = world(9);
for (let i = 0; i < 8; i++) { const x = (await syncGmail(w.sb, "u1")) as { partial?: boolean }; if (!x.partial) break; }
ok("sans rapport : la réponse de recruteur, plus ancienne que 170 lettres d'information, est lue", status(w.tables, "a-wave") === "refuse", String(status(w.tables, "a-wave")));
const stubs = w.tables.emails.filter((e) => String(e.gmail_id).startsWith("bruit-"));
ok("sans rapport : ces e-mails sont mémorisés SANS contenu (ni expéditeur, ni objet, ni extrait)", stubs.length === 170 && stubs.every((e) => e.category === "autre" && !e.from_addr && !e.subject && !e.snippet && e.application_id === null), `${stubs.length} mémorisés`);

/* ---- 5. Une synchro de plus ne relit ni ne reclasse rien : aucune IA dépensée ---- */
const before = stats.groqOk + stats.groqRejected + stats.gemini;
const again = (await syncGmail(w.sb, "u1")) as { scanned?: number; partial?: boolean };
ok("rien de nouveau : aucun appel d'IA et aucune nouvelle ligne", stats.groqOk + stats.groqRejected + stats.gemini === before && again.scanned === 0 && !again.partial, `${stats.groqOk + stats.groqRejected + stats.gemini - before} appel(s) de plus`);

/* ---- 6. Une réponse manquée par l'ancienne synchro (lue ni rangée, vieille de 12 jours) est rattrapée à la première synchro ---- */
mailbox = [recruiter(1, 0.3, "Storm Group", "Data Analyst", "entretien"), recruiter(2, 12, "Wavestone", "Chargé de projet IT", "refus")];
reset();
w = world(1); // dernière synchro il y a 1 jour : l'ancienne fenêtre n'aurait regardé que 2 jours
await syncGmail(w.sb, "u1");
ok("rattrapage : la réponse vieille de 12 jours, jamais lue, est prise en compte", status(w.tables, "a-wave") === "refuse" && status(w.tables, "a-storm") === "entretien", `${status(w.tables, "a-wave")} / ${status(w.tables, "a-storm")}`);

done();
