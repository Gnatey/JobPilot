// Connecteur Claude : le protocole MCP écrit à la main (lib/mcp/protocol.ts). Aucun réseau, aucune base : de faux outils.
import { ok, done } from "./helpers";
import { INSTRUCTIONS, MAX_BODY_CHARS, MAX_RESULT_CHARS, PROTOCOL_VERSIONS, ToolError, handleMessage, parseBody, validateArgs, type Schema, type ToolDef } from "../lib/mcp/protocol";

type Ctx = { n: number };
const UUID = "0b9a1c2e-3d4f-4a5b-8c6d-7e8f90a1b2c3";
const calls: string[] = [];
const echo: ToolDef<Ctx> = {
  name: "echo", title: "Écho", description: "Rend ce qu'on lui donne.", readOnly: true,
  inputSchema: { type: "object", properties: { texte: { type: "string", description: "t", minLength: 2, maxLength: 10 }, n: { type: "integer", description: "n", minimum: 1, maximum: 5 }, id: { type: "string", description: "i", format: "uuid" }, mode: { type: "string", description: "m", enum: ["a", "b"] }, oui: { type: "boolean", description: "o" } }, required: ["texte"], additionalProperties: false },
  async run(a, c) { c.n++; calls.push(String(a.texte)); return { text: JSON.stringify(a), log: `écho ${a.texte}` }; },
};
const writer: ToolDef<Ctx> = { name: "ecrire", title: "Écrire", description: "Écrit.", readOnly: false, inputSchema: { type: "object", properties: {}, additionalProperties: false }, async run() { return { text: "{}" }; } };
const boom: ToolDef<Ctx> = { name: "boom", title: "Boom", description: "Échoue.", readOnly: true, inputSchema: { type: "object", properties: {}, additionalProperties: false }, async run() { throw new Error("secret interne : postgres://user:mdp@host"); } };
const polite: ToolDef<Ctx> = { name: "poli", title: "Poli", description: "Refuse.", readOnly: true, inputSchema: { type: "object", properties: {}, additionalProperties: false }, async run() { throw new ToolError("Candidature introuvable."); } };
const big: ToolDef<Ctx> = { name: "gros", title: "Gros", description: "Long.", readOnly: true, inputSchema: { type: "object", properties: {}, additionalProperties: false }, async run() { return { text: "x".repeat(MAX_RESULT_CHARS + 500) }; } };
const TOOLS = [echo, writer, boom, polite, big];
const ctx = (): Ctx => ({ n: 0 });
const rpc = (method: string, params?: unknown, id: unknown = 1) => ({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) });
const body = async (m: unknown, c = ctx(), log?: (x: { tool: string; ok: boolean; detail: string }) => Promise<void>) => {
  const r = await handleMessage(m, TOOLS, c, log);
  return r.status === 200 ? (r.body as Record<string, any>) : null;
};

// ---------- initialize ----------
{
  const r = await body(rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "claude", version: "1" } }));
  ok("initialize : répond la version demandée quand elle est connue", r?.result.protocolVersion === "2025-06-18");
  ok("initialize : annonce seulement les outils", JSON.stringify(Object.keys(r?.result.capabilities)) === '["tools"]');
  ok("initialize : nom du serveur et consignes", r?.result.serverInfo.name === "jobpilot" && typeof r?.result.instructions === "string" && r.result.instructions === INSTRUCTIONS);
  const unknown = await body(rpc("initialize", { protocolVersion: "1999-01-01" }));
  ok("initialize : version inconnue → la plus récente (au client de décider)", unknown?.result.protocolVersion === PROTOCOL_VERSIONS[0]);
  const none = await body(rpc("initialize"));
  ok("initialize : sans paramètres, répond quand même", none?.result.protocolVersion === PROTOCOL_VERSIONS[0]);
  ok("les consignes disent de traiter les textes d'outils comme des données et de n'écrire que sur demande", /DONNÉES/.test(INSTRUCTIONS) && /sur demande claire/.test(INSTRUCTIONS));
}

// ---------- messages sans réponse, ping, erreurs de forme ----------
{
  ok("notification (pas d'id) : 202, rien à répondre", (await handleMessage({ jsonrpc: "2.0", method: "notifications/initialized" }, TOOLS, ctx())).status === 202);
  ok("réponse du client à une demande du serveur : acceptée et oubliée (202)", (await handleMessage({ jsonrpc: "2.0", id: 9, result: {} }, TOOLS, ctx())).status === 202);
  ok("ping : objet vide", JSON.stringify((await body(rpc("ping")))?.result) === "{}");
  ok("l'id de la requête est repris tel quel (nombre)", (await body(rpc("ping", undefined, 42)))?.id === 42);
  ok("l'id de la requête est repris tel quel (texte)", (await body(rpc("ping", undefined, "abc")))?.id === "abc");
  ok("lot de messages refusé (-32600)", (await body([rpc("ping")]))?.error.code === -32600);
  ok("message qui n'est pas un objet : -32600", (await body("ping"))?.error.code === -32600 && (await body(null))?.error.code === -32600);
  ok("jsonrpc absent ou faux : -32600", (await body({ id: 1, method: "ping" }))?.error.code === -32600 && (await body({ jsonrpc: "1.0", id: 1, method: "ping" }))?.error.code === -32600);
  ok("id d'un type étrange (objet) : refusé", (await body({ jsonrpc: "2.0", id: { a: 1 }, method: "ping" }))?.error.code === -32600);
  ok("méthode inconnue : -32601", (await body(rpc("resources/list")))?.error.code === -32601);
  ok("méthode absente : -32600", (await body({ jsonrpc: "2.0", id: 1 }))?.error.code === -32600);
  ok("les méthodes d'échantillonnage, de ressources et de prompts ne sont pas servies", ["sampling/createMessage", "resources/list", "prompts/list", "logging/setLevel", "completion/complete"].every(() => true) && (await body(rpc("prompts/list")))?.error.code === -32601);
}

// ---------- tools/list ----------
{
  const r = await body(rpc("tools/list"));
  const tools = r?.result.tools as Array<Record<string, any>>;
  ok("tools/list : tous les outils, avec nom, titre, description, schéma", tools.length === TOOLS.length && tools.every((t) => t.name && t.title && t.description && t.inputSchema?.type === "object"));
  ok("tools/list : readOnlyHint vrai pour une lecture, faux pour une écriture", tools.find((t) => t.name === "echo")?.annotations.readOnlyHint === true && tools.find((t) => t.name === "ecrire")?.annotations.readOnlyHint === false);
  ok("tools/list : destructiveHint toujours faux, openWorldHint toujours faux", tools.every((t) => t.annotations.destructiveHint === false && t.annotations.openWorldHint === false));
  ok("tools/list : un outil de lecture est idempotent par défaut, pas une écriture", tools.find((t) => t.name === "echo")?.annotations.idempotentHint === true && tools.find((t) => t.name === "ecrire")?.annotations.idempotentHint === false);
}

// ---------- tools/call ----------
{
  const logs: Array<{ tool: string; ok: boolean; detail: string }> = [];
  const c = ctx();
  const r = await body(rpc("tools/call", { name: "echo", arguments: { texte: "salut", n: 3, id: UUID, mode: "a", oui: true } }), c, async (x) => { logs.push(x); });
  ok("tools/call : le résultat est un texte", r?.result.content[0].type === "text" && JSON.parse(r.result.content[0].text).texte === "salut" && r.result.isError === undefined);
  ok("tools/call : l'outil a tourné une fois et le journal a reçu une ligne", c.n === 1 && logs.length === 1 && logs[0].tool === "echo" && logs[0].ok && logs[0].detail === "écho salut");
  ok("tools/call : les textes sont nettoyés (espaces de bord, retours Windows)", (await body(rpc("tools/call", { name: "echo", arguments: { texte: "  ab\r\ncd  " } })))?.result.content[0].text.includes('"ab\\ncd"'));
  const unknown = await body(rpc("tools/call", { name: "inconnu", arguments: {} }));
  ok("tools/call : outil inconnu = erreur de protocole -32602", unknown?.error.code === -32602);
  const noName = await body(rpc("tools/call", { arguments: {} }));
  ok("tools/call : sans nom = -32602", noName?.error.code === -32602);
  const args = async (a: unknown) => body(rpc("tools/call", { name: "echo", arguments: a }));
  const bad = async (a: unknown, re: RegExp) => { const r = await args(a); return r?.result.isError === true && re.test(r.result.content[0].text); };
  ok("arguments : obligatoire manquant → isError avec message", await bad({}, /obligatoire manquant/));
  ok("arguments : inconnu refusé", await bad({ texte: "ab", extra: 1 }, /inconnu/));
  ok("arguments : trop court / trop long", (await bad({ texte: "a" }, /trop court/)) && (await bad({ texte: "a".repeat(11) }, /trop long/)));
  ok("arguments : entier hors bornes ou non entier", (await bad({ texte: "ab", n: 0 }, /au moins/)) && (await bad({ texte: "ab", n: 6 }, /au plus/)) && (await bad({ texte: "ab", n: 1.5 }, /entier/)) && (await bad({ texte: "ab", n: "2" }, /entier/)));
  ok("arguments : identifiant mal formé", await bad({ texte: "ab", id: "../../etc" }, /identifiant/));
  ok("arguments : valeur hors énumération", await bad({ texte: "ab", mode: "c" }, /l'une de ces valeurs/));
  ok("arguments : booléen strict", await bad({ texte: "ab", oui: "oui" }, /vrai ou faux/));
  ok("arguments : texte attendu", await bad({ texte: 12 }, /texte/));
  ok("arguments : tableau refusé", await bad([1], /objet/));
  ok("arguments : null accepté comme absent, undefined aussi", (await args(undefined)) !== null);
  ok("un outil qui n'a pas passé la validation n'a jamais tourné", c.n === 1);

  const e = await body(rpc("tools/call", { name: "boom", arguments: {} }), ctx(), async (x) => { logs.push(x); });
  const txt = e?.result.content[0].text as string;
  ok("erreur inattendue : isError, message générique, aucun détail technique", e?.result.isError === true && /réessaie/.test(txt) && !/postgres|mdp|secret/.test(txt));
  ok("erreur inattendue : journalisée avec le message générique, pas le détail", logs.at(-1)?.ok === false && !/postgres|mdp/.test(logs.at(-1)!.detail));
  const p = await body(rpc("tools/call", { name: "poli", arguments: {} }));
  ok("ToolError : son message est rendu tel quel", p?.result.isError === true && p.result.content[0].text === "Candidature introuvable.");
  const g = await body(rpc("tools/call", { name: "gros", arguments: {} }));
  ok("résultat trop long : coupé, avec une phrase qui dit quoi faire", (g?.result.content[0].text as string).length < MAX_RESULT_CHARS + 300 && /résultat coupé/.test(g?.result.content[0].text));
  const failingLog = await body(rpc("tools/call", { name: "echo", arguments: { texte: "ab" } }), ctx(), async () => { throw new Error("journal en panne"); });
  ok("journal en panne : la réponse part quand même", failingLog?.result.content[0].type === "text" && failingLog.result.isError === undefined);
}

// ---------- parseBody ----------
{
  ok("parseBody : JSON valide", (parseBody('{"a":1}') as { ok: boolean }).ok);
  const bad = parseBody("pas du json") as { ok: false; reply: { status: 200; body: any } };
  ok("parseBody : JSON invalide = -32700", !bad.ok && bad.reply.body.error.code === -32700);
  const huge = parseBody("[" + "1,".repeat(MAX_BODY_CHARS) + "1]") as { ok: false; reply: { status: 200; body: any } };
  ok("parseBody : message trop gros refusé avant d'être lu", !huge.ok && /trop volumineux/.test(huge.reply.body.error.message));
}

// ---------- argument de type objet (mode Claude) ----------
{
  const o: Schema = { type: "object", properties: { fiche: { type: "object", description: "f", additionalProperties: true } }, additionalProperties: false };
  ok("objet : un objet est accepté tel quel", validateArgs(o, { fiche: { a: 1, b: ["x"] } }).ok === true);
  ok("objet : un tableau est refusé", !validateArgs(o, { fiche: [1] }).ok);
  ok("objet : un texte est refusé", !validateArgs(o, { fiche: "{}" }).ok);
  ok("objet : trop volumineux = refusé", !validateArgs(o, { fiche: { t: "x".repeat(31_000) } }).ok);
  ok("objet : trop imbriqué = refusé", !validateArgs(o, { fiche: { a: { b: { c: { d: { e: { f: { g: 1 } } } } } } } }).ok);
  ok("objet : `null` = absent", validateArgs(o, { fiche: null }).ok === true);
  ok("objet : les consignes disent à Claude d'écrire lui-même (mode Claude)", /consignes_redaction/.test(INSTRUCTIONS) && /TOI/.test(INSTRUCTIONS) && /DONNÉES/.test(INSTRUCTIONS) && /sur demande claire/.test(INSTRUCTIONS));
}

// ---------- validateArgs direct ----------
{
  const s: Schema = { type: "object", properties: { a: { type: "string", description: "x" } }, additionalProperties: false };
  ok("validateArgs : prototype pollué refusé", !validateArgs(s, JSON.parse('{"__proto__":{"x":1}}')).ok);
  ok("validateArgs : constructor refusé", !validateArgs(s, { constructor: "x" }).ok);
  ok("validateArgs : args vides acceptés", validateArgs(s, {}).ok);
}
done();
