// Extension Chrome (dossier extension/) : même code que le favori, autorisations minimales, fichier généré à jour.
// L'essai en vrai navigateur est dans e2e/extension.mjs (Chromium + Playwright, hors de `npm test`).
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { Script } from "node:vm";
import { buildCaptureScript, EXTENSION_APP, OPEN_CALL } from "@/lib/extension-script";
import { captureSource, bookmarkletCode } from "@/lib/bookmarklet";
import { ok, done } from "./helpers";

const dir = join(process.cwd(), "extension");
const read = (f: string) => readFileSync(join(dir, f), "utf8");
const manifest = JSON.parse(read("manifest.json")) as Record<string, unknown> & { permissions: string[]; icons: Record<string, string>; action: { default_icon: Record<string, string> } };
const capture = read("capture.js");
const background = read("background.js");

// ---------- Fichier généré ----------
ok("extension/capture.js est à jour avec lib/bookmarklet.ts (sinon : npm run extension)", capture === buildCaptureScript(EXTENSION_APP));
ok("le script embarque exactement le code du favori, ligne pour ligne (même charge utile, même dialogue)", captureSource(EXTENSION_APP).split("\n").filter((l) => l.trim() && !l.includes(OPEN_CALL)).every((l) => capture.includes(l.trim())));
ok("le favori, lui, n'a pas changé : toujours une seule ligne « javascript: » avec l'appel d'ouverture d'origine", bookmarkletCode("https://x.test").startsWith("javascript:") && !bookmarkletCode("https://x.test").includes("\n") && bookmarkletCode("https://x.test").includes(OPEN_CALL));
let compiled = true;
try { new Script(capture); new Script(background); } catch { compiled = false; }
ok("capture.js et background.js sont du JavaScript valide", compiled);
ok("le script est écrit pour l'adresse de production, en https", EXTENSION_APP.startsWith("https://") && capture.includes(`var A='${EXTENSION_APP}'`));
ok("l'ouverture de JobPilot passe par la fonction qui détecte le blocage, jamais directement", !capture.includes(OPEN_CALL) && capture.includes("jpOpen(A+'/importer','_blank')"));

// ---------- Aucune adresse ni code venus d'ailleurs ----------
const urls = [...(capture + background).matchAll(/https?:\/\/[^\s'"`)]+/g)].map((m) => m[0]);
ok("capture.js et background.js ne parlent à aucune adresse autre que JobPilot", urls.every((u) => u.startsWith(EXTENSION_APP)), urls.join(" "));
ok("pas d'eval, pas de « new Function », pas de script chargé à distance", !/\beval\s*\(|new Function|importScripts|<script/i.test(capture + background));
ok("le script n'écrit jamais en HTML dans la page (textContent seulement)", !/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(capture));
ok("background.js n'utilise que l'injection : ni cookies, ni historique, ni requêtes réseau, ni stockage", !/chrome\.(cookies|history|webRequest|storage|downloads|identity|tabs\.(query|get)|bookmarks)|fetch\(/.test(background));

// ---------- Autorisations minimales ----------
ok("manifeste version 3", manifest.manifest_version === 3);
ok("autorisations : « activeTab » et « scripting » seulement", JSON.stringify([...manifest.permissions].sort()) === JSON.stringify(["activeTab", "scripting"]));
ok("aucun accès permanent à des sites, aucun script de contenu, rien d'exposé aux pages", !("host_permissions" in manifest) && !("optional_host_permissions" in manifest) && !("content_scripts" in manifest) && !("web_accessible_resources" in manifest) && !("externally_connectable" in manifest) && !("optional_permissions" in manifest));
ok("l'extension est rattachée à un service worker et à une icône cliquable", (manifest.background as { service_worker: string }).service_worker === "background.js" && !!manifest.action);
ok("version de la forme 1.2.3", /^\d+\.\d+\.\d+$/.test(String(manifest.version)));
ok("nom (75 signes au plus) et description (132 au plus) acceptés par la boutique", String(manifest.name).length <= 75 && String(manifest.description).length <= 132, `${String(manifest.name).length} / ${String(manifest.description).length}`);
ok("les icônes déclarées existent (16, 32, 48, 128)", ["16", "32", "48", "128"].every((s) => manifest.icons[s] && existsSync(join(dir, manifest.icons[s]))) && Object.values(manifest.action.default_icon).every((f) => existsSync(join(dir, f))));
ok("la page d'accueil déclarée est celle de JobPilot", manifest.homepage_url === EXTENSION_APP);

done();
