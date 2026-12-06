// Photo du profil maître et case « Photo » de chaque CV (lib/photo.ts, lib/photo-db.ts, route /api/profile/photo, 8 modèles, DocumentView) : sans réseau ni IA.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { ok, done } from "./helpers";
import { fakeSupabase } from "./fake-supabase";
import { MAX_PHOTO_CHARS, PHOTO_H, PHOTO_W, cropBox, photoForCv, readPhotoData, setShowPhoto } from "../lib/photo";
import { loadPhoto, removePhoto, savePhoto } from "../lib/photo-db";
import { LIMITS } from "../lib/rate-limit";
import { EXPORT_TABLES, orderColumn } from "../lib/user-export";
import type { CvDoc } from "../lib/types";

const read = (p: string) => readFileSync(p, "utf8"); // les tests tournent depuis la racine du dépôt
const PREFIX = "data:image/jpeg;base64,";
const good = PREFIX + "/9j/" + "A".repeat(400);

/* ---------- Ce que le serveur accepte ---------- */
ok("photo : un JPEG en base 64 est accepté tel quel", readPhotoData(good) === good);
ok("photo : pas du texte, trop court ou trop long → refusée", readPhotoData(null) === null && readPhotoData(42) === null && readPhotoData(PREFIX + "/9j/AAA") === null && readPhotoData(PREFIX + "/9j/" + "A".repeat(MAX_PHOTO_CHARS)) === null);
ok("photo : un PNG, un WebP, un SVG ou une autre adresse sont refusés (le navigateur convertit toujours en JPEG)", [
  "data:image/png;base64,iVBOR" + "A".repeat(400), "data:image/webp;base64,UklGR" + "A".repeat(400),
  "data:image/svg+xml;base64," + "A".repeat(400), "https://exemple.fr/moi.jpg", "javascript:alert(1)" + "A".repeat(400),
].every((v) => readPhotoData(v) === null));
ok("photo : un JPEG annoncé mais dont le contenu n'en est pas un est refusé", readPhotoData(PREFIX + "AAAA" + "A".repeat(400)) === null);
ok("photo : un corps qui n'est pas de la base 64 (balise, espace, guillemet) est refusé", [good + "<script>", good + " ", good + '"onerror="x', good.slice(0, 100) + "\n" + good.slice(100)].every((v) => readPhotoData(v) === null));

/* ---------- Recadrage 3:4 ---------- */
const ratio = (b: NonNullable<ReturnType<typeof cropBox>>) => b.sw / b.sh;
const inside = (b: NonNullable<ReturnType<typeof cropBox>>, w: number, h: number) => b.sx >= 0 && b.sy >= 0 && b.sx + b.sw <= w && b.sy + b.sh <= h;
const land = cropBox(4000, 3000)!, port = cropBox(3000, 4000)!, tall = cropBox(1000, 3000)!, sq = cropBox(1000, 1000)!;
ok("recadrage : le cadre est 3:4", Math.abs(ratio(land) - PHOTO_W / PHOTO_H) < 0.002 && Math.abs(ratio(tall) - 0.75) < 0.002 && Math.abs(ratio(sq) - 0.75) < 0.002 && Math.abs(ratio(port) - 0.75) < 0.002);
ok("recadrage : toujours à l'intérieur de l'image", inside(land, 4000, 3000) && inside(port, 3000, 4000) && inside(tall, 1000, 3000) && inside(sq, 1000, 1000));
ok("recadrage : une photo large est centrée en largeur et garde toute la hauteur", land.sy === 0 && land.sh === 3000 && land.sx === Math.round((4000 - land.sw) / 2));
ok("recadrage : une photo haute garde toute la largeur et coupe plutôt le bas que le haut (le visage est en haut)", tall.sx === 0 && tall.sw === 1000 && tall.sy > 0 && tall.sy < (3000 - tall.sh) / 2);
ok("recadrage : image vide ou illisible → rien", cropBox(0, 100) === null && cropBox(100, 0) === null && cropBox(NaN, 10) === null && cropBox(-5, 10) === null);

/* ---------- Un choix par CV, éteint par défaut ---------- */
const cv = (extra: Partial<CvDoc> = {}): CvDoc => ({ headline: "x", summary: "", experiences: [], education: [], skills: [], projects: [], certifications: [], languages: "", ats_keywords_used: [], notes_for_candidate: [], ...extra });
ok("CV : sans choix fait, pas de photo, même s'il y en a une au profil", photoForCv(cv(), good) === null);
ok("CV : case cochée ET photo au profil → la photo", photoForCv(cv({ show_photo: true }), good) === good);
ok("CV : case cochée mais aucune photo au profil → rien (jamais d'image vide)", photoForCv(cv({ show_photo: true }), null) === null && photoForCv(cv({ show_photo: true }), "") === null);
ok("CV : seul « true » compte (un texte ou un 1 n'allume rien)", photoForCv({ show_photo: "true" as unknown as boolean }, good) === null && photoForCv({ show_photo: 1 as unknown as boolean }, good) === null && photoForCv(null, good) === null);
const doc = cv(); setShowPhoto(doc, true);
ok("CV : allumer écrit « show_photo: true »", doc.show_photo === true);
setShowPhoto(doc, false);
ok("CV : éteindre retire le champ (comme un CV qui n'en a jamais eu)", !("show_photo" in doc));

/* ---------- Base : lecture, écriture, table absente ---------- */
{
  const f = fakeSupabase({ profile_photos: [] });
  ok("base : aucune photo → null, table présente", JSON.stringify(await loadPhoto(f.sb as never)) === JSON.stringify({ photo: null, missing: false }));
  await savePhoto(f.sb as never, "u1", good);
  const g2 = PREFIX + "/9j/" + "B".repeat(500);
  await savePhoto(f.sb as never, "u1", g2);
  ok("base : enregistrer deux fois remplace (une seule ligne par personne)", f.tables.profile_photos.length === 1 && f.tables.profile_photos[0].data === g2);
  ok("base : la photo rangée est relue", (await loadPhoto(f.sb as never)).photo === g2);
  let bad = ""; try { await savePhoto(f.sb as never, "u1", "data:image/png;base64,AAAA"); } catch (e) { bad = (e as { status?: number }).status + ""; }
  ok("base : une image qui n'est pas un JPEG valide est refusée (400) et la photo d'avant reste", bad === "400" && f.tables.profile_photos[0].data === g2);
  await removePhoto(f.sb as never, "u1");
  ok("base : retirer efface la photo", f.tables.profile_photos.length === 0 && (await loadPhoto(f.sb as never)).photo === null);
  f.tables.profile_photos.push({ user_id: "u1", data: "<svg onload=alert(1)>" });
  ok("base : une valeur déjà rangée qui n'est pas un JPEG n'est jamais rendue", (await loadPhoto(f.sb as never)).photo === null);
}
{
  const f = fakeSupabase({}, {}, { missing: ["profile_photos"] });
  ok("base pas à jour : la lecture dit « missing » sans planter", JSON.stringify(await loadPhoto(f.sb as never)) === JSON.stringify({ photo: null, missing: true }));
  let st = ""; try { await savePhoto(f.sb as never, "u1", good); } catch (e) { st = (e as { status?: number }).status + ""; }
  ok("base pas à jour : enregistrer répond 409 « mettre la base à jour »", st === "409");
  let removed = true; try { await removePhoto(f.sb as never, "u1"); } catch { removed = false; }
  ok("base pas à jour : retirer ne plante pas (rien à retirer)", removed);
}

/* ---------- Les 8 modèles ---------- */
const tpl = read("components/cv-templates.tsx");
const names = ["Classique", "Moderne", "Esn", "Compact", "Colonnes", "Timeline", "Elegant", "Bandeau"];
ok("modèles : les 8 reçoivent la photo en propriété", names.every((n) => new RegExp(`export function ${n}\\(\\{ cv, id, upd, photo \\}: Props\\)`).test(tpl)));
ok("modèles : chacun place la photo (un emplacement par modèle)", (tpl.match(/<Photo src=\{photo\}/g) ?? []).length === names.length, `${(tpl.match(/<Photo src=\{photo\}/g) ?? []).length} emplacements`);
const body = (n: string) => { const a = tpl.indexOf(`export function ${n}(`); const b = tpl.indexOf("\nexport function ", a + 10); return tpl.slice(a, b < 0 ? undefined : b); };
const photoAt = (n: string) => body(n).indexOf("<Photo src={photo}");
ok("modèles : la photo fait 30 × 40 mm (cadre 3:4), plus aucun espace réservé de 24 mm", /export function Photo\([^)]*\)[^]*?h-\[40mm\] w-\[30mm\]/.test(tpl) && !/24mm|32mm/.test(tpl));
ok("modèles : en-tête en ligne (Classique, Moderne, ESN, Compact, Chronologique, Élégant, Bandeau) : la photo vient AVANT le nom, donc à gauche",
  ["Classique", "Moderne", "Esn", "Compact", "Timeline", "Elegant", "Bandeau"].every((n) => photoAt(n) > 0 && photoAt(n) < body(n).indexOf("{id.name}")));
ok("modèles : Colonnes garde la photo en haut de la colonne de gauche (avant le contenu de droite)", photoAt("Colonnes") > body("Colonnes").indexOf("<aside") && photoAt("Colonnes") < body("Colonnes").indexOf("<H>Profil</H>"));
ok("modèles : le texte de l'en-tête reste centré dans la place qui reste (Classique, Élégant) et ne s'écrase pas contre la photo (`gap` dans l'en-tête)", ["Classique", "Elegant"].every((n) => /flex items-center gap-5[^]*?<Photo src=\{photo\} \/>[^]*?min-w-0 flex-1 text-center/.test(body(n))));
ok("modèles : sans photo, les en-têtes gardent leur alignement d'avant (Moderne et Compact en haut, ESN en bas, Chronologique en grille de marge)", /photo \? "items-center" : "items-start"/.test(body("Moderne")) && /photo \? "items-center" : "items-start"/.test(body("Compact")) && /photo \? "items-center" : "items-end"/.test(body("Esn")) && /photo \? "flex items-center gap-4" : "grid grid-cols-\[25mm_1fr\] gap-x-3"/.test(body("Timeline")));
ok("modèles : la photo est décorative (texte alternatif vide, jamais le nom) et ne s'affiche que si elle existe", /export function Photo\([^)]*\)[^]*?if \(!src\) return null;[^]*?alt=""/.test(tpl));
ok("modèles : la photo n'est jamais lue ailleurs que dans les props (aucun accès au profil ni à la base dans les modèles)", !/profile_photos|supabase|fetch\(/.test(tpl));

/* ---------- Écran du CV ---------- */
const view = read("components/document-view.tsx"), page = read("app/documents/[id]/page.tsx"), toggle = read("components/photo-toggle.tsx");
ok("écran : la case Photo est montrée pour un CV seulement et allume / éteint `show_photo` du CV", /doc\.kind === "cv" && <PhotoToggle/.test(view) && /setShowPhoto\(cv, on\)/.test(view) && /photoForCv\(content as CvDoc, photo\)/.test(view));
ok("écran : la feuille reçoit la photo choisie (null si case éteinte)", /<Tpl cv=\{content as CvDoc\} id=\{identity\} upd=\{updCv\} photo=\{shownPhoto\}/.test(view));
ok("écran : la mesure de la page refait son calcul quand la photo apparaît ou disparaît", /watch=\{`\$\{template\}\|\$\{shownPhoto \? 1 : 0\}\|/.test(view));
ok("écran : à droite de la feuille à partir de 1380 px (menu de 240 px compris), au-dessus sinon, jamais à l'impression", /min-\[1380px\]:order-last/.test(toggle) && /no-print/.test(toggle) && /min-\[1380px\]:w-\[210mm\]/.test(view));
ok("écran : la case est un vrai interrupteur lisible par un lecteur d'écran (son nom est un aria-label, pas un texte affiché)", /role="switch"/.test(toggle) && /aria-checked=\{on\}/.test(toggle) && /aria-label="Photo sur ce CV"/.test(toggle));
ok("écran : la case n'a aucun texte à lire : un titre, la vignette et l'interrupteur (ni phrase d'aide, ni libellé sous l'interrupteur)", !/<p[ >]/.test(toggle) && !/<span>[^<{]{6,}<\/span>/.test(toggle) && !/Facultative|Canada|ATS|Photo sur ce CV<|Pas de photo sur ce CV/.test(toggle.replace(/aria-label="[^"]*"/g, "")));
ok("écran : sans photo au profil, la case montre un cadre vide qui renvoie vers Profil au lieu de s'allumer", /<Link href="\/profil" aria-label="Ajouter une photo dans ton profil"/.test(toggle) && !/Aucune photo dans ton profil\. /.test(toggle));
ok("page du CV : la photo n'est lue que pour un CV", /doc\.kind === "cv" \? \(await loadPhoto\(supabase\)\)\.photo : null/.test(page));

/* ---------- Route : connexion, limite, rien d'IA ---------- */
const route = read("app/api/profile/photo/route.ts");
ok("route : connexion exigée sur les trois verbes, limite de requêtes sur l'envoi", (route.match(/requireUser\(\)/g) ?? []).length === 3 && /requireUser\(\);\s*await rateLimit\(supabase, "photo"\)/.test(route) && LIMITS.photo.max >= 5 && LIMITS.photo.windowSec <= 86400);
ok("route : aucune IA", !/structured\(|spendAi|checkQuota|lib\/llm|lib\/ai"/.test(route));

/* ---------- La photo ne va jamais vers une IA ni dans le profil ---------- */
function walk(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) { if (n !== "node_modules" && n !== ".next") walk(p, out); } else if (/\.(ts|tsx)$/.test(n)) out.push(p);
  }
  return out;
}
const files = [...walk("lib"), ...walk("app"), ...walk("components")];
const users = (re: RegExp) => files.filter((f) => re.test(read(f))).map((f) => f.replace(/\\/g, "/")).sort();
const tableUsers = users(/from\("profile_photos"\)/);
ok("photo : la table n'est lue que par lib/photo-db.ts (et sondée par Administration) ; l'export la lit par son nom, avec les autres données de la personne", JSON.stringify(tableUsers) === JSON.stringify(["app/admin/page.tsx", "lib/photo-db.ts"]), tableUsers.join(", "));
const loaders = users(/photo-db/);
ok("photo : seules la route, la page du CV, la page du CV maître en PDF et la génération du CV (existence seulement, `hasPhoto`) importent photo-db", JSON.stringify(loaders) === JSON.stringify(["app/api/offers/[id]/generate/route.ts", "app/api/profile/photo/route.ts", "app/documents/[id]/page.tsx", "app/profil/cv-maitre/page.tsx"]), loaders.join(", "));
const gen = read("app/api/offers/[id]/generate/route.ts");
ok("photo : la génération n'importe que hasPhoto (jamais loadPhoto : l'image n'est pas lue)", /import \{ hasPhoto \} from "@\/lib\/photo-db"/.test(gen) && !/loadPhoto/.test(gen));
const aiFiles = files.filter((f) => /^lib\/(ai|llm|cv-job|ai-lang|answer-reply|profile-audit|letter|cv-facts|cv-guard)[^/]*\.ts$/.test(f.replace(/\\/g, "/")));
ok("photo : aucun fichier d'IA ne parle de photo ni de show_photo", aiFiles.length >= 4 && aiFiles.every((f) => !/profile_photos|photo-db|show_photo|PhotoFrame/.test(read(f))), aiFiles.filter((f) => /profile_photos|photo-db|show_photo/.test(read(f))).join(", "));
const types = read("lib/types.ts");
const profileType = types.slice(types.indexOf("export type Profile = {"), types.indexOf("export type Profile = {") + 3500);
ok("photo : le type du profil n'a aucun champ photo (donc rien à recopier dans une consigne)", profileType.length > 500 && !/photo/i.test(profileType.slice(0, profileType.indexOf("\n};\n") > 0 ? profileType.indexOf("\n};\n") : 3500)));
ok("photo : un CV généré n'a jamais de photo d'office (la génération n'écrit pas show_photo)", !/show_photo/.test(read("lib/ai.ts")) && !/show_photo/.test(read("lib/cv-job.ts")));
ok("photo : l'image est une adresse data: autorisée par la CSP (aucun nouveau service externe)", /"img-src": \[[^\]]*"data:"/.test(read("lib/csp.ts")));

/* ---------- Base et export ---------- */
const up = read("scripts/upgrade.sql");
ok("base : mise à jour 9 additive, avec sécurité par ligne et politique « sa propre ligne »", /create table if not exists profile_photos/.test(up) && /alter table profile_photos enable row level security/.test(up) && /create policy "own rows" on profile_photos for all using \(user_id = auth\.uid\(\)\) with check \(user_id = auth\.uid\(\)\)/.test(up) && /check \(length\(data\) <= 150000\)/.test(up) && !/drop table|alter table profile_photos drop/i.test(up));
ok("base : la même mise à jour est dans schema.sql, upgrade.sql et le script copié par Administration", read("supabase/schema.sql").includes("create table if not exists profile_photos") && read("supabase/upgrade.sql").includes("profile_photos") && read("lib/migration-sql.ts").includes("profile_photos"));
ok("base : Administration vérifie la table (« Base de données à jour »)", /from\("profile_photos"\)\.select\("user_id"\)/.test(read("app/admin/page.tsx")) && /!photoTable\.error/.test(read("app/admin/page.tsx")));
ok("export : la photo fait partie des données téléchargeables, triée par user_id, et sa table peut manquer", EXPORT_TABLES.includes("profile_photos" as never) && orderColumn("profile_photos") === "user_id" && /OPTIONAL_TABLES[^;]*"profile_photos"/.test(read("lib/user-export.ts")));
ok("profil : le cadre photo est dans la section Identité", /<div className="sm:col-span-2"><PhotoFrame \/><\/div>/.test(read("app/profil/page.tsx")));
const frame = read("components/photo-frame.tsx");
ok("cadre photo : l'image est réduite en JPEG 300 × 400 dans le navigateur avant l'envoi, et le fichier d'origine n'est jamais envoyé", /canvas\.toDataURL\("image\/jpeg"/.test(frame) && /cropBox\(w, h\)/.test(frame) && /JSON\.stringify\(\{ photo: data \}\)/.test(frame) && !/FormData|body: file/.test(frame));

ok("cadre photo (Profil) : un clic sur le cadre ajoute ou change la photo (le cadre est le bouton), sans bouton « Ajouter une photo » à côté", /<button type="button" onClick=\{pick\}/.test(frame) && /input\.current\?\.click\(\)/.test(frame) && !/btn btn-sm/.test(frame) && /aria-label=\{photo \? "Changer la photo" : "Ajouter une photo"\}/.test(frame));
ok("cadre photo (Profil) : plus aucun texte explicatif (ni « facultative », ni description, ni message permanent) ; seul le titre « Photo » reste", !/facultative|Elle reste dans ton compte|recadrée en portrait|role="alert"/.test(frame) && (frame.match(/<p[ >]/g) ?? []).length === 1 && /<p className="font-semibold">Photo<\/p>/.test(frame));
ok("cadre photo (Profil) : retirer = une petite icône dans le coin du cadre (nom lu par les lecteurs d'écran)", /aria-label="Retirer la photo"/.test(frame) && /<Trash2 size=\{14\} aria-hidden \/>/.test(frame));
ok("cadre photo (Profil) : base pas à jour → le message est une notification au clic, avant de faire choisir un fichier", /if \(missing\) \{\s*toast\("Pour enregistrer une photo, la base doit d'abord être mise à jour[^"]*", \{ tone: "err" \}\);\s*return;/.test(frame));

done();
