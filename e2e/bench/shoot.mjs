// Photographie des pages du banc d'essai (voir setup.mjs). Usage :
//   node e2e/bench/shoot.mjs <dossier de sortie> <route>... [--mobile] [--dark] [--full] [--port 3123]
// Une capture par route : <dossier>/<route>-<bureau|mobile>-<clair|sombre>.png ; affiche aussi les erreurs de console et les réponses ≥ 400.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const port = opt("--port", "3123");
const skip = new Set(["--mobile", "--dark", "--full", "--port", port]);
const [out, ...routes] = args.filter((a) => !skip.has(a));
mkdirSync(out, { recursive: true });
const mobile = flag("--mobile"), dark = flag("--dark");
const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 860 },
  deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, colorScheme: dark ? "dark" : "light",
});
for (const route of routes) {
  const page = await ctx.newPage();
  const problems = [];
  page.on("console", (m) => { if (m.type() === "error") problems.push("console: " + m.text().slice(0, 200)); });
  page.on("pageerror", (e) => problems.push("page: " + String(e).slice(0, 200)));
  page.on("response", (r) => { if (r.status() >= 400 && !r.url().includes("favicon")) problems.push(`${r.status()} ${r.url().replace(/^https?:\/\/[^/]+/, "")}`); });
  const res = await page.goto(`http://localhost:${port}${route}`, { waitUntil: "networkidle", timeout: 120000 }).catch((e) => ({ status: () => "ERR " + e.message.slice(0, 80) }));
  await page.waitForTimeout(400);
  const name = (route.replace(/[^\w]+/g, "-").replace(/^-|-$/g, "") || "accueil") + `-${mobile ? "mobile" : "bureau"}-${dark ? "sombre" : "clair"}.png`;
  await page.screenshot({ path: join(out, name), fullPage: flag("--full") });
  console.log(`${route} → ${res.status?.() ?? "?"} ${page.url().replace(/^https?:\/\/[^/]+/, "")} ${name}${problems.length ? "\n   " + [...new Set(problems)].join("\n   ") : ""}`);
  await page.close();
}
await browser.close();
