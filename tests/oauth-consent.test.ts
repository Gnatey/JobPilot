// Connecteur Claude : page de consentement et route de décision (lib/oauth-consent.ts), retour après la connexion, et lecture du source des deux fichiers qui l'appliquent.
import { readFileSync } from "node:fs";
import { ok, done } from "./helpers";
import { CONSENT_COOKIE, CONSENT_COOKIE_MAX_AGE, consentReturn, decisionTarget, judgeConsent, readConsentReturn, validAuthorizationId, type ConsentDetails } from "../lib/oauth-consent";

const CLIENT = "11111111-2222-4333-8444-555555555555";
const env = { MCP_CLIENT_IDS: CLIENT, OWNER_EMAILS: "juliana@example.test" };
const good: ConsentDetails = { authorization_id: "abcdEFGH1234", redirect_uri: "https://claude.ai/api/mcp/auth_callback", client: { id: CLIENT, name: "Claude" }, user: { id: "u1", email: "Juliana@Example.test" }, scope: "openid email profile" };
const judge = (o: Partial<ConsentDetails> = {}, e: Record<string, string | undefined> = env) => judgeConsent({ ...good, ...o }, e);

// ---------- judgeConsent ----------
{
  const v = judge();
  ok("le propriétaire, le bon client, le retour chez Claude : on demande", v.kind === "ask" && v.authorizationId === "abcdEFGH1234" && v.callbackHost === "claude.ai" && v.clientName === "Claude");
  ok("les portées sont une liste courte", v.kind === "ask" && v.scopes.join() === "openid,email,profile");
  const r = (o: Partial<ConsentDetails>, e?: Record<string, string | undefined>) => { const x = judge(o, e); return x.kind === "refuse" ? x.reason : "ask"; };
  ok("autre client : refusé", r({ client: { id: "autre" } }) === "client");
  ok("retour ailleurs que chez Claude : refusé", r({ redirect_uri: "https://evil.example/api/mcp/auth_callback" }) === "redirect" && r({ redirect_uri: "http://claude.ai/api/mcp/auth_callback" }) === "redirect");
  ok("autre compte (un ami) : refusé, même avec le bon client", r({ user: { id: "u2", email: "ami@example.test" } }) === "owner");
  ok("sans e-mail : refusé", r({ user: { id: "u2" } }) === "owner" && r({ user: { id: "u2", email: null } }) === "owner");
  ok("connecteur éteint : refusé", r({}, { OWNER_EMAILS: env.OWNER_EMAILS }) === "off");
  ok("claude.com accepté aussi", r({ redirect_uri: "https://claude.com/api/mcp/auth_callback" }) === "ask");
  const friendOff = judge({ user: { id: "u2", email: "ami@example.test" } }, { OWNER_EMAILS: env.OWNER_EMAILS });
  ok("un ami ne voit JAMAIS un détail de configuration (ni « MCP_CLIENT_IDS », ni « Vercel »), même connecteur éteint", friendOff.kind === "refuse" && friendOff.reason === "owner" && !/MCP_|Vercel|variable/i.test(friendOff.message));
  const friendClient = judge({ user: { id: "u2", email: "ami@example.test" }, client: { id: "autre" } });
  ok("un ami ne voit pas non plus l'état du client enregistré", friendClient.kind === "refuse" && friendClient.reason === "owner");
  const named = judge({ client: { id: CLIENT, name: "  <script>alert(1)</script>\nClaude  " } });
  ok("nom de client nettoyé (pas de balise, pas de retour à la ligne, 60 signes)", named.kind === "ask" && !/[<>\n]/.test(named.clientName) && named.clientName.length <= 60);
  const longName = judge({ client: { id: CLIENT, name: "x".repeat(500) } });
  ok("nom de client coupé", longName.kind === "ask" && longName.clientName.length === 60);
  ok("nom vide : « Claude »", (judge({ client: { id: CLIENT, name: " " } }) as { clientName: string }).clientName === "Claude");
  const many = judge({ scope: Array.from({ length: 30 }, (_, i) => `s${i}`).join(" ") });
  ok("portées : 8 au plus", many.kind === "ask" && many.scopes.length === 8);
}

// ---------- identifiants et adresses ----------
{
  ok("validAuthorizationId : identifiant ordinaire", validAuthorizationId("abcdEFGH1234") && validAuthorizationId("a1b2c3d4-e5f6-7890-abcd-ef1234567890"));
  ok("validAuthorizationId : court, long, chemin, balisage, espace, non-texte refusés", ["abc", "a".repeat(201), "../../etc/passwd", "<script>", "ab cd ef gh", "abcd/efgh", "abcd?efgh", "abcdefgh&x=1", ""].every((x) => !validAuthorizationId(x)) && !validAuthorizationId(12345678) && !validAuthorizationId(null));
  ok("decisionTarget : suit Claude, rien d'autre", decisionTarget("https://claude.ai/api/mcp/auth_callback?code=abc&state=xyz") !== null && decisionTarget("https://evil.example/cb?code=abc") === null && decisionTarget("https://claude.ai.evil.example/api/mcp/auth_callback") === null && decisionTarget(undefined) === null && decisionTarget("javascript:alert(1)") === null);
}

// ---------- retour après la connexion ----------
{
  ok("consentReturn : seulement la page de consentement avec son identifiant", consentReturn("/oauth/consent", "?authorization_id=abcdEFGH1234") === "/oauth/consent?authorization_id=abcdEFGH1234");
  ok("consentReturn : l'identifiant doit être valide", consentReturn("/oauth/consent", "?authorization_id=x") === null && consentReturn("/oauth/consent", "?authorization_id=../../x1234") === null && consentReturn("/oauth/consent", "") === null);
  ok("consentReturn : aucun autre paramètre (pas de redirection ouverte, pas de passager)", consentReturn("/oauth/consent", "?authorization_id=abcdEFGH1234&next=https://evil.example") === null && consentReturn("/oauth/consent", "?authorization_id=abcdEFGH1234&authorization_id=zzzzzzzz1") === null);
  ok("consentReturn : un autre chemin ne passe pas", ["/", "/login", "/oauth/consent/", "/oauth/consenti", "/api/oauth/decision", "//evil.example", "/oauth/consent/../login"].every((p) => consentReturn(p, "?authorization_id=abcdEFGH1234") === null));
  ok("readConsentReturn : relit une valeur valide", readConsentReturn("/oauth/consent?authorization_id=abcdEFGH1234") === "/oauth/consent?authorization_id=abcdEFGH1234");
  ok("readConsentReturn : un cookie modifié à la main ne mène nulle part ailleurs", ["https://evil.example", "//evil.example", "/login", "/oauth/consent?authorization_id=abcdEFGH1234&x=1", "/oauth/consent?authorization_id=ab", "/oauth/consent?authorization_id=abcdEFGH1234\r\nSet-Cookie: x=1", "", null, undefined].every((v) => readConsentReturn(v) === null));
  ok("cookie : 10 minutes, nom propre à ce flux", CONSENT_COOKIE === "jp_oauth_next" && CONSENT_COOKIE_MAX_AGE === 600);
}

// ---------- le source : les gardes sont bien branchées ----------
{
  const route = readFileSync("app/api/oauth/decision/route.ts", "utf8");
  const page = readFileSync("app/oauth/consent/page.tsx", "utf8");
  const proxy = readFileSync("proxy.ts", "utf8");
  ok("route de décision : connexion exigée, limite de requêtes, identifiant et décision validés", /requireUser\(\)/.test(route) && /rateLimit\(supabase, "oauthDecision"\)/.test(route) && /validAuthorizationId\(body\.authorization_id\)/.test(route) && /"approve" && body\.decision !== "deny"/.test(route));
  ok("route de décision : relit la demande chez Supabase et refait les gardes avant d'autoriser", /getAuthorizationDetails\(id\)/.test(route) && /judgeConsent\(/.test(route) && /view\.kind !== "ask"/.test(route));
  ok("route de décision : l'adresse de retour passe par decisionTarget (jamais une adresse du navigateur)", /decisionTarget\(res\.data\.redirect_url\)/.test(route) && !/body\.redirect/.test(route));
  ok("route de décision : n'utilise jamais la clé de service", !/SERVICE_ROLE|serviceClient|service-role/i.test(route + page));
  ok("page de consentement : non indexée, jamais mise en cache, refuse un identifiant illisible", /robots: \{ index: false/.test(page) && /force-dynamic/.test(page) && /validAuthorizationId\(id\)/.test(page));
  ok("page de consentement : un utilisateur non connecté va vers /login", /if \(!user\) redirect\("\/login"\)/.test(page));
  ok("proxy : le cookie de retour est httpOnly, sameSite lax, 10 minutes", /httpOnly: true/.test(proxy) && /sameSite: "lax"/.test(proxy) && /CONSENT_COOKIE_MAX_AGE/.test(proxy));
  ok("proxy : le retour passe par readConsentReturn (valeur revalidée)", /readConsentReturn\(/.test(proxy) && /consentReturn\(/.test(proxy));
  ok("proxy : /.well-known est public (Claude le lit sans connexion)", /"\/\.well-known"/.test(proxy));
}
done();
