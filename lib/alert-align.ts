/**
 * Contrôle EN CODE de ce que l'IA a lu dans un e-mail d'alerte emploi (`extractAlertOffers`, `lib/ai.ts`) : l'entreprise et le lieu d'une offre doivent se
 * trouver à côté de SON intitulé dans le texte du message, jamais à côté de celui d'une autre offre.
 *
 * Pourquoi (20 décembre 2026, alerte Indeed du 19 décembre, 10 offres) : le texte de l'e-mail colle l'entreprise et la ville sans espace
 * (« Product Owner IA [lien] ALTENBoulogne-Billancourt (92)De 40 000 € à 50 000 € par an… »). L'IA gratuite qui lisait ce texte a recollé les entreprises sur
 * les mauvais intitulés : « Product Owner IA » est devenu Eddyfi Technologies (Villebon-sur-Yvette), « Responsable de produits - Product Owner UTPA » Open SAS
 * (Levallois-Perret), alors que ces deux offres sont ALTEN et Eddyfi. Rien ne vérifiait la réponse de l'IA ; Indeed n'étant pas lisible, cette entreprise fausse
 * restait la seule source pour le Suivi, le CV et la lettre.
 *
 * Logique pure, sans réseau ni IA (`tests/alert-align.test.ts`). Le contrôle ne fait que CORRIGER ou VIDER ce que le texte contredit :
 * il n'ajoute jamais une offre, ne change jamais un intitulé, et laisse tel quel ce qu'il ne peut pas vérifier.
 */

export type AlertItem = { title: string; company: string; location: string; url: string; snippet: string };

export type AlignReport = {
  /** entreprise ou lieu remplacés par ce que le texte dit à côté de l'intitulé */
  fixed: number;
  /** entreprise contredite par le texte et impossible à relire : laissée vide (une entreprise fausse est pire qu'une entreprise absente) */
  blanked: number;
  /** adresse qui était celle d'une autre offre du même e-mail : remplacée par le lien de l'intitulé */
  relinked: number;
};

const MARK = "\uE000"; // remplace chaque adresse entre crochets : le lien suit son intitulé
const ZERO = /[\u200b-\u200f\u00ad\u034f\u2060\ufeff]/g; // espaces invisibles des e-mails
const L = "\\p{L}\\p{N}";
const NOT = `[^${L}]`;
const LOWER = /\p{Ll}/u, UPPER = /\p{Lu}/u;

/** Un caractère donne un caractère : sans accent ni majuscule, tout espace devient « » (les positions restent celles du texte d'origine). */
export function fold(s: string): string {
  let o = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (/\s/.test(c)) { o += " "; continue; }
    const n = c.normalize("NFD")[0] ?? c;
    o += n.toLowerCase()[0] ?? n;
  }
  return o;
}

const words = (s: string) => fold(s).split(new RegExp(`${NOT}+`, "u")).filter(Boolean);
const placeOf = (loc: string) => loc.split(/[(,]/)[0].trim();

/** Premiers mots trop courants pour prouver qu'une entreprise est citée (« Groupe », « Banque »…). */
const GENERIC = new Set(["groupe", "group", "societe", "banque", "cabinet", "caisse", "centre", "mairie", "ville", "ets", "etablissements", "the", "les", "des", "du", "de", "la", "le", "et"]);

/**
 * La valeur est-elle écrite dans le texte (en entier, sinon son premier mot utile) ? `null` : valeur vide, rien à contrôler.
 * `glued` : le lieu est collé à l'entreprise qui le précède (« MetalineMontpellier »), il n'y a donc pas de frontière de mot à gauche.
 */
function seen(win: string, value: string, glued = false): boolean | null {
  const ws = words(value);
  if (!ws.length) return null;
  const left = glued ? "" : `(?<![${L}])`;
  if (new RegExp(`${left}${ws.join(`${NOT}*`)}`, "u").test(win)) return true;
  const first = ws.find((w) => w.length >= 3 && !GENERIC.has(w));
  return !!first && new RegExp(`${left}${first}`, "u").test(win);
}

/**
 * Lit « EntrepriseLieu (92) » collé (Indeed) : le dernier passage d'une minuscule à une majuscule (ou d'un sigle en majuscules à un mot) sépare l'entreprise
 * du lieu (« Eddyfi TechnologiesVillebon-sur-Yvette (91) », « ALTENBoulogne-Billancourt (92) », « Open SASLevallois-Perret (92) »). Rend null quand ce n'est pas
 * ce motif : le code ne devine jamais.
 */
export function parseGlued(head: string): { company: string; location: string } | null {
  const m = /^\s*(.{2,90}?)\s*\((\d{2,3}|2[AB])\)/u.exec(head);
  if (!m) return null;
  const run = m[1].trim();
  let cut = -1;
  for (let i = 1; i < run.length; i++) {
    const p = run[i - 1], c = run[i], n = run[i + 1];
    if (LOWER.test(p) && UPPER.test(c)) cut = i;
    else if (i >= 2 && UPPER.test(p) && UPPER.test(c) && UPPER.test(run[i - 2]) && n && LOWER.test(n)) cut = i;
  }
  if (cut < 2) return null;
  const company = run.slice(0, cut).trim(), place = run.slice(cut).trim();
  if (company.length < 2 || !/^\p{Lu}[\p{L}\p{N}'’ .\-]{2,}$/u.test(place)) return null;
  return { company, location: `${place} (${m[2]})` };
}

/**
 * Compare chaque offre au texte de l'e-mail. Un intitulé est cherché dans le texte (les plus longs d'abord : « PRODUCT OWNER (F/H) » ne se laisse pas
 * prendre dans « Data product owner F/H ») ; le texte qui suit jusqu'à l'intitulé suivant est la fiche de l'offre. Entre l'entreprise et le lieu de l'IA :
 * - écrits dans SA fiche : rien ne change ;
 * - entreprise absente de sa fiche : remplacée par celle que le texte écrit juste après l'intitulé (forme Indeed collée), sinon laissée vide, avec le lieu
 *   et la phrase d'accroche (qui viennent du même mélange) ;
 * - seul le lieu est contredit : remplacé quand le texte le dit, sinon gardé (non vérifiable).
 * Un site qui écrit l'entreprise AVANT l'intitulé est reconnu au vote des offres (la fiche est alors le texte qui précède). Un intitulé introuvable dans le
 * texte n'est jamais contrôlé. Une adresse prise à une autre offre du même e-mail est remise sur celle de son intitulé.
 */
export function alignAlertOffers<T extends AlertItem>(offers: T[], body: string): { offers: T[] } & AlignReport {
  const report: AlignReport = { fixed: 0, blanked: 0, relinked: 0 };
  if (!offers.length || !body) return { offers, ...report };

  const links: string[] = [];
  const clean = body.replace(/\[(https?:[^\]\s]*)\]/g, (_m, h: string) => { links.push(h); return ` ${MARK} `; }).replace(ZERO, "");
  const f = fold(clean);
  const marks: number[] = [];
  for (let p = f.indexOf(MARK); p !== -1; p = f.indexOf(MARK, p + 1)) marks.push(p);
  /** numéro du lien écrit juste après la position (seulement des espaces entre les deux), sinon -1 */
  const markAfter = (end: number) => { const k = marks.findIndex((p) => p >= end); return k !== -1 && f.slice(end, marks[k]).trim() === "" ? k : -1; };

  // 1. Où est chaque intitulé ? Les plus longs d'abord, chaque passage du texte n'est pris qu'une fois.
  const taken: { start: number; end: number }[] = [];
  const found: { i: number; start: number; end: number }[] = [];
  const byLength = offers.map((_, i) => i).sort((a, b) => words(offers[b].title).length - words(offers[a].title).length || a - b);
  for (const i of byLength) {
    const ws = words(offers[i].title);
    if (!ws.length) continue;
    const re = new RegExp(`(?<![${L}])${ws.join(`${NOT}+`)}(?![${L}])`, "gu");
    const hits = [...f.matchAll(re)].map((m) => ({ start: m.index!, end: m.index! + m[0].length }))
      .filter((h) => !taken.some((t) => h.start < t.end && t.start < h.end));
    const hit = hits.find((h) => markAfter(h.end) !== -1) ?? hits[0]; // l'intitulé d'une offre est suivi de son lien
    if (hit) { taken.push(hit); found.push({ i, ...hit }); }
  }
  found.sort((a, b) => a.start - b.start);

  // 2. La fiche de chaque offre : le texte après son intitulé (jusqu'au suivant), et celui qui le précède
  const cards = found.map((a, n) => {
    const k = markAfter(a.end);
    const head = k === -1 ? a.end : marks[k] + 1;
    const hi = Math.min(found[n + 1]?.start ?? Infinity, head + 300);
    const pre = f.slice(Math.max(found[n - 1]?.end ?? 0, a.start - 200), a.start);
    return { ...a, k, head, hi, after: f.slice(head, hi), pre };
  });

  // 3. Où ce site écrit-il l'entreprise : après l'intitulé (Indeed, LinkedIn, HelloWork : le cas courant) ou avant ? « Avant » demande une preuve nette
  //    (au moins deux offres et deux fois plus que « après ») : deux offres permutées par l'IA se liraient sinon comme une mise en page à l'envers.
  let afterVotes = 0, beforeVotes = 0;
  for (const c of cards) {
    if (seen(c.after, offers[c.i].company) === true) afterVotes++;
    else if (seen(c.pre, offers[c.i].company) === true) beforeVotes++;
  }
  const before = beforeVotes >= 2 && beforeVotes > 2 * afterVotes;

  const out = offers.slice();
  for (const c of cards) {
    const o = offers[c.i];
    const win = before ? c.pre : c.after;
    const companyOk = seen(win, o.company) !== false;
    const placeOk = seen(win, placeOf(o.location), true) !== false;
    let next: T = o;
    if (!companyOk || !placeOk) {
      const p = !before && c.k !== -1 ? parseGlued(clean.slice(c.head, c.hi)) : null;
      if (!companyOk) {
        // l'entreprise vient d'une autre offre : le lieu et la phrase d'accroche aussi
        next = { ...o, company: p?.company ?? "", location: p?.location ?? "", snippet: "" };
        if (p) report.fixed++; else report.blanked++;
      } else if (p) {
        next = { ...o, location: p.location, snippet: "" };
        report.fixed++;
      }
    }
    // l'adresse d'une AUTRE offre du même e-mail est remise sur celle de l'intitulé
    const own = c.k !== -1 ? links[c.k] : undefined;
    if (own && next.url && next.url !== own && links.includes(next.url)) { next = { ...next, url: own }; report.relinked++; }
    out[c.i] = next;
  }
  return { offers: out, ...report };
}
