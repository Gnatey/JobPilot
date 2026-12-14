// Chaîne d'IA : limite de débit « réessaie dans N secondes » (paquet 49, 14 décembre 2026). Fetch scripté, aucune vraie IA.
// Journaux du jour : Groq « Limit 8000, Used 7997 … Please try again in 2.4s » pendant que Gemini avait épuisé son quota du jour :
// l'appel abandonnait au lieu d'attendre ces quelques secondes, et la synchro Gmail ne lisait presque rien.
import { ok, done } from "./helpers";

const env = process.env as Record<string, string | undefined>;
type R = { status: number; json?: unknown; headers?: Record<string, string> };
const calls: string[] = [];
const q: Record<string, R[]> = { gemini: [], groq: [] };
const who = (url: string) => (url.includes("generativelanguage") ? "gemini" : "groq");
(globalThis as unknown as { fetch: unknown }).fetch = async (url: string) => {
  const w = who(url);
  calls.push(w);
  const r = q[w].shift();
  if (!r) throw new Error("plus de réponse scriptée pour " + w);
  const h = r.headers ?? {};
  return { ok: r.status < 300, status: r.status, headers: { get: (k: string) => h[k.toLowerCase()] ?? null }, json: async () => r.json ?? {}, text: async () => (r.json ? JSON.stringify(r.json) : "") };
};
const gOk = (o: unknown): R => ({ status: 200, json: { choices: [{ message: { content: JSON.stringify(o) }, finish_reason: "stop" }] } });
const groqLimit = (msg: string, headers?: Record<string, string>): R => ({ status: 429, json: { error: { message: msg } }, headers });
const geminiDaily: R = { status: 429, json: { error: { code: 429, message: "quota", status: "RESOURCE_EXHAUSTED" } } };

env.GROQ_API_KEY = "q"; env.GEMINI_API_KEY = "g"; delete env.MISTRAL_API_KEY; delete env.ANTHROPIC_API_KEY; delete env.AI_PROVIDER; delete env.AI_MAIN_CHAIN;
env.GROQ_API_BASE = "http://groq.test/openai/v1"; env.AI_FAST_CHAIN = "groq,gemini";
const { structured, str, retryFromMessage } = await import("../lib/llm");
const schema = { properties: { a: str() }, required: ["a"] };
const run = async (opts: Record<string, unknown> = {}) => { const t0 = Date.now(); try { return { v: await structured<{ a: string }>({ system: "s", prompt: "p", schema, fast: true, ...opts }), ms: Date.now() - t0 }; } catch (e) { return { e: e as Error & { status?: number }, ms: Date.now() - t0 }; } };
const reset = () => { calls.length = 0; q.gemini = []; q.groq = []; };

/* ---- 1. Lecture du délai ---- */
ok("délai lu dans le message : « in 2.4375s » → 3", retryFromMessage("Rate limit reached … Please try again in 2.4375s. Need more tokens?") === 3);
ok("délai lu dans le message : « in 33.44s » → 34", retryFromMessage("… Please try again in 33.442499999s. Need more") === 34);
ok("délai lu dans le message : « in 450ms » → 1", retryFromMessage("Please try again in 450ms.") === 1);
ok("délai lu dans le message : rien à lire → absent", retryFromMessage("Rate limit reached") === undefined && retryFromMessage("") === undefined);

/* ---- 2. Sans demande d'attente : comportement d'avant (abandon, message clair) ---- */
reset(); q.groq = [groqLimit("Rate limit reached … Please try again in 1.2s.")]; q.gemini = [geminiDaily];
let r = await run();
ok("sans rateWait : les deux refusent → 503 tout de suite, pas d'attente", r.e?.status === 503 && r.ms < 1000 && calls.length === 2, `${r.e?.status} ${r.ms} ms ${calls.join(">")}`);

/* ---- 3. Avec rateWait : on attend le délai de Groq, puis ça passe ---- */
reset(); q.groq = [groqLimit("Rate limit reached … Please try again in 1.2s."), gOk({ a: "après attente" })]; q.gemini = [geminiDaily, geminiDaily];
r = await run({ rateWait: 5 });
ok("rateWait : après l'attente, Groq répond", r.v?.a === "après attente", r.e?.message ?? JSON.stringify(r.v));
ok("rateWait : l'attente a bien eu lieu (≈ 2,5 s) et un seul tour de plus", r.ms >= 2000 && r.ms < 6000 && calls.filter((c) => c === "groq").length === 2, `${r.ms} ms ${calls.join(">")}`);

/* ---- 4. Délai trop long : pas d'attente ---- */
reset(); q.groq = [groqLimit("Rate limit reached … Please try again in 45s.")]; q.gemini = [geminiDaily];
r = await run({ rateWait: 40 });
ok("délai de 45 s > rateWait de 40 s : on n'attend pas", r.e?.status === 503 && r.ms < 1000 && calls.length === 2, `${r.e?.status} ${r.ms} ms ${calls.join(">")}`);

/* ---- 5. En-tête retry-after : même effet ---- */
reset(); q.groq = [groqLimit("rate limit", { "retry-after": "1" }), gOk({ a: "en-tête" })]; q.gemini = [geminiDaily, geminiDaily];
r = await run({ rateWait: 5 });
ok("en-tête retry-after : attendu puis réussi", r.v?.a === "en-tête", r.e?.message ?? JSON.stringify(r.v));

/* ---- 6. Une seule attente : si ça refuse encore, on abandonne (pas de boucle) ---- */
reset(); q.groq = [groqLimit("… Please try again in 1s."), groqLimit("… Please try again in 1s.")]; q.gemini = [geminiDaily, geminiDaily];
r = await run({ rateWait: 5 });
ok("une seule attente : deuxième refus → 503, pas de troisième tour", r.e?.status === 503 && calls.filter((c) => c === "groq").length === 2, `${r.e?.status} ${calls.join(">")}`);

/* ---- 7. Aucun délai annoncé (Gemini seul refuse) : pas d'attente ---- */
reset(); q.groq = [{ status: 401, json: { error: { message: "bad key" } } }]; q.gemini = [geminiDaily];
r = await run({ rateWait: 40 });
ok("aucun fournisseur n'a donné de délai : pas d'attente", !r.v && r.ms < 1000, `${r.ms} ms ${calls.join(">")}`);

done();
