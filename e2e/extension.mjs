// Essai en vrai navigateur de l'extension Chrome (Chromium + Playwright), sans réseau extérieur : `node e2e/extension.mjs`.
// Deux faux sites locaux : un site d'emploi (127.0.0.1) et « JobPilot » (localhost, autre origine). On vérifie :
//  1. un clic sur l'icône envoie la page à /importer, avec le texte et les liens ;
//  2. JobPilot peut demander la lecture d'une annonce du même site et reçoit son texte (aller-retour du favori) ;
//  3. si le navigateur bloque l'ouverture (blocage simulé), le bouton « Ouvrir JobPilot » apparaît et un vrai clic ouvre JobPilot ;
//  4. une page illisible donne le badge « ! » sans rien envoyer.
// Limite : on ne peut pas cliquer sur l'icône de la barre d'outils depuis ce banc : l'appel passe par la fonction du service worker,
// donc le droit « activeTab » est remplacé ici par une autorisation d'hôte (copie de l'extension en dossier temporaire).
import { createRequire } from "node:module";
import http from "node:http";
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

// Playwright n'est pas une dépendance du dépôt (outil de développement installé à part) : chargé à la demande
const { chromium } = createRequire(import.meta.url)("playwright");
const root = resolve(import.meta.dirname, "..");
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? "OK  " : "FAIL"} ${what}`); if (!ok) failed++; };

const jobHtml = `<!doctype html><title>Offres</title><main><h1>Offres BI</h1>
<a href="/job/1">Analyste BI junior - Paris</a><a href="/job/2">Data analyst Power BI - Lyon</a></main>`;
const detail = (n) => `<!doctype html><title>Offre ${n}</title><script type="application/ld+json">${JSON.stringify({
  "@type": "JobPosting", title: `Analyste BI ${n}`, hiringOrganization: { name: "Acme" },
  description: "<p>Vous construisez des tableaux de bord Power BI et des requêtes SQL pour les équipes métier. " + "Vous travaillez avec les directions pour cadrer les besoins, documenter les indicateurs et suivre la qualité des données. ".repeat(3) + "</p>",
})}</script><main>Offre ${n}</main>`;
const appHtml = `<!doctype html><title>JobPilot</title><script>
window.__payload = null; window.__read = [];
addEventListener('message', function (e) {
  var d = e.data;
  if (d && d.jp === 1 && !window.__payload) {
    window.__payload = d; e.source.postMessage('jp-ok', e.origin);
    var l = d.links.filter(function (x) { return /\\/job\\//.test(x.h); })[0];
    if (l) e.source.postMessage({ jp: 'get', i: 1, u: l.h }, e.origin);
  } else if (d && d.jp === 'got') window.__read.push(d);
});
</script><p>importer</p>`;

const serve = (handler) => new Promise((ok) => { const s = http.createServer(handler); s.listen(0, "127.0.0.1", () => ok(s)); });
const site = await serve((req, res) => { res.setHeader("content-type", "text/html; charset=utf-8"); res.end(req.url.startsWith("/job/") ? detail(req.url.slice(5)) : jobHtml); });
const app = await serve((req, res) => { res.setHeader("content-type", "text/html; charset=utf-8"); res.end(appHtml); });
const siteUrl = `http://127.0.0.1:${site.address().port}`;
const appUrl = `http://localhost:${app.address().port}`;

const work = mkdtempSync(join(tmpdir(), "jp-ext-"));
const ext = join(work, "ext");
cpSync(join(root, "extension"), ext, { recursive: true });
const manifest = JSON.parse(readFileSync(join(ext, "manifest.json"), "utf8"));
manifest.host_permissions = ["http://127.0.0.1/*"];
writeFileSync(join(ext, "manifest.json"), JSON.stringify(manifest));
const built = spawnSync(process.execPath, [join(root, "scripts", "build-extension.mjs"), join(ext, "capture.js")], { env: { ...process.env, EXTENSION_APP: appUrl }, encoding: "utf8" });
if (built.status !== 0) { console.error(built.stderr); process.exit(1); }

let profiles = 0;
async function launch() {
  return chromium.launchPersistentContext(join(work, `profil${++profiles}`), {
    channel: "chromium", headless: true,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
}
async function worker(ctx) { return ctx.serviceWorkers()[0] ?? await ctx.waitForEvent("serviceworker"); }
const click = (w, url) => w.evaluate(async (u) => { const [t] = await chrome.tabs.query({ url: u }); return captureTab(t); }, url);

// 1 et 2. ouverture autorisée
{
  const ctx = await launch();
  const w = await worker(ctx);
  const page = await ctx.newPage();
  await page.goto(`${siteUrl}/jobs`);
  const popup = ctx.waitForEvent("page", { timeout: 15000 });
  await click(w, `${siteUrl}/*`);
  const jp = await popup;
  await jp.waitForLoadState();
  check(jp.url() === `${appUrl}/importer`, `JobPilot s'ouvre sur /importer (${jp.url()})`);
  await jp.waitForFunction(() => window.__payload, null, { timeout: 15000 }).catch(() => {});
  const payload = await jp.evaluate(() => window.__payload);
  check(!!payload && payload.jp === 1 && payload.url === `${siteUrl}/jobs`, "la page reçoit l'adresse de la page d'origine");
  check(!!payload && /Offres BI/.test(payload.page) && payload.links.length === 2, "la page reçoit le texte et les 2 liens d'annonces");
  await jp.waitForFunction(() => window.__read.length > 0, null, { timeout: 15000 }).catch(() => {});
  const read = await jp.evaluate(() => window.__read[0]);
  check(!!read && read.ok === 1 && /Power BI/.test(read.t), "JobPilot peut faire lire une annonce du même site (aller-retour du favori)");
  await ctx.close();
}

// 3. ouverture bloquée (simulée : un navigateur de test ne bloque pas les fenêtres) : bouton, puis vrai clic.
// Le script est posé dans la page elle-même (et non par l'extension) pour que « window.open » refuse la première fois ; c'est le même fichier capture.js.
{
  const ctx = await launch();
  const page = await ctx.newPage();
  await page.goto(`${siteUrl}/jobs`);
  await page.evaluate(() => { const real = window.open; let n = 0; window.open = (...a) => (n++ ? real.apply(window, a) : null); });
  let opened = false;
  ctx.on("page", () => { opened = true; });
  await page.addScriptTag({ path: join(ext, "capture.js") });
  const btn = page.locator("#jobpilot-capture-host").getByRole("button", { name: "Ouvrir JobPilot" });
  const shown = await btn.waitFor({ timeout: 8000 }).then(() => true, () => false);
  check(shown && !opened, "ouverture bloquée : rien ne s'ouvre, le bouton « Ouvrir JobPilot » apparaît");
  if (shown) {
    const popup = ctx.waitForEvent("page", { timeout: 15000 });
    await btn.click();
    const jp = await popup;
    await jp.waitForFunction(() => window.__payload, null, { timeout: 15000 }).catch(() => {});
    check(jp.url() === `${appUrl}/importer` && !!(await jp.evaluate(() => window.__payload)), "le clic sur le bouton ouvre JobPilot avec la page");
    check(await page.locator("#jobpilot-capture-host").count() === 0, "le bouton disparaît après le clic");
  }
  await ctx.close();
}

// 4. page illisible
{
  const ctx = await launch();
  const w = await worker(ctx);
  const page = await ctx.newPage();
  await page.goto("about:blank");
  let opened = false;
  ctx.on("page", () => { opened = true; });
  const badge = await w.evaluate(async () => {
    const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    await captureTab(t);
    await new Promise((r) => setTimeout(r, 300));
    return chrome.action.getBadgeText({ tabId: t.id });
  });
  check(badge === "!" && !opened, `page illisible : badge « ! » et rien d'envoyé (badge : « ${badge} »)`);
  await ctx.close();
}

site.close(); app.close();
rmSync(work, { recursive: true, force: true });
console.log(failed ? `\n${failed} vérification(s) en échec` : "\nL'extension fait ce qu'elle promet.");
process.exit(failed ? 1 : 0);
