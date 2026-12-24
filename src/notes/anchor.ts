import type { Place } from './notes.ts';

const CONTEXT = 24;

/**
 * Belgenin metni, boşluklar atılmış olarak. Okuma ve düzenleme ekranlarının satır sonları ve
 * girintileri farklıdır; boşluk sayılmayınca aynı harf ikisinde de aynı komşularla bulunur.
 */
export class TextMap {
  readonly text: string;
  private readonly nodes: Text[] = [];
  /** Her düğümün ilk harfinin sırası. */
  private readonly starts: number[] = [];

  /** `skip`: metni belgeye ait olmayan öğelerin seçicisi (düğme, etiket). */
  constructor(root: Element, skip: string) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, (node) => {
      if (node instanceof Element) return node.matches(skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
      return /\S/.test((node as Text).data) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    });
    let text = '';
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      this.nodes.push(node);
      this.starts.push(text.length);
      text += solid(node.data);
    }
    this.text = text;
  }

  /** Seçimin ilk harfi ve son harfinden sonrası. */
  span(range: Range): [from: number, to: number] | null {
    let [from, to] = [Infinity, -1];
    this.nodes.forEach((node, i) => {
      if (!range.intersectsNode(node)) return;
      const count = (offset: number) => solid(node.data.slice(0, offset)).length;
      const start = node === range.startContainer ? count(range.startOffset) : 0;
      const end = count(node === range.endContainer ? range.endOffset : node.length);
      if (end <= start) return;
      from = Math.min(from, this.starts[i]! + start);
      to = Math.max(to, this.starts[i]! + end);
    });
    return to > from ? [from, to] : null;
  }

  range(from: number, to: number): Range | null {
    if (from < 0 || to <= from || to > this.text.length) return null;
    const [first, last] = [this.locate(from), this.locate(to - 1)];
    const range = document.createRange();
    range.setStart(first.node, first.offset);
    range.setEnd(last.node, last.offset + 1);
    return range;
  }

  /** Harfin içinde olduğu düğümün ilk harfi; `node` belgenin metni değilse null. */
  startOf(node: Node): number | null {
    const i = this.nodes.indexOf(node as Text);
    return i < 0 ? null : this.starts[i]!;
  }

  /** Noktaya en yakın metin parçasının ilk harfi. */
  nearest(x: number, y: number): number | null {
    let [best, found] = [Infinity, null as number | null];
    this.nodes.forEach((node, i) => {
      const box = node.parentElement!.getBoundingClientRect();
      if (!box.width && !box.height) return;
      const d = Math.hypot(Math.max(box.left - x, 0, x - box.right), Math.max(box.top - y, 0, y - box.bottom));
      if (d < best) [best, found] = [d, this.starts[i]!];
    });
    return found;
  }

  place(index: number): Place {
    return [index, this.text.slice(Math.max(0, index - CONTEXT), index), this.text.slice(index, index + CONTEXT)];
  }

  /** Belge değişmiş olsa da yeri bulur; önce iki yanı da tutan, sonra tek yanı tutan en yakın yer. */
  find([index, before, after]: Place): number | null {
    if (this.text.startsWith(before + after, index - before.length)) return index;
    for (const size of [CONTEXT, 12, 6]) {
      const [left, right] = [before.slice(-size), after.slice(0, size)];
      const at = this.closest(left + right, index - left.length);
      if (at !== null) return at + left.length;
    }
    for (const size of [CONTEXT, 12]) {
      const [left, right] = [before.slice(-size), after.slice(0, size)];
      const ahead = right.length >= 8 ? this.closest(right, index) : null;
      if (ahead !== null) return ahead;
      const behind = left.length >= 8 ? this.closest(left, index - left.length) : null;
      if (behind !== null) return behind + left.length;
    }
    return null;
  }

  private closest(needle: string, target: number): number | null {
    if (!needle) return null;
    const behind = this.text.lastIndexOf(needle, Math.max(0, target));
    const ahead = this.text.indexOf(needle, Math.max(0, target));
    if (behind < 0 || ahead < 0) return behind < 0 && ahead < 0 ? null : Math.max(behind, ahead);
    return target - behind <= ahead - target ? behind : ahead;
  }

  private locate(index: number): { node: Text; offset: number } {
    let [low, high] = [0, this.starts.length - 1];
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.starts[middle]! <= index) low = middle;
      else high = middle - 1;
    }
    const node = this.nodes[low]!;
    let left = index - this.starts[low]!;
    let offset = 0;
    while (left > 0 || /\s/.test(node.data[offset]!)) {
      if (!/\s/.test(node.data[offset]!)) left--;
      offset++;
    }
    return { node, offset };
  }
}

const solid = (text: string) => text.replace(/\s+/g, '');
