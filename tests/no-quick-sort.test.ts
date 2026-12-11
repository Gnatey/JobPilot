// Le Tri rapide est supprimé (11 décembre 2026, demande de Juliana) : les offres récupérées par Recherche restent dans Recommandées › À trier
// et la personne y est envoyée. L'ancienne adresse redirige vers Recommandées (favori, raccourci de l'appli installée, ancien lien).
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { ok, done } from "./helpers";

const read = (f: string) => readFileSync(f, "utf8");
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

ok("la page du Tri rapide n'existe plus", !existsSync("app/recommandees/tri/page.tsx") && !existsSync("components/triage-deck.tsx"));

// Aucun écran ni raccourci ne mène encore au Tri rapide, sauf la redirection de next.config.ts
const files = [...walk("app"), ...walk("components"), ...walk("lib"), "public/manifest.webmanifest"].filter((f) => /\.(tsx?|webmanifest)$/.test(f));
const stale = files.filter((f) => /recommandees\/tri\b/.test(read(f)));
ok("aucun lien ni raccourci vers /recommandees/tri dans app, components, lib, manifeste", stale.length === 0, stale.join(", "));

const cfg = read("next.config.ts");
ok("l'ancienne adresse redirige vers Recommandées", /source: "\/recommandees\/tri", destination: "\/recommandees"/.test(cfg));

// Recherche : après « Préparer ma journée », on arrive dans Recommandées ; le lien de la carte « Ma journée » y mène aussi
const rech = read("app/recherche/page.tsx");
ok("« Préparer ma journée » envoie dans Recommandées quand il reste des offres", /if \(loop\.left > 0\) router\.push\("\/recommandees"\)/.test(rech));
ok("la carte « Ma journée » renvoie vers Recommandées (plus de « Reprendre le tri »)", /href="\/recommandees"[^>]*>[^<]*<Inbox size=\{15\} \/> Voir mes offres/.test(rech) && !/Reprendre le tri/.test(rech));
ok("Recherche ne parle plus de Tri rapide à l'écran", !/Tri rapide/.test(rech.replace(/\/\*\*[\s\S]*?\*\//g, "")));

// Accueil, menu, palette, liste : plus de bouton « Tri rapide »
for (const f of ["app/page.tsx", "components/nav.tsx", "components/palette.tsx", "components/reco-list.tsx", "components/top-recos.tsx"]) {
  ok(`${f} n'affiche plus « Tri rapide »`, !/Tri rapide/.test(read(f).replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "")));
}
ok("l'accueil mène à Recommandées pour trier", /cta: "Trier mes offres", href: "\/recommandees"/.test(read("app/page.tsx")));

done();
