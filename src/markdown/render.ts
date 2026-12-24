import type { Element, Root, RootContent } from 'hast';
import { toDom } from 'hast-util-to-dom';
import type * as Md from 'mdast';
import type {} from 'mdast-util-math';
import rehypeHighlight from 'rehype-highlight';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import rehypeSlug from 'rehype-slug';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { strings } from '../shared/strings.ts';
import { parseMarkdown } from './parse.ts';
import { safeSrcset, safeUrl } from './safe-url.ts';

export interface TocEntry {
  id: string;
  text: string;
  depth: number;
}

const ID_PREFIX = 'user-content-';

const schema = {
  ...defaultSchema,
  clobberPrefix: ID_PREFIX,
  protocols: { ...defaultSchema.protocols, src: [...(defaultSchema.protocols?.src ?? []), 'data'] },
  attributes: { ...defaultSchema.attributes, li: [...(defaultSchema.attributes?.li ?? []), 'dataTask'] },
};

// Temizleme, belgeden gelen her şeyden sonra; slug ve renklendirme kendi ürettiğimiz
// öznitelikler olduğu için temizlemeden sonra.
const toHtml = unified()
  .use(remarkRehype, {
    allowDangerousHtml: true,
    clobberPrefix: '',
    footnoteLabel: strings.footnotes,
    footnoteBackLabel: strings.backToText,
  })
  .use(rehypeRaw)
  .use(rehypeSanitize, schema)
  .use(rehypeSlug)
  .use(rehypeHighlight)
  .freeze();

/** `base`: belgenin adresi; göreli yollar ona göre denetlenir. */
export function renderMarkdown(source: string, base: string): { body: DocumentFragment; toc: TocEntry[] } {
  const markdown = parseMarkdown(source);
  annotate(markdown, source);
  const tree = toHtml.runSync(markdown) as Root;
  dropUnsafeUrls(tree.children, base);
  const body = document.createDocumentFragment();
  // toDom'a kök verilirse boş içerikte parça yerine tam belge döner; bu yüzden çocuklar tek tek.
  // Tek çağrıda verilmez: yüz binlerce blok, bir çağrının alabileceği değer sayısını aşar.
  for (const child of tree.children) body.append(toDom(child, { fragment: true }));
  const toc = [...body.querySelectorAll('h1,h2,h3,h4,h5,h6')]
    .filter((h) => !h.classList.contains('sr-only') && h.textContent!.trim() !== '')
    .map((h) => ({ id: h.id, text: h.textContent!.trim(), depth: Number(h.tagName[1]) }));
  return { body, toc };
}

/** Görev maddesinin kutusu: madde işareti, boşluk, `[ ]`. */
const TASK = /^(?:[-*+]|\d+[.)])\s+(?=\[[ \t\r\nxX]\])/;

/** HTML'e çevrilince kaybolacak bilgileri düğümlere yazar. */
function annotate(node: Md.Nodes, source: string): void {
  const start = node.position?.start.offset ?? 0;
  if (node.type === 'listItem' && typeof node.checked === 'boolean') {
    const marker = TASK.exec(source.slice(start, start + 200))?.[0];
    if (marker) node.data = { ...node.data, hProperties: { dataTask: start + marker.length } };
  } else if (node.type === 'inlineMath' && source.startsWith('$$', start)) {
    node.data = { ...node.data, hProperties: { className: ['language-math-display'] } };
  }
  if ('children' in node) for (const child of node.children) annotate(child, source);
}

const URL_CHECKS: [property: string, check: typeof safeUrl][] = [
  ['src', safeUrl],
  ['href', safeUrl],
  ['srcSet', safeSrcset],
];

function dropUnsafeUrls(nodes: (RootContent | Element['children'][number])[], base: string): void {
  for (const node of nodes) {
    if (node.type !== 'element') continue;
    for (const [property, check] of URL_CHECKS) {
      const value = node.properties[property];
      if (value === undefined || value === null) continue;
      const safe = check(String(value), base);
      if (safe === null) delete node.properties[property];
      else node.properties[property] = safe;
    }
    dropUnsafeUrls(node.children, base);
  }
}

/** Sayfa içi `#bağlantı`nın hedefi. Belgenin kendi id ve name değerleri temizlemede önek alır. */
export function findAnchor(root: ParentNode, hash: string): HTMLElement | null {
  let id: string;
  try {
    id = decodeURIComponent(hash.replace(/^#/, ''));
  } catch {
    return null;
  }
  if (!id) return null;
  const find = (selector: string) => root.querySelector<HTMLElement>(selector);
  const prefixed = CSS.escape(ID_PREFIX + id);
  return find(`#${CSS.escape(id)}`) ?? find(`#${prefixed}`) ?? find(`[name="${prefixed}"]`);
}
