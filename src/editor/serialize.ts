import type { Node } from 'prosemirror-model';
import { opensFrontMatter } from '../markdown/parse.ts';
import type { Baseline, SourceBlock } from './from-markdown.ts';
import { patchCandidates } from './patch-source.ts';
import { schema } from './schema.ts';
import { blockToMarkdown, isBlank, readsAs } from './to-markdown.ts';

export interface Serialized {
  text: string;
  /** Bu metin kaydedilirse bir sonraki kaydın dayanağı. */
  baseline: Baseline;
  /** false: metin geri okununca belgenin aynısı çıkmıyor. */
  faithful: boolean;
}

/** Yeni belgedeki bir blok ve kaynaktaki karşılığı. */
interface Placed {
  node: Node;
  /** Yerinde duran ya da yerine geçilen eski bloğun sırası. */
  old: number | null;
  /** Metni kaynaktan alınan (ya da yerine geçilen) eski bloğun sırası; taşınmışsa `old` ile aynı değildir. */
  from: number | null;
  /** Değişmediyse kaynaktaki metni. */
  source: string | null;
}

/**
 * Belgeyi markdown'a çevirir. Değişmeyen bloklar ve aralarındaki boşluklar kaynaktan aynen
 * kopyalanır; yalnızca değişen bloklar yeniden yazılır.
 */
export function serializeDoc(doc: Node, previous: Baseline): Serialized {
  const { blocks, source } = previous;
  // Kaynakta boş duran bilgi bloğu gibi bir şey, kullanıcı boşaltmadıysa kalır.
  const original = new Set(blocks.map((b) => b.node));
  const nodes = doc.children.filter((node) => original.has(node) || !isBlank(node));
  if (nodes.length === blocks.length && nodes.every((node, i) => same(node, blocks[i]!.node))) {
    return { text: source, baseline: { ...previous, doc }, faithful: true };
  }

  const placed = place(nodes, previous);
  const context = definitions(nodes);
  const oldContext = definitions(blocks.map((b) => b.node));
  const sameContext = context.length === oldContext.length && context.every((n, i) => same(n, oldContext[i]!));
  const attempt = (roomy: boolean): Serialized => {
    const { text, blocks, touched } = assemble(placed, previous, context, roomy);
    // Tanımlar aynıysa, değişen yerin komşuları dışındaki bloklar eskisi gibi okunur.
    const [from, to] = sameContext ? [Math.max(touched[0] - 1, 0), touched[1] + 1] : [0, blocks.length];
    const nearby = verify(text, blocks.slice(from, to + 1), from === 0, context);
    // Komşulara bakmak hızlı bir elemedir; çok büyük dosyalar dışında bütün dosya da geri okunur.
    const complete = (from === 0 && to >= blocks.length - 1) || text.length > MAX_FULL_CHECK;
    const faithful = nearby && (complete || readsAs(text, nodes, []));
    return { text, baseline: { source: text, eol: previous.eol, doc, blocks }, faithful };
  };
  const tight = attempt(false);
  if (tight.faithful) return tight;
  const roomy = attempt(true);
  return roomy.faithful ? roomy : tight;
}

/** Bütün dosyayı geri okumak 100 bin karakterde yaklaşık yarım saniye sürer. */
const MAX_FULL_CHECK = 100_000;

const same = (a: Node, b: Node) => a === b || a.eq(b);

/** Belgenin her yerinden kullanılabilen tanımlar; alıntı ya da liste içinde de durabilirler. */
function definitions(nodes: readonly Node[]): Node[] {
  const found: Node[] = [];
  const visit = (node: Node) => {
    if (node.type.name === 'rawBlock' && ['definition', 'footnote'].includes(node.attrs.kind)) found.push(node);
    else if (!node.isTextblock) node.children.forEach(visit);
  };
  nodes.forEach(visit);
  return found;
}

const FILLER = schema.nodes.paragraph!.create(null, schema.text('x'));

/** Yazılan parça geri okununca aynı bloklar çıkıyor mu? */
function verify(text: string, blocks: SourceBlock[], atStart: boolean, context: readonly Node[]): boolean {
  if (!blocks.length) return true;
  const nodes = blocks.map((b) => b.node);
  const end = blocks.at(-1)!.end;
  if (atStart) return readsAs(text.slice(0, end), nodes, context);
  // Dosya başında `---` başka anlama gelir; parça ortadaysa önüne bir paragraf konur.
  const lineStart = text.lastIndexOf('\n', blocks[0]!.start - 1) + 1;
  return readsAs(`x\n\n${text.slice(lineStart, end)}`, [FILLER, ...nodes], context);
}

// ---------------------------------------------------------------- eşleştirme

function place(nodes: Node[], { blocks, source }: Baseline): Placed[] {
  const slice = (i: number) => source.slice(blocks[i]!.start, blocks[i]!.end);
  const matches = match(blocks.map((b) => b.node), nodes);
  const byIdentity = new Map(blocks.map((b, i) => [b.node, i]));
  const placed: Placed[] = nodes.map((node, i) => {
    const old = matches[i]!;
    if (old !== null) return { node, old, from: old, source: slice(old) };
    // Yeri değişmiş blok da kendi yazımını korur.
    const moved = byIdentity.get(node);
    return { node, old: null, from: moved ?? null, source: moved === undefined ? null : slice(moved) };
  });
  // Eşleşmeyen aralıklarda yeni blok, en çok benzediği eski bloğun değişmiş halidir.
  for (let i = 0, start = 0; i < placed.length; i++) {
    if (placed[i]!.old !== null) {
      start = placed[i]!.old! + 1;
      continue;
    }
    let end = i;
    while (end < placed.length && placed[end]!.old === null) end++;
    const run = placed.slice(i, end);
    const before = blocks.slice(start, placed[end]?.old ?? blocks.length).map((b) => b.node);
    pairUp(before, run.map((p) => (p.source === null ? p.node : null))).forEach((hit, k) => {
      if (hit !== null) run[k]!.old = run[k]!.from = start + hit;
    });
    i = end - 1;
  }
  // Benzeri olmayan sıradaki yeni blok, sıradaki eski bloğun yerine geçmiştir.
  let nextOld = 0;
  for (let i = 0; i < placed.length; i++) {
    const item = placed[i]!;
    if (item.old === null) {
      const limit = placed.slice(i).find((p) => p.old !== null)?.old ?? blocks.length;
      if (nextOld < limit) item.old = nextOld;
      item.from ??= item.old;
    }
    if (item.old !== null) nextOld = item.old + 1;
  }
  return placed;
}

/** Her yeni blok için aynı kalan eski bloğun sırası ya da null; sıra korunur. */
function match(before: Node[], after: Node[]): (number | null)[] {
  const result: (number | null)[] = after.map(() => null);
  // Dokunulmamış bloklar editörde aynı nesne olarak kalır; büyük belgede bile hızlı bulunurlar.
  const index = new Map(before.map((node, i) => [node, i]));
  const anchors = increasing(after.map((node) => index.get(node) ?? null));
  let [old, now] = [0, 0];
  for (const [i, o] of [...anchors, [after.length, before.length] as const]) {
    matchRange(before.slice(old, o), after.slice(now, i)).forEach((hit, k) => {
      if (hit !== null) result[now + k] = old + hit;
    });
    if (i < after.length) result[i] = o;
    [old, now] = [o + 1, i + 1];
  }
  return result;
}

/** Artan en uzun altdizi: `[yeni sıra, eski sıra]` çiftleri. */
function increasing(values: (number | null)[]): [number, number][] {
  const tails: number[] = [];
  const parent: number[] = [];
  values.forEach((value, i) => {
    if (value === null) return;
    let [low, high] = [0, tails.length];
    while (low < high) {
      const mid = (low + high) >> 1;
      if (values[tails[mid]!]! < value) low = mid + 1;
      else high = mid;
    }
    parent[i] = low ? tails[low - 1]! : -1;
    tails[low] = i;
  });
  const out: [number, number][] = [];
  for (let i = tails.at(-1) ?? -1; i >= 0; i = parent[i]!) out.unshift([i, values[i]!]);
  return out;
}

const MAX_PAIRS = 2_500;

/** Sırayı bozmadan, toplam benzerliği en yüksek yapan eşleşme; `after` içindeki null atlanır. */
function pairUp(before: Node[], after: (Node | null)[]): (number | null)[] {
  const result: (number | null)[] = after.map(() => null);
  const [rows, cols] = [before.length, after.length];
  if (!rows || rows * cols > MAX_PAIRS) return result;
  const texts = before.map((node) => node.textContent);
  const score = before.map((node, r) => after.map((other) => (other?.type === node.type ? likeness(texts[r]!, other.textContent) : 0)));
  const best = Array.from({ length: rows + 1 }, () => new Float64Array(cols + 1));
  for (let r = rows - 1; r >= 0; r--) {
    for (let c = cols - 1; c >= 0; c--) {
      best[r]![c] = Math.max(best[r + 1]![c]!, best[r]![c + 1]!, best[r + 1]![c + 1]! + score[r]![c]!);
    }
  }
  for (let r = 0, c = 0; r < rows && c < cols; ) {
    if (best[r]![c] === best[r + 1]![c]) r++;
    else if (best[r]![c] === best[r]![c + 1]) c++;
    else result[c++] = r++;
  }
  return result;
}

/** Baştan ve sondan aynı kalan metnin oranı; hiç benzemese de aynı türden olmak küçük bir yakınlıktır. */
function likeness(a: string, b: string): number {
  const shorter = Math.min(a.length, b.length);
  let start = 0;
  while (start < shorter && a[start] === b[start]) start++;
  let end = 0;
  while (end < shorter - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  return 0.1 + (start + end) / Math.max(a.length, b.length, 1);
}

const MAX_CELLS = 1_000_000;

/** Kısa bir aralıkta içerik eşitliğine göre en uzun ortak altdizi. */
function matchRange(before: Node[], after: Node[]): (number | null)[] {
  const result: (number | null)[] = after.map(() => null);
  const [rows, cols] = [before.length, after.length];
  if (!rows || !cols || rows * cols > MAX_CELLS) return result;
  const width = cols + 1;
  const lengths = new Uint32Array((rows + 1) * width);
  for (let r = rows - 1; r >= 0; r--) {
    for (let c = cols - 1; c >= 0; c--) {
      lengths[r * width + c] = same(before[r]!, after[c]!)
        ? lengths[(r + 1) * width + c + 1]! + 1
        : Math.max(lengths[(r + 1) * width + c]!, lengths[r * width + c + 1]!);
    }
  }
  for (let r = 0, c = 0; r < rows && c < cols; ) {
    if (same(before[r]!, after[c]!)) result[c++] = r++;
    else if (lengths[(r + 1) * width + c]! >= lengths[r * width + c + 1]!) r++;
    else c++;
  }
  return result;
}

// ---------------------------------------------------------------- birleştirme

function assemble(
  placed: Placed[],
  { source, eol, blocks: old }: Baseline,
  context: readonly Node[],
  roomy: boolean,
): { text: string; blocks: SourceBlock[]; touched: [number, number] } {
  const blank = eol + eol;
  let text = '';
  const blocks: SourceBlock[] = [];
  const touched: [number, number] = [placed.length, -1];
  const touch = (i: number) => {
    touched[0] = Math.min(touched[0], i);
    touched[1] = Math.max(touched[1], i);
  };

  placed.forEach((item, i) => {
    const previous = placed[i - 1];
    // Girinti liste ve kodda anlamlıdır: blok nereye giderse kendi girintisiyle gider.
    const own = item.from === null ? '' : indentation(source, old[item.from]!);
    let gap = own;
    let untouchedGap = false;
    if (!previous) {
      if (item.old === 0) gap = source.slice(0, old[0]!.start);
      else touch(i);
    } else {
      untouchedGap = previous.old !== null && item.old === previous.old + 1;
      gap = untouchedGap ? source.slice(old[previous.old!]!.end, old[item.old!]!.start) : blank + own;
      const kept = [previous, item].every((p) => p.source !== null || (!roomy && p.node.type === old[p.old!]?.node.type));
      if (untouchedGap && !kept && !/\n[ \t]*\r?\n/.test(gap)) gap = blank + own;
    }

    const joined = untouchedGap && previous!.source !== null && item.source !== null;
    // Listenin arkasına yeni düşen girintili blok, listenin son maddesine katılırdı.
    const swallowed =
      previous !== undefined && !joined && previous.node.type.name in MARKERS && item.from !== null &&
      /^[ \t]/.test(own + source.slice(old[item.from]!.start, old[item.from]!.end));
    const neighbours = [
      previous && !joined ? blocks.at(-1)!.node : undefined,
      placed[i + 1]?.source != null ? placed[i + 1]!.node : undefined,
    ];
    const node = distinctList(item, neighbours);
    const open = i < placed.length - 1 && item.from !== null && runsOn(old[item.from]!, source);
    let written = node === item.node && !swallowed && !open ? item.source : null;
    if (written === null) {
      const replaced = item.from === null ? undefined : old[item.from];
      const indent = /[ \t]*$/.exec(gap)![0];
      written = replaced && node === item.node && !swallowed && !open ? patched(replaced, node, source, indent, context) : null;
      if (written === null) {
        written = toEol(blockToMarkdown(node, context), eol);
        // Eski girinti eski yazıma aitti; yeni metinde kodu ya da listeyi bozar.
        gap = gap.slice(0, gap.length - indent.length);
      }
      touch(i);
    }
    if (previous && !untouchedGap) touch(i);

    text += gap;
    blocks.push({ node, start: text.length, end: text.length + written.length });
    text += written;
  });

  if (placed.length) {
    const last = placed.at(-1)!;
    const wasLast = last.old !== null && last.old === old.length - 1;
    if (wasLast) text += source.slice(old.at(-1)!.end);
    else {
      if (source === '' || source.endsWith('\n')) text += eol;
      touch(placed.length - 1);
    }
  }
  if (placed[0]?.node.attrs.kind !== 'yaml' && opensFrontMatter(text)) {
    // Araya giren boş satırla çizgi, çizgi olarak kalır.
    text = eol + text;
    for (const block of blocks) {
      block.start += eol.length;
      block.end += eol.length;
    }
    touch(0);
  }
  // Dayanak, işareti değiştirilmiş kopyaları değil belgedeki blokların kendisini tutar.
  return { text, blocks: blocks.map((block, i) => ({ ...block, node: placed[i]!.node })), touched };
}

/** Bloğun, kaynakta satır başındaki boşluğu. */
function indentation(source: string, { start }: SourceBlock): string {
  const before = source.slice(source.lastIndexOf('\n', start - 1) + 1, start);
  return /^[ \t]*$/.test(before) ? before : '';
}

/** Sonu kapatılmamış kod bloğu mu? Dosyanın sonuna kadar sürer; arkasına gelen her şeyi de içine alır. */
function runsOn({ node, start, end }: SourceBlock, source: string): boolean {
  const last = source.slice(end).trim() === '';
  return last && node.type.name === 'codeBlock' && !readsAs(`${source.slice(start, end)}\n\nx`, [node, FILLER], []);
}

/** Eski bloğun kaynağında yapılan en küçük değişiklik; doğrulanamazsa null. */
function patched(old: SourceBlock, node: Node, source: string, indent: string, context: readonly Node[]): string | null {
  if (old.node.type !== node.type) return null;
  const candidates = patchCandidates(old.node, node, source.slice(old.start, old.end));
  return candidates.find((text) => readsAs(indent + text, [node], context)) ?? null;
}

const MARKERS: Record<string, [attribute: string, values: string[]]> = {
  bulletList: ['marker', ['-', '*', '+']],
  orderedList: ['delimiter', ['.', ')']],
};

/** Yan yana aynı işaretli iki liste markdown'da tek listedir; gerekirse bu listenin işaretini değiştirir. */
function distinctList({ node, source }: Placed, neighbours: (Node | undefined)[]): Node {
  const entry = MARKERS[node.type.name];
  if (!entry) return node;
  const [attribute, values] = entry;
  // Yazımı kaynaktan gelen liste, yalnızca öncekiyle çakışıyorsa yeniden yazılır.
  const relevant = source === null ? neighbours : neighbours.slice(0, 1);
  const taken = relevant.filter((n) => n?.type === node.type).map((n) => n!.attrs[attribute]);
  if (!taken.includes(node.attrs[attribute])) return node;
  const free = values.find((v) => !taken.includes(v));
  return free ? node.type.create({ ...node.attrs, [attribute]: free }, node.content) : node;
}

const toEol = (text: string, eol: string) => (eol === '\n' ? text : text.replaceAll('\n', eol));
