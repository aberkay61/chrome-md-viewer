import type * as Md from 'mdast';
import { gfmStrikethroughToMarkdown } from 'mdast-util-gfm-strikethrough';
import { gfmTableToMarkdown } from 'mdast-util-gfm-table';
import { gfmTaskListItemToMarkdown } from 'mdast-util-gfm-task-list-item';
import { mathToMarkdown } from 'mdast-util-math';
import { defaultHandlers, type Handle, type Options, type State, toMarkdown } from 'mdast-util-to-markdown';
import type { Mark, Node } from 'prosemirror-model';
import { strings } from '../shared/strings.ts';
import { markdownToBaseline } from './from-markdown.ts';
import type { ReferenceForm } from './schema.ts';

/**
 * Tek bir bloğu markdown olarak yazar.
 *
 * Önce hiç kaçış eklemeden yazılır ve geri okunur; aynı blok çıkarsa bu kullanılır. Yoksa
 * `dosya_adi` gibi her metin `dosya\_adi` olurdu. Aynı çıkmazsa tam kaçışla yazılır.
 * `context`: belgenin bağlantı ve dipnot tanımları; `[a][b]` ancak bunlarla geri okunabilir.
 */
export function blockToMarkdown(node: Node, context: readonly Node[] = []): string {
  if (node.type.name === 'rawBlock') return rawSource(node);
  const tree: Md.Root = { type: 'root', children: toBlocks([node], { compare: false }) };
  const plain = write(tree, PLAIN);
  return readsAs(plain, [node], context) ? plain : write(tree, ESCAPED);
}

/** Metin, geri okununca tam olarak bu blokları veriyor mu? */
export function readsAs(source: string, nodes: readonly Node[], context: readonly Node[]): boolean {
  try {
    const parsed = parse([source, ...context.map(rawSource)].join('\n\n'));
    return canonical(parsed) === canonical([...nodes, ...context]);
  } catch (error) {
    // Okunamayan metin de kaydedilebilmeli; "aynı değil" denirse kullanıcıya sorulur.
    console.error('Could not read the written text back', error);
    return false;
  }
}

/** İki içerik aynı belgeyi anlatıyorsa aynı metni verir; yazım farkları (madde işareti, boşluk) sayılmaz. */
export function canonical(nodes: readonly Node[]): string {
  return JSON.stringify(toBlocks(nodes, { compare: true }), (key, value) => (key === 'data' ? undefined : value));
}

/** Kaydedince iz bırakmayacak blok. */
export function isBlank(node: Node): boolean {
  if (node.type.name === 'rawBlock') return node.textContent.trim() === '';
  return node.type.name === 'paragraph' && node.children.every((c) => (c.isText ? !/[^ \t\n]/.test(c.text!) : BREAKS.has(c.type.name)));
}

const parse = (source: string) => markdownToBaseline(source, '\n').doc.children;
const BREAKS = new Set(['softBreak', 'hardBreak']);

// ---------------------------------------------------------------- mdast → metin

declare module 'unist' {
  interface Data {
    /** Kaynaktaki yazım tercihi: madde işareti, `*` ya da `_`, satır sonu biçimi. */
    mdv?: Record<string, unknown>;
  }
}

interface ListData {
  marker?: string;
  delimiter?: string;
  increment?: boolean;
}
const own = <T>(node: unknown) => ((node as Md.Nodes).data?.mdv ?? {}) as T;

/** Kütüphanenin ayarları çağrı başına tektir; tek bir düğüm için geçici olarak değiştirir. */
function withOptions(state: State, patch: Partial<Options>, run: () => string): string {
  const saved = { ...state.options };
  Object.assign(state.options, patch);
  try {
    return run();
  } finally {
    for (const key of Object.keys(patch)) delete state.options[key as keyof Options];
    Object.assign(state.options, saved);
  }
}

const list: Handle = (node, parent, state, info) => {
  const { marker, delimiter, increment } = own<ListData>(node);
  const patch = node.ordered
    ? { bulletOrdered: delimiter as '.', incrementListMarker: increment }
    : { bullet: marker as '-' };
  return withOptions(state, patch, () => defaultHandlers.list(node, parent, state, info));
};

function delimited(type: 'emphasis' | 'strong'): Handle {
  const marker = (node: unknown) => (own<{ marker?: '*' | '_' }>(node).marker ?? '*') as '*' | '_';
  const handle: Handle = (node, parent, state, info) =>
    withOptions(state, { [type]: marker(node) }, () => defaultHandlers[type](node, parent, state, info));
  return Object.assign(handle, { peek: (node: unknown) => marker(node) });
}

const lineBreak: Handle = (node, parent, state, info) => {
  const out = defaultHandlers.break(node, parent, state, info);
  return out === '\\\n' && own<{ source?: string }>(node).source === '  ' ? '  \n' : out;
};

const COMMON: Options = {
  extensions: [gfmStrikethroughToMarkdown(), gfmTableToMarkdown(), gfmTaskListItemToMarkdown()],
  fences: true,
  resourceLink: true,
  rule: '-',
};
const ESCAPED: Options = {
  ...COMMON,
  extensions: [...COMMON.extensions!, mathToMarkdown({ singleDollarTextMath: false })],
  handlers: { list },
};
const PLAIN: Options = {
  ...COMMON,
  handlers: {
    list,
    emphasis: delimited('emphasis'),
    strong: delimited('strong'),
    break: lineBreak,
    text: (node: Md.Text) => node.value,
  },
};

const write = (tree: Md.Root, options: Options) => toMarkdown(tree, options).replace(/\n+$/, '');

function rawSource(node: Node): string {
  const text = node.textContent.replace(/\n+$/, '');
  return node.attrs.kind === 'yaml' ? `---\n${text}\n---` : text;
}

// ---------------------------------------------------------------- belge → mdast

interface Mode {
  /** Karşılaştırma için: yalnızca yazım farkı olan her şey aynı hale getirilir. */
  compare: boolean;
}

function toBlocks(nodes: readonly Node[], mode: Mode): Md.RootContent[] {
  return nodes.filter((node) => !isBlank(node)).flatMap((node) => toBlock(node, mode));
}

function toBlock(node: Node, mode: Mode): Md.RootContent[] {
  const { attrs } = node;
  switch (node.type.name) {
    case 'paragraph':
      return [{ type: 'paragraph', children: toPhrasing(node, mode) }];
    case 'heading':
      return [{ type: 'heading', depth: attrs.level, children: toPhrasing(node, mode) }];
    case 'horizontalRule':
      return [{ type: 'thematicBreak' }];
    case 'blockquote':
      return [{ type: 'blockquote', children: toBlocks(node.children, mode) as Md.BlockContent[] }];
    case 'bulletList':
    case 'orderedList':
      return [toList(node, mode)];
    case 'codeBlock':
      return [{ type: 'code', lang: attrs.lang, meta: attrs.meta, value: node.textContent }];
    case 'table':
      return [toTable(node, mode)];
    case 'rawBlock':
      return mode.compare ? expandRaw(node, mode) : [{ type: 'html', value: rawSource(node) }];
    default:
      throw new Error(strings.unwritable(node.type.name));
  }
}

/** Metin kutusuna yazılan metin birden çok bloğa dönüşebilir; karşılaştırmada dönüşmüş hali kullanılır. */
function expandRaw(node: Node, mode: Mode): Md.RootContent[] {
  const value = rawSource(node);
  if (node.attrs.kind !== 'yaml') {
    const parsed = parse(value);
    if (parsed.length !== 1 || parsed[0]!.type !== node.type) {
      return parsed.flatMap((child) =>
        child.type === node.type ? [{ type: 'html' as const, value: rawSource(child) }] : toBlocks([child], mode),
      );
    }
  }
  return [{ type: 'html', value }];
}

function toList(node: Node, mode: Mode): Md.List {
  const { attrs } = node;
  const items = node.children.map((item): Md.ListItem => {
    const children = toBlocks(item.children, mode) as Md.BlockContent[];
    return {
      type: 'listItem',
      spread: mode.compare ? null : item.attrs.spread,
      // Boş görev markdown'da yazılamaz, düz madde olur.
      checked: children.length ? item.attrs.checked : null,
      children,
    };
  });
  const ordered = node.type.name === 'orderedList';
  return {
    type: 'list',
    ordered,
    start: ordered ? attrs.start : null,
    spread: mode.compare ? null : attrs.spread,
    children: items,
    data: { mdv: attrs },
  };
}

function toTable(node: Node, mode: Mode): Md.Table {
  const rows = node.children.map((row) =>
    row.children.flatMap((cell): Md.TableCell[] => [
      { type: 'tableCell', children: toPhrasing(cell, mode) },
      ...Array.from({ length: cell.attrs.colspan - 1 }, (): Md.TableCell => ({ type: 'tableCell', children: [] })),
    ]),
  );
  return {
    type: 'table',
    align: node.child(0).children.flatMap((cell) => Array.from({ length: cell.attrs.colspan }, () => cell.attrs.align)),
    children: rows.map((children) => ({ type: 'tableRow', children })),
  };
}

// ---------------------------------------------------------------- satır içi

type Piece = { marks: readonly Mark[] } & ({ text: string } | { leaf: Md.PhrasingContent });

/** Markdown'da içindeki boşluk kenarda kalamayan biçimler. */
const TIGHT = new Set(['strong', 'em', 'strike']);
const isSpace = (piece: Piece) => ('text' in piece ? !/[^ \t\n]/.test(piece.text) : piece.leaf.type === 'break');

function toPhrasing(parent: Node, mode: Mode): Md.PhrasingContent[] {
  const pieces = trim(loosen(parent.children.flatMap((node) => toPieces(node, parent, mode))));
  return nest(pieces, mode);
}

function toPieces(node: Node, parent: Node, mode: Mode): Piece[] {
  const { marks, attrs } = node;
  const inCell = parent.type.spec.tableRole !== undefined;
  const oneLine = inCell || parent.type.name === 'heading';
  switch (node.type.name) {
    case 'text': {
      if (marks.some((mark) => mark.type.name === 'code')) return [{ text: node.text!, marks }];
      const [, before, core, after] = /^([ \t\n]*)([^]*?)([ \t\n]*)$/.exec(node.text!)!;
      return [before!, core!, after!].filter(Boolean).map((text) => ({ text, marks }));
    }
    case 'softBreak':
      return [{ text: oneLine || mode.compare ? ' ' : '\n', marks }];
    case 'hardBreak':
      if (inCell) return [{ leaf: { type: 'html', value: '<br>' }, marks }];
      if (oneLine) return [{ text: ' ', marks }];
      return [{ leaf: { type: 'break', data: { mdv: attrs } }, marks }];
    case 'rawInline':
      // Düzenlerken yazılan `$x$` kaydedilince formüldür; ikisi aynı belgeyi anlatır.
      if (mode.compare && attrs.source.startsWith('$')) return [{ text: attrs.source, marks }];
      return [{ leaf: { type: 'html', value: attrs.source }, marks }];
    case 'image': {
      const { src: url, alt, title, form, ref } = attrs;
      if (ref === null) return [{ leaf: { type: 'image', url, alt, title }, marks }];
      return [{ leaf: { type: 'imageReference', alt, ...reference(ref, form, mode) }, marks }];
    }
    default:
      throw new Error(strings.unwritable(node.type.name));
  }
}

/** `**kalın **` markdown'da geçersizdir; kenardaki boşluğu biçimin dışına çıkarır. */
function loosen(pieces: Piece[]): Piece[] {
  const out = [...pieces];
  for (let changed = true; changed; ) {
    changed = false;
    out.forEach((piece, i) => {
      if (!isSpace(piece)) return;
      const kept = piece.marks.filter(
        (mark) =>
          !TIGHT.has(mark.type.name) ||
          (mark.isInSet(out[i - 1]?.marks ?? []) && mark.isInSet(out[i + 1]?.marks ?? [])),
      );
      if (kept.length === piece.marks.length) return;
      out[i] = { ...piece, marks: kept };
      changed = true;
    });
  }
  return out;
}

function trim(pieces: Piece[]): Piece[] {
  let start = 0;
  let end = pieces.length;
  while (start < end && isSpace(pieces[start]!)) start++;
  while (end > start && isSpace(pieces[end - 1]!)) end--;
  // Bilerek konmuş satır sonunun iki yanındaki boşluk da anlamsızdır.
  const isBreak = (p: Piece | undefined) => p !== undefined && 'leaf' in p && p.leaf.type === 'break';
  return pieces.slice(start, end).filter((p, i, all) => !('text' in p && isSpace(p) && (isBreak(all[i - 1]) || isBreak(all[i + 1]))));
}

/** Yan yana parçaları ortak işaretlerine göre iç içe düğümlere çevirir; en uzun süren işaret en dışta. */
function nest(pieces: Piece[], mode: Mode): Md.PhrasingContent[] {
  const out: Md.PhrasingContent[] = [];
  const push = (node: Md.PhrasingContent) => {
    const last = out.at(-1);
    if (node.type === 'text' && last?.type === 'text') last.value = tidy(last.value + node.value, mode);
    else out.push(node.type === 'text' ? { type: 'text', value: tidy(node.value, mode) } : node);
  };
  for (let i = 0; i < pieces.length; ) {
    const piece = pieces[i]!;
    let best: Mark | undefined;
    let end = i + 1;
    for (const mark of piece.marks) {
      if (mark.type.name === 'code') continue;
      let j = i + 1;
      while (j < pieces.length && mark.isInSet(pieces[j]!.marks)) j++;
      // Eşitlikte bağlantı içeride kalır: **[a](b)**
      if (!best || j > end || (j === end && best.type.name === 'link')) [best, end] = [mark, j];
    }
    if (best) {
      const mark = best;
      const inner = pieces.slice(i, end).map((p) => ({ ...p, marks: mark.removeFromSet(p.marks) }));
      wrap(mark, nest(inner, mode), mode).forEach(push);
    } else if ('leaf' in piece) {
      push(piece.leaf);
    } else if (piece.marks.length) {
      // Kaynakta bölünmüş satırın üzerinden geçen kod tek parçadır.
      let value = piece.text;
      for (let next = pieces[end]; next && 'text' in next && next.marks.length === 1 && piece.marks[0]!.eq(next.marks[0]!); next = pieces[end]) {
        value += next.text;
        end++;
      }
      push({ type: 'inlineCode', value });
    } else {
      push({ type: 'text', value: piece.text });
    }
    i = end;
  }
  return out;
}

function tidy(text: string, mode: Mode): string {
  return mode.compare ? text.replace(/[ \t\n]+/g, ' ') : text.replace(/[ \t]*\n[ \t]*/g, '\n');
}

function wrap(mark: Mark, children: Md.PhrasingContent[], mode: Mode): Md.PhrasingContent[] {
  const data = { mdv: mark.attrs };
  switch (mark.type.name) {
    case 'strong':
      return [{ type: 'strong', children, data }];
    case 'em':
      return [{ type: 'emphasis', children, data }];
    case 'strike':
      return [{ type: 'delete', children }];
    default:
      return [toLink(mark, children as Md.Link['children'], mode)];
  }
}

function toLink(mark: Mark, children: Md.Link['children'], mode: Mode): Md.PhrasingContent {
  const { href: url, title, form, ref } = mark.attrs;
  if (ref !== null) return { type: 'linkReference', children, ...reference(ref, form, mode) };
  // Çıplak adreste görünen metin adresin kendisidir: metni değişince hedefi de değişir.
  const text = children.length === 1 && children[0]!.type === 'text' ? children[0]!.value : '';
  if (form === 'literal' && BARE_ADDRESS.test(text)) {
    return mode.compare ? { type: 'text', value: text } : { type: 'html', value: text };
  }
  if (form === 'autolink' && BRACKETED_ADDRESS.test(text)) return { type: 'html', value: `<${text}>` };
  return { type: 'link', url, title, children };
}

const BARE_ADDRESS = /^(https?:\/\/|www\.)\S+$|^[^\s@]+@[^\s@]+\.[^\s@]+$/i;
const BRACKETED_ADDRESS = /^[a-z][a-z0-9+.-]{1,31}:[^\s<>]*$|^[^\s@<>]+@[^\s@<>]+$/i;

/** Karşılaştırmada hedef adres değil ad önemlidir: tanımı düzenlemek onu kullanan metni değiştirmez. */
function reference(label: string, form: ReferenceForm, mode: Mode) {
  if (!mode.compare) return { label, identifier: label, referenceType: form };
  const identifier = label.toLowerCase().replace(/\s+/g, ' ').trim();
  return { identifier, referenceType: 'full' as const };
}
