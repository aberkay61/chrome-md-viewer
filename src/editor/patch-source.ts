import type { Node } from 'prosemirror-model';

/** Bir metin bloğundaki değişiklik ve onu kaynakta bulmaya yarayan komşu metin. */
interface TextEdit {
  before: string;
  removed: string;
  inserted: string;
  after: string;
  /** Eski metnin, değişikliğe kadar olan kısmı; aynı metin çok geçiyorsa kaçıncısı olduğu buradan bulunur. */
  preceding: string;
}

const ATOM = '\uFFFC';
const MAX_CANDIDATES = 20;
/** Bir değişikliğin yeri bulunamazsa öncekilerin bütün yerleşimleri denenmesin diye toplam adım sınırı. */
const MAX_STEPS = 200;
/** Önce geniş, sonra dar komşuluk. Bir yanda `\|` ya da `**` varsa yalnızca öbür yana bakmak yeter. */
const CONTEXTS = [[24, 24], [6, 6], [2, 2], [0, 12], [12, 0], [0, 3], [3, 0], [0, 1], [1, 0], [0, 0]] as const;

/**
 * Yalnızca metni değişmiş bir bloğu yeniden yazmak yerine, aynı değişikliği kaynak metinde yapmayı
 * dener: tablonun hizası, listenin girintisi ve diğer yazım tercihleri böylece hiç bozulmaz.
 * Adaylar tahmindir; çağıran, geri okuyup doğrulamalıdır.
 */
export function patchCandidates(before: Node, after: Node, source: string): string[] {
  const edits = textEdits(before, after);
  if (!edits?.length) return [];
  const attempt: Attempt = { found: new Set(), steps: 0 };
  search(source, 0, edits, attempt);
  return [...attempt.found];
}

interface Attempt {
  found: Set<string>;
  steps: number;
}

const exhausted = ({ found, steps }: Attempt) => found.size >= MAX_CANDIDATES || steps >= MAX_STEPS;

function search(source: string, from: number, edits: TextEdit[], attempt: Attempt): void {
  attempt.steps++;
  const [edit, ...rest] = edits;
  if (!edit) {
    attempt.found.add(source);
    return;
  }
  const tried = new Set<number>();
  for (const [left, right] of CONTEXTS) {
    const before = left ? edit.before.slice(-left) : '';
    const needle = before + edit.removed + edit.after.slice(0, right);
    if (!needle) continue;
    const expected = occurrences(edit.preceding + edit.removed, needle).length;
    const places = occurrences(source, needle)
      .map((at, i) => ({ at, distance: Math.abs(i - expected) }))
      .filter(({ at }) => at >= from)
      .sort((a, b) => a.distance - b.distance);
    for (const { at } of places) {
      if (exhausted(attempt)) return;
      const start = at + before.length;
      if (tried.has(start)) continue;
      tried.add(start);
      const patched = source.slice(0, start) + edit.inserted + source.slice(start + edit.removed.length);
      search(patched, start + edit.inserted.length, rest, attempt);
    }
  }
}

function occurrences(text: string, needle: string): number[] {
  const places: number[] = [];
  for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + 1)) places.push(at);
  return places;
}

/** Değişen metinler; madde eklenmesi ya da biçim değişikliği gibi metinle anlatılamayan bir şey varsa null. */
function textEdits(before: Node, after: Node): TextEdit[] | null {
  const [old, now] = [textblocks(before), textblocks(after)];
  if (old.length !== now.length) return null;
  const edits: TextEdit[] = [];
  let passed = '';
  for (const [i, block] of old.entries()) {
    if (block !== now[i] && !block.eq(now[i]!)) {
      const edit = textEdit(block, now[i]!);
      if (edit === null) return null;
      edits.push({ ...edit, preceding: passed + edit.preceding });
    }
    passed += `${plain(block)}\n`;
  }
  return edits;
}

function textblocks(node: Node): Node[] {
  if (node.isTextblock) return [node];
  return node.children.flatMap(textblocks);
}

function textEdit(before: Node, after: Node): TextEdit | null {
  const [old, now] = [plain(before), plain(after)];
  const limit = Math.min(old.length, now.length);
  let start = 0;
  while (start < limit && old[start] === now[start]) start++;
  let tail = 0;
  while (tail < limit - start && old.at(-1 - tail) === now.at(-1 - tail)) tail++;
  const end = old.length - tail;
  const [removed, inserted] = [old.slice(start, end), now.slice(start, now.length - tail)];
  if (removed === inserted || /[\n\uFFFC]/.test(removed + inserted)) return null;
  const [from, to] = runAround(before, start, end);
  return {
    preceding: old.slice(0, start),
    before: old.slice(from, start).replace(/^[^]*[\n\uFFFC]/, ''),
    removed,
    inserted,
    after: old.slice(end, Math.max(end, to)).replace(/[\n\uFFFC][^]*$/, ''),
  };
}

const plain = (block: Node) =>
  block.children.map((n) => (n.isText ? n.text! : n.type.name === 'softBreak' ? '\n' : ATOM)).join('');

/** Değişikliğin içinde kaldığı, tek biçimli metin parçasının sınırları; ötesinde kaynakta `**` gibi işaretler vardır. */
function runAround(block: Node, start: number, end: number): [number, number] {
  let from = 0;
  for (const child of block.children) {
    const to = from + child.nodeSize;
    if (start <= to && end <= to && start >= from) return [from, to];
    from = to;
  }
  return [start, end];
}
