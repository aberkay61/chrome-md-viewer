import type * as Md from 'mdast';
import { gfmToMarkdown } from 'mdast-util-gfm';
import { mathToMarkdown } from 'mdast-util-math';
import { toMarkdown } from 'mdast-util-to-markdown';
import type { Mark, Node } from 'prosemirror-model';
import { parseMarkdown } from '../markdown/parse.ts';
import type { Eol } from '../shared/bytes.ts';
import { schema } from './schema.ts';

/** Belgedeki üst düzey bir blok ve kaynak metindeki yeri. */
export interface SourceBlock {
  node: Node;
  start: number;
  end: number;
}

/** Diskteki metin ile ondan kurulan belge; kaydederken neyin değiştiği buna göre bulunur. */
export interface Baseline {
  source: string;
  eol: Eol;
  doc: Node;
  blocks: SourceBlock[];
}

export function markdownToBaseline(source: string, eol: Eol): Baseline {
  const root = parseMarkdown(source);
  const reader = new Reader(source, root);
  const blocks = root.children.map((child) => {
    const [start, end] = [child.position!.start.offset!, child.position!.end.offset!];
    // Paragraf sonundaki boşluk bloğun değil, aradaki boşluğun parçasıdır.
    return { node: reader.block(child, true), start, end: start + source.slice(start, end).trimEnd().length };
  });
  const content = blocks.length ? blocks.map((b) => b.node) : [n.paragraph!.create()];
  return { source, eol, doc: n.doc!.create(null, content), blocks };
}

const n = schema.nodes;
const m = schema.marks;
const RAW_KINDS: Record<string, string> = { definition: 'definition', footnoteDefinition: 'footnote', math: 'math' };
const WRITERS = { extensions: [gfmToMarkdown(), mathToMarkdown()] };

class Reader {
  private source: string;
  private definitions = new Map<string, Md.Definition>();

  constructor(source: string, root: Md.Root) {
    this.source = source;
    this.collectDefinitions(root);
  }

  private collectDefinitions(parent: Md.Parents): void {
    for (const child of parent.children) {
      // Aynı ad iki kez tanımlanmışsa ilki geçerlidir.
      if (child.type === 'definition' && !this.definitions.has(child.identifier)) this.definitions.set(child.identifier, child);
      if ('children' in child) this.collectDefinitions(child);
    }
  }

  private slice(node: Md.Nodes): string {
    return lf(this.source.slice(node.position!.start.offset, node.position!.end.offset));
  }

  block(node: Md.RootContent, topLevel: boolean): Node {
    switch (node.type) {
      case 'paragraph':
        return n.paragraph!.create(null, this.inline(node.children));
      case 'heading':
        return n.heading!.create({ level: node.depth }, this.inline(node.children));
      case 'thematicBreak':
        return n.horizontalRule!.create();
      case 'blockquote':
        return n.blockquote!.create(null, this.blocks(node.children));
      case 'list':
        return this.list(node);
      case 'code':
        return n.codeBlock!.create({ lang: node.lang ?? null, meta: node.meta ?? null }, text(lf(node.value)));
      case 'table':
        return this.table(node);
      case 'html':
      case 'yaml':
        return n.rawBlock!.create({ kind: node.type }, text(lf(node.value)));
      default:
        // İç içe bloğun kaynak dilimi, sonraki satırlarda kapsayıcının işaretlerini (">") de içerir.
        return n.rawBlock!.create(
          { kind: RAW_KINDS[node.type] ?? 'html' },
          text(topLevel ? this.slice(node) : toMarkdown(node, WRITERS).trimEnd()),
        );
    }
  }

  private blocks(children: Md.RootContent[]): Node[] {
    return children.length ? children.map((c) => this.block(c, false)) : [n.paragraph!.create()];
  }

  private list(node: Md.List): Node {
    const items = node.children.map((item) =>
      n.listItem!.create({ checked: item.checked ?? null, spread: item.spread ?? false }, this.blocks(item.children)),
    );
    const spread = node.spread ?? false;
    const markers = node.children.map((item) => this.slice(item));
    if (!node.ordered) return n.bulletList!.create({ marker: markers[0]![0], spread }, items);
    const [, delimiter] = /^\d+([.)])/.exec(markers[0]!)!;
    const start = node.start ?? 1;
    const increment = markers.length < 2 || parseInt(markers[1]!, 10) !== start;
    return n.orderedList!.create({ start, delimiter, increment, spread }, items);
  }

  private table(node: Md.Table): Node {
    const width = Math.max(...node.children.map((row) => row.children.length));
    const rows = node.children.map((row, r) => {
      const type = r === 0 ? n.table_header! : n.table_cell!;
      const cells = Array.from({ length: width }, (_, c) =>
        type.create({ align: node.align?.[c] ?? null }, this.inline(row.children[c]?.children ?? [])),
      );
      return n.table_row!.create(null, cells);
    });
    return n.table!.create(null, rows);
  }

  private inline(children: Md.PhrasingContent[], marks: readonly Mark[] = []): Node[] {
    return children.flatMap((child) => this.phrase(child, marks));
  }

  private phrase(node: Md.PhrasingContent, marks: readonly Mark[]): Node[] {
    const wrap = (mark: Mark) => {
      const inner = this.inline((node as Md.Parents).children as Md.PhrasingContent[], mark.addToSet(marks));
      // İçi boş biçim ya da bağlantı işaret olarak tutulamaz; olduğu gibi saklanır.
      return inner.length ? inner : [this.rawInline(node, marks)];
    };
    switch (node.type) {
      case 'text':
        return lf(node.value).split('\n').flatMap((line, i) => [
          ...(i ? [n.softBreak!.create(null, null, marks)] : []),
          ...(line ? [schema.text(line, marks)] : []),
        ]);
      case 'strong':
        return wrap(m.strong!.create({ marker: this.slice(node)[0] }));
      case 'emphasis':
        return wrap(m.em!.create({ marker: this.slice(node)[0] }));
      case 'delete':
        return wrap(m.strike!.create());
      case 'inlineCode':
        return [schema.text(lf(node.value).replaceAll('\n', ' '), m.code!.create().addToSet(marks))];
      case 'break':
        return [n.hardBreak!.create({ source: this.slice(node).startsWith('\\') ? '\\' : '  ' }, null, marks)];
      case 'link':
        return wrap(m.link!.create({ href: node.url, title: node.title ?? null, form: this.linkForm(node) }));
      case 'linkReference': {
        const target = this.definitions.get(node.identifier);
        if (!target) return [this.rawInline(node, marks)];
        const { url: href, title = null } = target;
        return wrap(m.link!.create({ href, title, form: node.referenceType, ref: node.label }));
      }
      case 'image':
        return [n.image!.create({ src: node.url, alt: node.alt ?? '', title: node.title ?? null }, null, marks)];
      case 'imageReference': {
        const target = this.definitions.get(node.identifier);
        if (!target) return [this.rawInline(node, marks)];
        const { url: src, title = null } = target;
        return [n.image!.create({ src, alt: node.alt ?? '', title, form: node.referenceType, ref: node.label }, null, marks)];
      }
      default:
        return [this.rawInline(node, marks)];
    }
  }

  private linkForm(node: Md.Link): string {
    // Köşeli parantez içindeki adresi kütüphane sonradan bulur ve yerini bildirmez.
    const opening = node.position ? this.slice(node)[0] : undefined;
    return opening === '[' ? 'inline' : opening === '<' ? 'autolink' : 'literal';
  }

  private rawInline(node: Md.PhrasingContent, marks: readonly Mark[]): Node {
    return n.rawInline!.create({ source: this.slice(node) }, null, marks);
  }
}

const lf = (s: string) => s.replace(/\r\n?/g, '\n');
const text = (s: string) => (s ? schema.text(s) : null);
