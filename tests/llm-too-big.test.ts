// Chaîne d'IA : une demande plus grosse que la limite de débit du palier gratuit de Groq (413 impossible à réduire). Fetch scripté, aucune vraie IA.
//
// Constat du 11 décembre 2026 (journaux Vercel, 5 erreurs en 24 h sur analyse, relecture et CV) : « Groq (openai/gpt-oss-120b) : Request too large … on_demand …
// Limit 8000, Requested 10903 » s'affichait tel quel à l'écran quand Groq était le dernier fournisseur de la chaîne (erreur ordinaire, pas « saturé »).
import { ok, done } from "./helpers";

const env = process.env as Record<string, string | undefined>;
type R = { status: number; json?: unknown };
const calls: { who: string; body: Record<string, unknown> }[] = [];
const q: Record<string, R[]> = { gemini: [], mistral: [] };
let promptTokens = 9000; // taille de la consigne chez Groq, hors place de réponse
const LIMIT = 8000;
const who = (url: string) => (url.includes("generativelanguage") ? "gemini" : url.includes("groq") ? "groq" : "mistral");
const reply = (status: number, json?: unknown) => ({ ok: status < 300, status, headers: { get: () => null }, json: async () => json ?? {}, text: async () => (json ? JSON.stringify(json) : "") });
(globalThis as unknown as { fetch: unknown }).fetch = async (url: string, init: { body: string }) => {
  const w = who(url);
  const body = JSON.parse(init.body) as Record<string, unknown>;
  calls.push({ who: w, body });
  if (w === "groq") {
    // Comme Groq : jetons de la consigne + place de réponse demandée, par minute
    const requested = promptTokens + Number(body.max_completion_tokens);
    if (requested > LIMIT) {
      return reply(413, { error: { message: `Request too large for model \`openai/gpt-oss-120b\` in organization \`org_x\` service tier \`on_demand\` on tokens per minute (TPM): Limit ${LIMIT}, Requested ${requested}, please reduce your message size and try again. Need more tokens? Upgrade to Dev Tier today at https://console.groq.com/settings/billing` } });
    }
    return reply(200, { choices: [{ message: { content: JSON.stringify({ a: "groq" }) }, finish_reason: "stop" }] });
  }
  const r = q[w].shift();
  if (!r) throw new Error("plus de réponse scriptée pour " + w);
  return reply(r.status, r.json);
};
const gOk = (a: string): R => ({ status: 200, json: { candidates: [{ content: { parts: [{ text: JSON.stringify({ a }) }] }, finishReason: "STOP" }] } });
const gGarbage: R = { status: 200, json: { candidates: [{ content: { parts: [{ text: "pas du json" }] }, finishReason: "STOP" }] } };
const down: R = { status: 503, json: { error: { message: "The model is overloaded", status: "UNAVAILABLE" } } };

env.GROQ_API_KEY = "q"; env.GEMINI_API_KEY = "g"; env.MISTRAL_API_KEY = "m"; delete env.ANTHROPIC_API_KEY; delete env.AI_PROVIDER;
env.GROQ_API_BASE = "http://groq.test/openai/v1"; env.MISTRAL_API_BASE = "http://mistral.test/v1"; env.GEMINI_API_BASE = "http://generativelanguage.test";
const { structured, str } = await import("../lib/llm");
const schema = { properties: { a: str() }, required: ["a"] };
type Err = Error & { status?: number };
const run = async () => { try { return { v: await structured<{ a: string }>({ system: "s", prompt: "p", schema }) }; } catch (e) { return { e: e as Err }; } };
const seq = () => calls.map((c) => c.who).join(">");
const reset = (tokens = 9000) => { calls.length = 0; q.gemini = []; q.mistral = []; promptTokens = tokens; };
const RAW = /Request too large|on_demand|Limit \d+|Dev Tier|org_/;

// 1. Gemini et Mistral saturés, Groq dernier et trop petit pour la demande : message commun clair, une seule tentative chez Groq
env.AI_MAIN_CHAIN = "gemini,mistral,groq";
reset(); q.gemini = [down]; q.mistral = [down];
let r = await run();
ok("toutes les IA indisponibles dont Groq trop petit → 503 clair", r.e?.status === 503 && !!r.e && !RAW.test(r.e.message), `${r.e?.status} ${r.e?.message}`);
ok("le message dit que la demande est trop grosse pour Groq", /Groq \(demande trop grosse pour sa limite gratuite\)/.test(r.e?.message ?? ""), r.e?.message);
ok("Groq n'est pas réessayé pour rien (une réduction impossible = un seul appel)", calls.filter((c) => c.who === "groq").length === 1, seq());

// 2. Groq dernier, un autre fournisseur a seulement donné une réponse illisible : l'erreur de Groq remonte, mais en clair et en 503
env.AI_MAIN_CHAIN = "gemini,groq";
reset(); q.gemini = [gGarbage, gGarbage];
r = await run();
ok("Groq dernier et trop petit → 503, jamais le texte brut du fournisseur", r.e?.status === 503 && !!r.e && !RAW.test(r.e.message), `${r.e?.status} ${r.e?.message}`);
ok("la phrase nomme Groq et rassure (rien n'est perdu)", /Groq ne peut pas traiter une demande aussi grosse/.test(r.e?.message ?? "") && /rien n'est perdu/.test(r.e?.message ?? ""), r.e?.message);

// 3. Groq seul dans la chaîne
env.AI_MAIN_CHAIN = "groq";
reset();
r = await run();
ok("Groq seul et trop petit → 503 clair", r.e?.status === 503 && !!r.e && !RAW.test(r.e.message), `${r.e?.status} ${r.e?.message}`);

// 4. Groq d'abord, un autre fournisseur prend la suite : la demande est servie
env.AI_MAIN_CHAIN = "groq,gemini";
reset(); q.gemini = [gOk("gemini")];
r = await run();
ok("413 impossible à réduire → le fournisseur suivant répond", r.v?.a === "gemini" && seq() === "groq>gemini", `${seq()} ${r.e?.message ?? ""}`);

// 5. 413 réductible (la consigne tient, c'est la place de réponse qui dépasse) : toujours réduit, toujours servi par Groq
env.AI_MAIN_CHAIN = "groq";
reset(3000);
r = await run();
ok("413 réductible → Groq réessaie avec moins de place de réponse et répond", r.v?.a === "groq" && seq() === "groq>groq" && Number(calls[1].body.max_completion_tokens) < Number(calls[0].body.max_completion_tokens), `${seq()} ${calls.map((c) => c.body.max_completion_tokens).join(" → ")} ${r.e?.message ?? ""}`);

// 6. Une autre erreur de Groq (400 sur tout, par exemple) garde son comportement d'avant : erreur ordinaire, fournisseur suivant
env.AI_MAIN_CHAIN = "groq,gemini";
reset(); q.gemini = [gOk("gemini")];
const realFetch = (globalThis as unknown as { fetch: (u: string, i: { body: string }) => Promise<unknown> }).fetch;
(globalThis as unknown as { fetch: unknown }).fetch = async (url: string, init: { body: string }) => {
  if (who(url) === "groq") { calls.push({ who: "groq", body: JSON.parse(init.body) }); return reply(404, { error: { message: "model not found" } }); }
  return realFetch(url, init);
};
r = await run();
ok("une autre erreur de Groq passe toujours au fournisseur suivant", r.v?.a === "gemini" && seq() === "groq>gemini", `${seq()} ${r.e?.message ?? ""}`);

done();
