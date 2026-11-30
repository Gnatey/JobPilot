/**
 * Script que l'extension Chrome « JobPilot » injecte dans la page où la personne clique sur son icône (`extension/capture.js`).
 * C'est EXACTEMENT le code du favori « Envoyer à JobPilot » (`lib/bookmarklet.ts`, une seule source) : même charge utile, même dialogue avec la
 * page /importer, mêmes garde-fous (jamais LinkedIn pour la lecture d'annonces, pages du même site seulement). Rien à changer côté serveur.
 *
 * Deux différences voulues avec le favori :
 * 1. une page qui interdit les adresses « javascript: » (règle de sécurité du site) bloque le favori, pas l'extension ;
 * 2. si le navigateur refuse d'ouvrir JobPilot (fenêtre jugée « intempestive » faute de geste de la personne dans la page), un bouton
 *    « Ouvrir JobPilot » apparaît dans un coin de la page : le clic dessus est un vrai geste, l'ouverture passe.
 *
 * Logique pure, testée (tests/extension.test.ts) ; `scripts/build-extension.mjs` écrit le résultat dans `extension/capture.js`.
 */
import { captureSource } from "@/lib/bookmarklet";

/** Adresse de production de JobPilot, celle qui est écrite dans l'extension publiée. */
export const EXTENSION_APP = "https://jobpilot-ashy.vercel.app";

/** L'appel que le wrapper remplace pour savoir si l'ouverture a réussi. */
export const OPEN_CALL = "window.open(A+'/importer','_blank')";

const BUTTON = String.raw`
  function offerButton() {
    var id = 'jobpilot-capture-host';
    if (document.getElementById(id)) return;
    var host = document.createElement('div');
    host.id = id;
    host.style.cssText = 'all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483647;';
    var root = host.attachShadow({ mode: 'open' });
    function el(tag, css, text) {
      var n = document.createElement(tag);
      n.style.cssText = css;
      if (text) n.textContent = text;
      return n;
    }
    var box = el('div', 'font:600 14px/1.35 system-ui,sans-serif;color:#14142b;background:#fff;border:2px solid #14142b;border-radius:14px;padding:12px 14px;max-width:280px;box-shadow:3px 3px 0 #14142b;display:flex;flex-direction:column;gap:8px;');
    var msg = el('div', 'font-weight:500;', "Ton navigateur a bloqué l'ouverture de JobPilot. Un clic ici l'ouvre avec cette page.");
    var go = el('button', 'font:700 15px system-ui,sans-serif;color:#14142b;background:#ffd93d;border:2px solid #14142b;border-radius:999px;min-height:44px;padding:0 18px;cursor:pointer;');
    go.type = 'button';
    go.textContent = 'Ouvrir JobPilot';
    var close = el('button', 'position:absolute;top:-12px;right:-12px;width:28px;height:28px;border-radius:50%;border:2px solid #14142b;background:#fff;color:#14142b;font:700 16px/1 system-ui,sans-serif;cursor:pointer;padding:0;');
    close.type = 'button';
    close.textContent = '×';
    close.setAttribute('aria-label', 'Fermer');
    function remove() { host.remove(); }
    go.addEventListener('click', function () { remove(); opened = false; run(); });
    close.addEventListener('click', remove);
    box.appendChild(msg);
    box.appendChild(go);
    box.appendChild(close);
    root.appendChild(box);
    (document.body || document.documentElement).appendChild(host);
  }
`;

/** Le code complet de `extension/capture.js` pour une adresse de JobPilot donnée. */
export function buildCaptureScript(app: string = EXTENSION_APP): string {
  const source = captureSource(app);
  if (!source.includes(OPEN_CALL)) throw new Error("lib/bookmarklet.ts a changé : l'appel d'ouverture n'est plus reconnu par l'extension (lib/extension-script.ts)");
  const body = source.replace(OPEN_CALL, "jpOpen(A+'/importer','_blank')");
  return [
    "/* GÉNÉRÉ par scripts/build-extension.mjs d'après lib/bookmarklet.ts : ne pas modifier à la main (npm run extension). */",
    "(function () {",
    "  var opened = false;",
    "  function jpOpen(u, t) { var w = window.open(u, t); opened = !!w; return w; }",
    "  function run() {",
    body.split("\n").map((l) => "    " + l).join("\n"),
    "  }",
    BUTTON.replace(/\n$/, ""),
    "  run();",
    "  if (!opened) offerButton();",
    "})();",
    "",
  ].join("\n");
}
