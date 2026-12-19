// Connecteur Claude : contrôle du jeton, de l'origine, adresses de découverte (lib/mcp/auth.ts) et carte d'accès (lib/mcp/access.ts).
import { ok, done } from "./helpers";
import { ALLOWED_ORIGINS, CALLBACK_PREFIXES, allowedClientIds, bearerToken, judgeClaims, mcpUrl, metadataUrl, originAllowed, protectedResource, safeCallback, wwwAuthenticate } from "../lib/mcp/auth";
import { CMDS, NO_POLICY_TABLES, OAUTH_ACCESS, expectedPolicies, policyName } from "../lib/mcp/access";

const CLIENT = "11111111-2222-4333-8444-555555555555";
const env = { MCP_CLIENT_IDS: CLIENT, OWNER_EMAILS: "juliana@example.test" };
const now = 1_800_000_000;
const good = { sub: "u1", role: "authenticated", client_id: CLIENT, email: "Juliana@Example.test", exp: now + 3000 };
const judge = (c: Record<string, unknown> | null, e: Record<string, string | undefined> = env) => judgeClaims(c, e, now);

// ---------- bearerToken ----------
ok("bearerToken : jeton ordinaire", bearerToken("Bearer abc.def-ghi_jkl") === "abc.def-ghi_jkl");
ok("bearerToken : schéma insensible aux espaces multiples, sensible au mot Bearer", bearerToken("Bearer   abc") === "abc" && bearerToken("bearer abc") === null && bearerToken("Basic abc") === null);
ok("bearerToken : absent, vide, caractères interdits", bearerToken(null) === null && bearerToken("") === null && bearerToken("Bearer ") === null && bearerToken("Bearer a b") === null && bearerToken('Bearer a"b') === null && bearerToken("Bearer a\nb") === null);

// ---------- clients et origines ----------
ok("allowedClientIds : liste séparée par des virgules, espaces retirés", JSON.stringify(allowedClientIds({ MCP_CLIENT_IDS: " a , b,, " })) === '["a","b"]');
ok("allowedClientIds : absent = liste vide (connecteur éteint)", allowedClientIds({}).length === 0 && allowedClientIds({ MCP_CLIENT_IDS: "  " }).length === 0);
ok("originAllowed : pas d'en-tête Origin = permis (Claude côté serveur)", originAllowed(null) && originAllowed(undefined) && originAllowed(""));
ok("originAllowed : claude.ai et claude.com seulement", ALLOWED_ORIGINS.every((o) => originAllowed(o)) && originAllowed("https://CLAUDE.ai"));
ok("originAllowed : tout autre site refusé (rebond DNS, page piégée)", !originAllowed("https://evil.example") && !originAllowed("http://claude.ai") && !originAllowed("https://claude.ai.evil.example") && !originAllowed("null") && !originAllowed("https://evil.example/https://claude.ai"));

// ---------- judgeClaims ----------
{
  const g = judge(good);
  ok("judgeClaims : le propriétaire, avec le bon client, passe", g.ok && g.userId === "u1" && g.clientId === CLIENT && g.email.toLowerCase() === "juliana@example.test");
  const deny = (c: Record<string, unknown> | null, e = env) => { const v = judge(c, e); return v.ok ? null : v; };
  ok("judgeClaims : connecteur éteint (MCP_CLIENT_IDS vide) = 503, même avec un bon jeton", deny(good, { OWNER_EMAILS: env.OWNER_EMAILS })?.status === 503);
  ok("judgeClaims : jeton absent ou vide = 401", deny(null)?.status === 401 && deny({})?.status === 401);
  ok("judgeClaims : sans sub = 401", deny({ ...good, sub: undefined })?.status === 401);
  ok("judgeClaims : compte anonyme = 401", deny({ ...good, is_anonymous: true })?.status === 401);
  ok("judgeClaims : rôle autre qu'authenticated (anon, service_role) = 401", deny({ ...good, role: "anon" })?.status === 401 && deny({ ...good, role: "service_role" })?.status === 401);
  ok("judgeClaims : jeton expiré = 401 (à la seconde près)", deny({ ...good, exp: now - 1 })?.status === 401 && deny({ ...good, exp: now })?.status === 401);
  ok("judgeClaims : sans client_id (une session ordinaire) = 403 : un jeton de navigateur n'ouvre pas le connecteur", deny({ ...good, client_id: undefined })?.status === 403 && deny({ ...good, client_id: undefined })?.code === "wrong_client");
  ok("judgeClaims : client d'une autre application = 403", deny({ ...good, client_id: "autre" })?.code === "wrong_client");
  ok("judgeClaims : client_id d'un autre type (nombre) = 403", deny({ ...good, client_id: 1 })?.code === "wrong_client");
  ok("judgeClaims : un autre compte (un ami) = 403 not_owner", deny({ ...good, email: "ami@example.test" })?.code === "not_owner");
  ok("judgeClaims : sans e-mail = 403", deny({ ...good, email: undefined })?.code === "not_owner");
  ok("judgeClaims : e-mail voisin (suffixe, préfixe) = 403", deny({ ...good, email: "juliana@example.test.evil" })?.code === "not_owner" && deny({ ...good, email: "xjuliana@example.test" })?.code === "not_owner");
  ok("judgeClaims : sans OWNER_EMAILS, personne n'est propriétaire", deny(good, { MCP_CLIENT_IDS: CLIENT })?.code === "not_owner");
  ok("judgeClaims : un client déclaré parmi plusieurs passe", judge({ ...good, client_id: "b" }, { ...env, MCP_CLIENT_IDS: "a,b" }).ok);
  ok("judgeClaims : les messages d'erreur ne contiennent ni jeton ni adresse", [deny({ ...good, email: "ami@example.test" }), deny({ ...good, client_id: "x" }), deny(null)].every((v) => v && !/ami@|example|x$/.test(v.message)));
}

// ---------- adresses de découverte ----------
{
  ok("mcpUrl / metadataUrl : sans « / » en trop", mcpUrl("https://jobpilot-ashy.vercel.app/") === "https://jobpilot-ashy.vercel.app/api/mcp" && metadataUrl("https://x.test") === "https://x.test/.well-known/oauth-protected-resource");
  const w = wwwAuthenticate("https://x.test/.well-known/oauth-protected-resource");
  ok("wwwAuthenticate : Bearer + resource_metadata", w === 'Bearer resource_metadata="https://x.test/.well-known/oauth-protected-resource"');
  ok("wwwAuthenticate : jeton invalide ajoute error=\"invalid_token\"", /error="invalid_token"/.test(wwwAuthenticate("https://x.test/m", "invalid_token")));
  const pr = protectedResource("https://x.test", "https://abc.supabase.co");
  ok("protectedResource : resource = l'adresse MCP exacte, serveur d'autorisation = Supabase", pr.resource === "https://x.test/api/mcp" && pr.authorization_servers[0] === "https://abc.supabase.co/auth/v1");
  ok("protectedResource : jeton seulement par en-tête", JSON.stringify(pr.bearer_methods_supported) === '["header"]');
  ok("protectedResource : aucun secret (pas de clé, pas d'identifiant de client)", !/key|secret|client/i.test(JSON.stringify(pr).replace(/authorization_servers/g, "")));
}

// ---------- adresse de retour ----------
{
  ok("safeCallback : l'adresse de Claude, avec code et état", safeCallback("https://claude.ai/api/mcp/auth_callback?code=abc&state=xyz")?.startsWith("https://claude.ai/api/mcp/auth_callback?") === true);
  ok("safeCallback : claude.com aussi", safeCallback("https://claude.com/api/mcp/auth_callback") !== null);
  ok("safeCallback : tout autre site refusé", [
    "https://evil.example/api/mcp/auth_callback", "https://claude.ai.evil.example/api/mcp/auth_callback", "http://claude.ai/api/mcp/auth_callback", "https://claude.ai/autre", "https://claude.ai/api/mcp/auth_callback/../x",
    "https://user:pw@claude.ai/api/mcp/auth_callback", "javascript:alert(1)", "//claude.ai/api/mcp/auth_callback", "claude.ai/api/mcp/auth_callback", "https://claude.ai@evil.example/api/mcp/auth_callback", "https://claude.ai:8443/api/mcp/auth_callback",
  ].every((u) => safeCallback(u) === null), "une adresse piégée est passée");
  ok("safeCallback : pas du texte = refusé", safeCallback(null) === null && safeCallback(42) === null && safeCallback(undefined) === null);
  ok("CALLBACK_PREFIXES : exactement les deux adresses de Claude", CALLBACK_PREFIXES.length === 2 && CALLBACK_PREFIXES.every((p) => /^https:\/\/claude\.(ai|com)\/api\/mcp\/auth_callback$/.test(p)));
}

// ---------- carte d'accès ----------
{
  ok("access : le profil brut, Gmail, e-mails, photo, usage d'IA, diagnostics, analyses, recherches : rien du tout", ["profiles", "gmail_accounts", "emails", "profile_photos", "ai_usage", "diagnostics", "insights", "searches"].every((t) => CMDS.every((c) => OAUTH_ACCESS[t][c] === false)));
  ok("access : le jeton ne supprime rien, nulle part", Object.values(OAUTH_ACCESS).every((a) => a.delete === false));
  ok("access : historique de statut et textes gardés : lecture seule", ["status_history", "application_texts"].every((t) => OAUTH_ACCESS[t].select && !OAUTH_ACCESS[t].insert && !OAUTH_ACCESS[t].update));
  ok("access (mise à jour 11) : offres = lire, créer, modifier ; documents = lire, créer ; recommandations = lire, modifier", OAUTH_ACCESS.offers.select && OAUTH_ACCESS.offers.insert && OAUTH_ACCESS.offers.update && OAUTH_ACCESS.documents.select && OAUTH_ACCESS.documents.insert && !OAUTH_ACCESS.documents.update && OAUTH_ACCESS.recommendations.select && OAUTH_ACCESS.recommendations.update && !OAUTH_ACCESS.recommendations.insert);
  ok("access : candidatures lecture/création/changement, dossier lecture/ajout", OAUTH_ACCESS.applications.select && OAUTH_ACCESS.applications.insert && OAUTH_ACCESS.applications.update && OAUTH_ACCESS.application_entries.select && OAUTH_ACCESS.application_entries.insert && !OAUTH_ACCESS.application_entries.update);
  ok("access : le journal du connecteur ne s'écrit qu'en ajout (ni lecture, ni correction)", OAUTH_ACCESS.mcp_log.insert && !OAUTH_ACCESS.mcp_log.select && !OAUTH_ACCESS.mcp_log.update && !OAUTH_ACCESS.mcp_log.delete);
  ok("access : aucune table classée deux fois dans NO_POLICY_TABLES", NO_POLICY_TABLES.every((t) => !(t in OAUTH_ACCESS)));
  const exp = expectedPolicies();
  ok("expectedPolicies : une table toute fermée n'a qu'UNE politique (oauth_block)", exp.filter(([t]) => t === "profiles").length === 1 && exp.some(([t, p]) => t === "profiles" && p === policyName("all")));
  ok("expectedPolicies : applications n'a que oauth_no_delete", JSON.stringify(exp.filter(([t]) => t === "applications")) === '[["applications","oauth_no_delete"]]');
  ok("expectedPolicies : aucune table sans le moindre refus (sinon son classement ne verrouillerait rien)", Object.keys(OAUTH_ACCESS).every((t) => exp.some(([x]) => x === t)));
  ok("policyName : noms stables (le SQL de la mise à jour 10 les écrit en dur)", policyName("all") === "oauth_block" && policyName("select") === "oauth_no_select" && policyName("delete") === "oauth_no_delete");
}
done();
