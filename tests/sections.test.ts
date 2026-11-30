/** Les cinq entrées du menu et leurs onglets (lib/sections.ts) : aucune adresse n'a changé, chaque page d'onglet allume sa section. */
import { readFileSync, existsSync } from "node:fs";
import { SECTIONS, sectionOf, tabsFor } from "../lib/sections";
import { ok, done } from "./helpers";

ok("Offres : Recommandées, Chercher, Mes offres sur les adresses d'avant", JSON.stringify(SECTIONS.offres.tabs.map((t) => t.href)) === JSON.stringify(["/recommandees", "/recherche", "/offres"]));
ok("Suivi : le tableau et le bilan (Stats)", JSON.stringify(SECTIONS.suivi.tabs.map((t) => t.href)) === JSON.stringify(["/suivi", "/stats"]));
ok("Mon profil : Profil et CV", JSON.stringify(SECTIONS.profil.tabs.map((t) => t.href)) === JSON.stringify(["/profil", "/mon-cv"]));
ok("chaque onglet est une vraie page du site", Object.values(SECTIONS).flatMap((s) => s.tabs).every((t) => existsSync(`app${t.href}/page.tsx`)));

for (const [path, id] of [["/recommandees", "offres"], ["/recommandees/tri", "offres"], ["/recherche", "offres"], ["/offres", "offres"], ["/offres/abc", "offres"], ["/offres/nouvelle", "offres"],
  ["/suivi", "suivi"], ["/suivi/42", "suivi"], ["/stats", "suivi"], ["/profil", "profil"], ["/mon-cv", "profil"], ["/mon-cv/controle", "profil"], ["/diagnostic/7", "profil"]] as const)
  ok(`${path} allume la section ${id}`, sectionOf(path) === id);
for (const path of ["/", "/parametres", "/confidentialite", "/admin", "/documents/1", "/importer", "/offresx"]) ok(`${path} n'est dans aucune section`, sectionOf(path) === null);

ok("les onglets se montrent sur la page d'un onglet", tabsFor("/recherche")?.id === "offres" && tabsFor("/recherche")?.current === "/recherche" && tabsFor("/stats")?.tabs.length === 2 && tabsFor("/mon-cv")?.id === "profil");
ok("un slash final ne change rien", tabsFor("/suivi/")?.current === "/suivi");
ok("les onglets se taisent sur une sous-page (une offre, le tri rapide, un dossier, le contrôle des CV)", ["/offres/abc", "/offres/nouvelle", "/recommandees/tri", "/suivi/42", "/mon-cv/controle", "/diagnostic/7", "/"].every((p) => tabsFor(p) === null));

const layout = readFileSync("app/layout.tsx", "utf8");
ok("les onglets sont posés une seule fois, dans le gabarit général", /<SectionTabs \/>/.test(layout) && (layout.match(/SectionTabs/g) ?? []).length === 2);
done();
