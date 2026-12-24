import { type DOMOutputSpec, type NodeSpec, Schema } from 'prosemirror-model';
import { tableNodes } from 'prosemirror-tables';
import { safeUrl } from '../markdown/safe-url.ts';

/** Bağlantı ve resimlerin kaynakta nasıl yazıldığı; kaydederken aynı biçim kullanılır. */
export type ReferenceForm = 'full' | 'collapsed' | 'shortcut';
export type LinkForm = 'inline' | 'autolink' | 'literal' | ReferenceForm;

const ALIGNMENTS = ['left', 'right', 'center'];
const local = (url: string) => safeUrl(url, document.baseURI);

/** Yapıştırılan HTML blok özelliklerini taklit edebilir; izin verilmeyen değer belgeye girmez. */
const oneOf = (...allowed: unknown[]) => ({
  validate(value: unknown) {
    if (!allowed.includes(value)) throw new RangeError('İzin verilmeyen değer');
  },
});

const tables = tableNodes({
  tableGroup: 'block',
  cellContent: 'inline*',
  cellAttributes: {
    align: {
      default: null,
      ...oneOf(null, ...ALIGNMENTS),
      getFromDOM: (cell) => ALIGNMENTS.find((a) => a === (cell.getAttribute('align') || cell.style.textAlign)) ?? null,
      setDOMAttr: (value, attrs) => {
        if (value) attrs.align = value;
      },
    },
  },
});

const TEXT = { validate: 'string' };
const TEXT_OR_NULL = { default: null, validate: 'string|null' };
const FLAG = { default: false, validate: 'boolean' };
const MARKER = { default: '*', ...oneOf('*', '_') };
const FORM = { default: 'inline', ...oneOf('inline', 'autolink', 'literal', 'full', 'collapsed', 'shortcut') };

const raw = (node: { attrs: Record<string, unknown> }): DOMOutputSpec => [
  'pre',
  { class: 'mdv-raw', 'data-kind': String(node.attrs.kind) },
  ['code', 0],
];

/** Maddeleri arasında boş satır olmayan liste sık görünür. */
const tight = (list: { attrs: Record<string, unknown> }) => (list.attrs.spread ? {} : { class: 'mdv-tight' });

const nodes = {
  doc: { content: 'block+' },
  text: { group: 'inline' },
  paragraph: { content: 'inline*', group: 'block', parseDOM: [{ tag: 'p' }], toDOM: () => ['p', 0] },
  heading: {
    content: 'inline*',
    group: 'block',
    defining: true,
    attrs: { level: { default: 1, ...oneOf(1, 2, 3, 4, 5, 6) } },
    parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({ tag: `h${level}`, attrs: { level } })),
    toDOM: (node) => [`h${node.attrs.level}`, 0],
  },
  blockquote: {
    content: 'block+',
    group: 'block',
    defining: true,
    parseDOM: [{ tag: 'blockquote' }],
    toDOM: () => ['blockquote', 0],
  },
  horizontalRule: { group: 'block', parseDOM: [{ tag: 'hr' }], toDOM: () => ['hr'] },
  bulletList: {
    content: 'listItem+',
    group: 'block',
    attrs: { marker: { default: '-', ...oneOf('-', '*', '+') }, spread: FLAG },
    parseDOM: [{ tag: 'ul' }],
    toDOM: (node) => ['ul', tight(node), 0],
  },
  orderedList: {
    content: 'listItem+',
    group: 'block',
    attrs: {
      start: { default: 1, validate: 'number' },
      delimiter: { default: '.', ...oneOf('.', ')') },
      increment: { default: true, validate: 'boolean' },
      spread: FLAG,
    },
    // Markdown'da eksi numara yazılamaz.
    parseDOM: [{ tag: 'ol', getAttrs: (dom) => ({ start: Math.max((dom as HTMLOListElement).start || 1, 1) }) }],
    toDOM: (node) => ['ol', { ...tight(node), start: node.attrs.start }, 0],
  },
  listItem: {
    content: 'block+',
    defining: true,
    /** checked: görev değilse null. */
    attrs: { checked: { default: null, validate: 'boolean|null' }, spread: FLAG },
    parseDOM: [{ tag: 'li' }],
    toDOM: () => ['li', 0],
  },
  codeBlock: {
    content: 'text*',
    marks: '',
    group: 'block',
    code: true,
    defining: true,
    attrs: { lang: TEXT_OR_NULL, meta: TEXT_OR_NULL },
    parseDOM: [{ tag: 'pre', preserveWhitespace: 'full' }],
    toDOM: () => ['pre', ['code', 0]],
  },
  /** Biçimli karşılığı olmayan blok: düz metin kutusunda düzenlenir, aynen yazılır. */
  rawBlock: {
    content: 'text*',
    marks: '',
    group: 'block',
    code: true,
    defining: true,
    attrs: { kind: { default: 'html', ...oneOf('html', 'yaml', 'definition', 'footnote', 'math') } },
    toDOM: raw,
  },
  /** Biçimli karşılığı olmayan satır içi parça: bölünmez, aynen yazılır. */
  rawInline: {
    group: 'inline',
    inline: true,
    atom: true,
    attrs: { source: TEXT },
    leafText: (node) => node.attrs.source,
    toDOM: (node) => ['span', { class: 'mdv-chip' }, node.attrs.source],
  },
  hardBreak: {
    group: 'inline',
    inline: true,
    selectable: false,
    attrs: { source: { default: '\\', validate: 'string' } },
    leafText: () => '\n',
    parseDOM: [{ tag: 'br' }],
    toDOM: () => ['br'],
  },
  /** Kaynakta alt satıra geçilmiş ama ekranda boşluk olan yer. */
  softBreak: {
    group: 'inline',
    inline: true,
    selectable: false,
    leafText: () => ' ',
    toDOM: () => ['span', ' '],
  },
  image: {
    group: 'inline',
    inline: true,
    draggable: true,
    attrs: { src: TEXT, alt: { default: '', validate: 'string' }, title: TEXT_OR_NULL, form: FORM, ref: TEXT_OR_NULL },
    leafText: (node) => node.attrs.alt,
    parseDOM: [
      {
        tag: 'img[src]',
        getAttrs: (dom) => ({
          src: dom.getAttribute('src'),
          alt: dom.getAttribute('alt') ?? '',
          title: dom.getAttribute('title'),
        }),
      },
    ],
    toDOM: ({ attrs }) => ['img', { src: local(attrs.src), alt: attrs.alt, title: attrs.title }],
  },
  ...tables,
} satisfies Record<string, NodeSpec>;

export const schema = new Schema({
  nodes,
  // Sıra iç içeliği belirler: bağlantı en dışta, kod en içte.
  marks: {
    link: {
      inclusive: false,
      attrs: { href: TEXT, title: TEXT_OR_NULL, form: FORM, ref: TEXT_OR_NULL },
      parseDOM: [
        { tag: 'a[href]', getAttrs: (dom) => ({ href: dom.getAttribute('href'), title: dom.getAttribute('title') }) },
      ],
      toDOM: ({ attrs }) => ['a', { href: local(attrs.href), title: attrs.title }, 0],
    },
    /** marker: kaynakta `*` mı `_` mi kullanıldığı. */
    strong: { attrs: { marker: MARKER }, parseDOM: [{ tag: 'strong' }, { tag: 'b' }], toDOM: () => ['strong', 0] },
    em: { attrs: { marker: MARKER }, parseDOM: [{ tag: 'em' }, { tag: 'i' }], toDOM: () => ['em', 0] },
    strike: { parseDOM: [{ tag: 'del' }, { tag: 's' }], toDOM: () => ['del', 0] },
    code: { parseDOM: [{ tag: 'code' }], toDOM: () => ['code', 0] },
  },
});
