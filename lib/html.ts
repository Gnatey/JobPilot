/**
 * Lecture de HTML sans cheerio : `parse5` (l'analyseur HTML de référence, celui des navigateurs) et quelques fonctions
 * de parcours. Remplace cheerio (23 décembre 2026) : cheerio 1.2.0, sa dernière version, dépend de versions de
 * `domutils`, `htmlparser2` et `parse5` touchées par des failles de déni de service (GHSA-wp8c-jm64-5g84,
 * GHSA-42h4-gpjh-8xhf, GHSA-67qx-9g9r-35qr…) et les versions corrigées ne lui sont pas compatibles. Le HTML lu ici
 * vient de l'extérieur (pages d'annonces, e-mails) : la faille compte.
 *
 * Même résultat que les appels cheerio remplacés : `text` concatène tous les nœuds texte (comme `$(x).text()`),
 * plusieurs éléments trouvés donnent leurs textes mis bout à bout.
 */
import { parse, parseFragment } from "parse5";

export type Node = {
  nodeName: string;
  tagName?: string;
  value?: string;
  attrs?: { name: string; value: string }[];
  childNodes?: Node[];
  content?: Node; // <template>
  parentNode?: Node | null;
};

/** Document HTML complet (avec `html`, `head`, `body` toujours présents, comme dans un navigateur). */
export const parseHtml = (html: string): Node => parse(String(html ?? "")) as unknown as Node;

// Le contenu d'un <template> est rangé à part par parse5 (`content`) : cheerio le lisait, on le lit aussi.
const kids = (n: Node): Node[] => (n.tagName === "template" && n.content ? n.content.childNodes : n.childNodes) ?? [];

/** Valeur d'un attribut, ou `undefined`. */
export const attr = (n: Node, name: string): string | undefined => n.attrs?.find((a) => a.name === name)?.value;

/** Tous les éléments sous `root` (dans l'ordre du document) qui passent le test. */
export function findAll(root: Node, test: (n: Node) => boolean): Node[] {
  const out: Node[] = [];
  const walk = (n: Node) => {
    for (const c of kids(n)) {
      if (c.tagName && test(c)) out.push(c);
      walk(c);
    }
  };
  walk(root);
  return out;
}

/** Éléments portant l'un de ces noms de balise. */
export const byTag = (root: Node, ...tags: string[]): Node[] => findAll(root, (n) => tags.includes(n.tagName!));

/** Retire du document tous les éléments portant l'un de ces noms de balise (comme `$("a, b").remove()`). */
export function removeTags(root: Node, ...tags: string[]): void {
  for (const n of byTag(root, ...tags)) {
    const p = n.parentNode;
    if (p?.childNodes) p.childNodes = p.childNodes.filter((c) => c !== n);
  }
}

/** Texte d'un ou plusieurs nœuds : tous les nœuds texte mis bout à bout (comme `$(x).text()` de cheerio). */
export function text(nodes: Node | Node[] | undefined): string {
  const list = Array.isArray(nodes) ? nodes : nodes ? [nodes] : [];
  let s = "";
  const walk = (n: Node) => {
    if (n.nodeName === "#text") s += n.value ?? "";
    else for (const c of kids(n)) walk(c);
  };
  list.forEach(walk);
  return s;
}

/** Ajoute un nœud texte à la fin d'un élément (comme `$(el).append(" texte ")`). */
export function appendText(el: Node, value: string): void {
  const t: Node = { nodeName: "#text", value, parentNode: el };
  (el.childNodes ??= []).push(t);
}

/** Texte d'un morceau de HTML (description d'une annonce en JSON-LD…), comme `cheerio.load(fragment).text()`. */
export const fragmentText = (html: string): string => text(parseFragment(String(html ?? "")) as unknown as Node);

/** Le `body` du document. */
export const body = (doc: Node): Node | undefined => byTag(doc, "body")[0];
