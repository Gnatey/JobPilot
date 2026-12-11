// Recherche → « mes e-mails » (11 décembre 2026) : la lecture des alertes emploi se fait à la demande, depuis l'onglet Recherche, jusqu'au nombre d'offres voulu.
// Faux Gmail, fausse IA, fausse base : aucune vraie boîte mail, aucun vrai fournisseur.
import { ok, done } from "./helpers";
import { fakeSupabase, type Row } from "./fake-supabase";

const env = process.env as Record<string, string | undefined>;
env.GOOGLE_CLIENT_ID = "id"; env.GOOGLE_CLIENT_SECRET = "secret"; env.SUPABASE_SERVICE_ROLE_KEY = "service-test";
env.GROQ_API_KEY = "q"; env.GEMINI_API_KEY = "g"; delete env.MISTRAL_API_KEY; delete env.ANTHROPIC_API_KEY; delete env.AI_PROVIDER; delete env.AI_MAIN_CHAIN;
env.GROQ_API_BASE = "http://groq.test/openai/v1"; env.AI_FAST_CHAIN = "groq,gemini";

const DAY = 864e5, NOW = Date.now();
const b64 = (t: string) => Buffer.from(t, "utf8").toString("base64url");
const json = (status: number, body: unknown) => ({ ok: status < 300, status, headers: { get: () => null }, json: async () => body, text: async () => JSON.stringify(body) });

// Chaque e-mail d'alerte porte une marque et la liste de ses offres (ce que « lira » la fausse IA)
type Alert = { id: string; offers: { title: string; company: string; url: string }[] };
let alerts: Alert[] = [];
const net = { gmailBodies: 0, ai: 0, aiDown: false, gmailDown: false, gone: new Set<string>() };

(globalThis as unknown as { fetch: unknown }).fetch = async (url: string, init?: { body?: string }) => {
  if (url.startsWith("https://oauth2.googleapis.com/token")) return json(200, { access_token: "at" });
  const full = /\/users\/me\/messages\/([^?]+)\?format=full/.exec(url);
  if (full) {
    net.gmailBodies++;
    if (net.gmailDown) return json(500, {});
    if (net.gone.has(full[1])) return json(404, {});
    const a = alerts.find((x) => x.id === full[1])!;
    const html = `<html><body><style>.x{}</style><p>MARK-${a.id} nouvelles offres</p>${a.offers.map((o) => `<p><a href="${o.url}">${o.title}</a> chez ${o.company}</p>`).join("")}</body></html>`;
    return json(200, { payload: { mimeType: "multipart/alternative", parts: [{ mimeType: "text/html", body: { data: b64(html) } }] } });
  }
  if (url.includes("groq") || url.includes("generativelanguage")) {
    net.ai++;
    if (net.aiDown) return json(503, { error: { message: "overloaded" } });
    const raw = init!.body!;
    const mark = /MARK-([a-z0-9-]+)/.exec(raw)?.[1];
    const a = alerts.find((x) => x.id === mark);
    const offers = (a?.offers ?? []).map((o) => ({ title: o.title, company: o.company, location: "Paris", url: o.url, snippet: "Data, SQL, Power BI" }));
    return url.includes("groq")
      ? json(200, { choices: [{ message: { content: JSON.stringify({ offers }) }, finish_reason: "stop" }] })
      : json(200, { candidates: [{ content: { parts: [{ text: JSON.stringify({ offers }) }] }, finishReason: "STOP" }] });
  }
  throw new Error("appel inattendu : " + url);
};

const { readAlertMails, bodyText, senderName, ALERT_DAYS } = await import("../lib/mail-offers");

const mail = (id: string, daysAgo: number, category = "alerte_offres"): Row => ({ user_id: "u1", gmail_id: id, thread_id: "t" + id, from_addr: "LinkedIn Job Alerts <jobalerts-noreply@linkedin.com>", subject: "3 nouvelles offres de data analyst", received_at: new Date(NOW - daysAgo * DAY).toISOString(), category });
const alert = (id: string, n: number): Alert => ({ id, offers: Array.from({ length: n }, (_, i) => ({ title: `Data Analyst ${id}-${i}`, company: `Société ${id}-${i}`, url: `https://www.example-jobs.test/offre/${id}-${i}` })) });
const world = (mails: Row[], withGmail = true) => fakeSupabase({
  gmail_accounts: withGmail ? [{ user_id: "u1", refresh_token: "rt", email: "moi@gmail.test" }] : [],
  profiles: [{ user_id: "u1", data: {} }],
  emails: mails, recommendations: [], applications: [],
});
const reset = () => { net.gmailBodies = 0; net.ai = 0; net.aiDown = false; net.gmailDown = false; net.gone.clear(); };
const unread = (t: Record<string, Row[]>) => t.emails.filter((e) => e.category === "alerte_offres").map((e) => e.gmail_id);

/* ---- 0. Briques pures ---- */
const text = bodyText({ mimeType: "text/html", body: { data: b64('<p>Data Analyst <a href="https://x.test/o/1">voir</a></p><script>bad()</script>') } });
ok("le texte du message garde l'adresse de chaque lien entre crochets et retire les scripts", text.includes("[https://x.test/o/1]") && !text.includes("bad()"), text);
ok("le nom de l'expéditeur est lu sans l'adresse", senderName('"LinkedIn Job Alerts" <jobalerts-noreply@linkedin.com>') === "LinkedIn Job Alerts");

/* ---- 1. Le nombre voulu : on lit les alertes les plus récentes jusqu'à l'atteindre, pas plus ---- */
alerts = [alert("m1", 2), alert("m2", 2), alert("m3", 2)];
reset();
let w = world([mail("m1", 1), mail("m2", 2), mail("m3", 3)]);
let spent = 0;
let r = await readAlertMails(w.sb, "u1", { want: 3, spend: async () => { spent++; } });
ok("on veut 3 offres : les 2 alertes les plus récentes suffisent (4 offres)", r.mails === 2 && r.fresh === 4 && r.offers === 4, JSON.stringify(r));
ok("la plus ancienne alerte n'est pas lue (ni Gmail ni IA appelés pour elle)", net.gmailBodies === 2 && net.ai === 2);
ok("il reste 1 alerte à lire, et le bilan le dit", r.left === 1 && JSON.stringify(unread(w.tables)) === JSON.stringify(["m3"]), JSON.stringify(unread(w.tables)));
ok("une action du quota par e-mail lu", spent === 2, String(spent));
ok("les offres sont rangées dans Recommandées, origine « email », avec l'e-mail d'où elles viennent", w.tables.recommendations.length === 4 && w.tables.recommendations.every((x) => x.origin === "email" && typeof x.email_id === "string" && x.url), JSON.stringify(w.tables.recommendations[0]));
ok("les e-mails lus passent en « autre » : ni l'accueil ni les compteurs ne les montrent plus", w.tables.emails.filter((e) => e.category === "autre").map((e) => e.gmail_id).sort().join() === "m1,m2");

/* ---- 2. Un deuxième appui ne relit pas ce qui est lu ---- */
reset();
r = await readAlertMails(w.sb, "u1", { want: 10 });
ok("deuxième appui : seule l'alerte restante est lue", r.mails === 1 && r.left === 0 && net.gmailBodies === 1 && net.ai === 1, JSON.stringify(r));
ok("les 6 offres sont là, sans doublon", w.tables.recommendations.length === 6 && new Set(w.tables.recommendations.map((x) => x.dedupe_key)).size === 6);
reset();
r = await readAlertMails(w.sb, "u1", { want: 10 });
ok("troisième appui : plus rien à lire, aucun appel", r.mails === 0 && r.fresh === 0 && net.gmailBodies === 0 && net.ai === 0);

/* ---- 3. Une offre déjà connue (même adresse dans deux alertes) n'est comptée qu'une fois ---- */
alerts = [{ id: "d1", offers: [{ title: "Data Analyst", company: "Alpha", url: "https://www.example-jobs.test/offre/commune" }] }, { id: "d2", offers: [{ title: "Data Analyst", company: "Alpha", url: "https://www.example-jobs.test/offre/commune" }] }];
reset();
w = world([mail("d1", 1), mail("d2", 2)]);
r = await readAlertMails(w.sb, "u1", { want: 10 });
ok("même offre dans deux alertes : une seule recommandation, comptée une fois", w.tables.recommendations.length === 1 && r.fresh === 1 && r.mails === 2, JSON.stringify(r));

/* ---- 4. Alertes trop anciennes : jamais lues ---- */
alerts = [alert("v1", 1), alert("v2", 1)];
reset();
w = world([mail("v1", 1), mail("v2", ALERT_DAYS + 3)]);
r = await readAlertMails(w.sb, "u1", { want: 10 });
ok(`une alerte de plus de ${ALERT_DAYS} jours n'est pas lue`, r.mails === 1 && net.gmailBodies === 1 && unread(w.tables).join() === "v2", JSON.stringify(r));

/* ---- 5. IA saturée : rien n'est perdu, tout est relu plus tard ---- */
alerts = [alert("i1", 2), alert("i2", 2)];
reset();
w = world([mail("i1", 1), mail("i2", 2)]);
net.aiDown = true;
r = await readAlertMails(w.sb, "u1", { want: 5 });
ok("IA saturée : la lecture s'arrête, dit pourquoi, et aucun e-mail n'est marqué lu", r.stopped === "ia" && r.mails === 0 && unread(w.tables).length === 2 && w.tables.recommendations.length === 0, JSON.stringify(r));
net.aiDown = false;
r = await readAlertMails(w.sb, "u1", { want: 5 });
ok("l'IA revient : les deux alertes sont lues", r.mails === 2 && r.fresh === 4 && unread(w.tables).length === 0, JSON.stringify(r));

/* ---- 6. Gmail ne répond pas : rien n'est marqué ---- */
alerts = [alert("g1", 2)];
reset();
w = world([mail("g1", 1)]);
net.gmailDown = true;
r = await readAlertMails(w.sb, "u1", { want: 5 });
ok("Gmail en panne : arrêt « gmail », l'alerte reste à lire, aucune IA dépensée", r.stopped === "gmail" && unread(w.tables).length === 1 && net.ai === 0, JSON.stringify(r));
net.gmailDown = false; net.gone.add("g1"); reset(); net.gone.add("g1");
r = await readAlertMails(w.sb, "u1", { want: 5 });
ok("e-mail supprimé de Gmail (404) : marqué lu, sans appel d'IA, il ne bloque plus personne", r.mails === 1 && net.ai === 0 && unread(w.tables).length === 0, JSON.stringify(r));

/* ---- 7. Limite d'actions du jour atteinte : on s'arrête, l'alerte reste à lire ---- */
alerts = [alert("q1", 1), alert("q2", 1)];
reset();
w = world([mail("q1", 1), mail("q2", 2)]);
const { HttpError } = await import("../lib/supabase/server");
let calls = 0;
r = await readAlertMails(w.sb, "u1", { want: 5, spend: async () => { if (++calls > 1) throw new HttpError(429, "Tu as atteint ta limite d'actions du jour."); } });
ok("quota atteint au 2e e-mail : arrêt « quota », le 1er est lu, le 2e reste", r.stopped === "quota" && r.mails === 1 && unread(w.tables).length === 1, JSON.stringify(r));

/* ---- 8. Gmail pas connecté, ou rien à lire ---- */
reset();
w = world([mail("z1", 1)], false);
r = await readAlertMails(w.sb, "u1", { want: 5 });
ok("Gmail non connecté : rien n'est tenté, le bilan le dit", r.skipped === "gmail non connecté" && net.gmailBodies === 0, JSON.stringify(r));
w = world([mail("r1", 1, "refus"), mail("r2", 1, "autre")]);
r = await readAlertMails(w.sb, "u1", { want: 5 });
ok("seuls les e-mails d'alerte sont lus (ni les réponses de recruteurs ni les « autre »)", r.mails === 0 && net.gmailBodies === 0 && w.tables.emails.map((e) => e.category).join() === "refus,autre");
done();
