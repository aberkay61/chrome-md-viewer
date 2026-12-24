import fs from 'node:fs';
import path from 'node:path';
import { Fragment, type Node } from 'prosemirror-model';
import { EditorState } from 'prosemirror-state';
import { describe, expect, it } from 'vitest';
import { markdownToBaseline } from '../../src/editor/from-markdown.ts';
import { schema } from '../../src/editor/schema.ts';
import { serializeDoc } from '../../src/editor/serialize.ts';
import { decodeFile } from '../../src/shared/bytes.ts';

const SHARDS = 6;
const EDITS_PER_FILE = 12;
const MOVES_PER_FILE = 4;

const files = [
  ...['karma.md', 'listeler.md', 'basliksiz.md', 'zararli.md'].map((f) => path.join('test/fixtures', f)),
  ...fs
    .readdirSync('node_modules', { recursive: true, encoding: 'utf8' })
    .filter((f) => /readme\.md$/i.test(f))
    .sort()
    .filter((_, i) => i % 4 === 0)
    .map((f) => path.join('node_modules', f)),
  // İçinde girintili listeler var.
  'node_modules/extend/CHANGELOG.md',
];

const load = (source: string) => markdownToBaseline(source, decodeFile(new TextEncoder().encode(source)).eol);

/** Yan yana gelen iki listeden birinin işareti değişmek zorundadır; başka hiçbir fark hoş görülmez. */
const comparable = (node: Node) => {
  const json = node.toJSON();
  if (node.type.name === 'bulletList') return { ...json, attrs: { ...json.attrs, marker: null } };
  if (node.type.name === 'orderedList') return { ...json, attrs: { ...json.attrs, delimiter: null } };
  return json;
};

/** Gerçek README dosyalarında kaydetmenin hiçbir şeyi bozmadığını sınar. Paralel çalışsın diye altı dosyaya bölünür. */
export function corpusTests(shard: number): void {
  const mine = files.filter((_, i) => i % SHARDS === shard);

  it.each(mine)('değişiklik yoksa birebir aynı: %s', (file) => {
    const lf = fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
    let i = 0;
    for (const source of [lf, lf.replaceAll('\n', '\r\n'), lf.replace(/\n/g, () => (i++ % 3 ? '\n' : '\r\n'))]) {
      const baseline = load(source);
      expect(serializeDoc(baseline.doc, baseline)).toMatchObject({ text: source, faithful: true });
    }
  });

  // Harf eklemek blokların arasını hiç değiştirmez; burada bloklar silinir, eklenir ve taşınır.
  describe('blok silinince, eklenince, taşınınca diğer bloklar aynı kalır', () => {
    it.each(mine)('%s', { timeout: 20_000 }, (file) => {
      const source = fs.readFileSync(file, 'utf8');
      const baseline = load(source);
      const nodes = baseline.doc.children;
      const step = Math.max(1, Math.ceil(nodes.length / MOVES_PER_FILE));
      const isDefinition = (node: Node) => {
        let found = ['definition', 'footnote'].includes(node.attrs.kind);
        node.descendants((child) => void (found ||= ['definition', 'footnote'].includes(child.attrs.kind)));
        return found;
      };
      const added = schema.nodes.paragraph!.create(null, schema.text('Yeni'));
      for (let i = 0; i < nodes.length; i += step) {
        const node = nodes[i]!;
        const without = nodes.filter((_, k) => k !== i);
        const edits: [string, Node[]][] = [
          ['ekle', [...nodes.slice(0, i), added, ...nodes.slice(i)]],
          ...(without.length && !isDefinition(node)
            ? ([['sil', without], ['sona taşı', [...without, node]], ['başa taşı', [node, ...without]]] as [string, Node[]][])
            : []),
        ];
        for (const [name, next] of edits) {
          // Bilgi bloğu yalnızca dosya başında olabilir; önüne bir şey gelirse kullanıcıya sorulur.
          if (next.some((n, k) => k > 0 && n.attrs.kind === 'yaml')) continue;
          const where = `${name} ${i}: ${JSON.stringify(node.textContent.slice(0, 60))}`;
          const result = serializeDoc(baseline.doc.copy(Fragment.from(next)), baseline);
          expect(result.faithful, where).toBe(true);
          const again = load(result.text).doc.children;
          expect(again.length, where).toBe(next.length);
          next.forEach((n, k) => {
            if (!again[k]!.eq(n)) expect([k, comparable(again[k]!)], where).toEqual([k, comparable(n)]);
          });
        }
      }
    });
  });

  describe('bir harf eklenince dosyaya yalnızca o harf eklenir', () => {
    it.each(mine)('%s', { timeout: 20_000 }, (file) => {
      const source = fs.readFileSync(file, 'utf8');
      const baseline = load(source);
      const state = EditorState.create({ doc: baseline.doc });
      const spots: { pos: number; block: number; exact: boolean }[] = [];
      let block = -1;
      baseline.doc.descendants((node, pos, parent) => {
        if (parent === baseline.doc) block++;
        if (!node.isText || node.text!.length < 2) return;
        const link = node.marks.find((mark) => mark.type.name === 'link');
        // `[ad]` ve `[ad][]` metni değişince hedefini korumak için `[yeni][ad]` olmak zorundadır.
        const exact = !['collapsed', 'shortcut'].includes(link?.attrs.form);
        // Tanımın adını değiştirmek onu kullanan bağlantıları gerçekten bozar; bu yüzden adresinde değişir.
        const at = parent!.type.name === 'rawBlock' ? node.text!.trimEnd().length : Math.ceil(node.text!.length / 2);
        spots.push({ pos: pos + at, block, exact });
      });
      const step = Math.max(1, Math.floor(spots.length / EDITS_PER_FILE));
      for (const { pos, block, exact } of spots.filter((_, i) => i % step === 0)) {
        const result = serializeDoc(state.tr.insertText('X', pos).doc, baseline);
        const { start, end } = baseline.blocks[block]!;
        const where = JSON.stringify(source.slice(start, start + 80));
        expect(result.faithful, where).toBe(true);
        expect(result.text.startsWith(source.slice(0, start)), where).toBe(true);
        expect(result.text.endsWith(source.slice(end)), where).toBe(true);
        if (exact) expect(result.text.length - source.length, where).toBe(1);
      }
    });
  });
}
