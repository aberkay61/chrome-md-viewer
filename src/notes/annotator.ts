import { TextMap } from './anchor.ts';
import { constrain, round, simplify, toPath, touches } from './ink.ts';
import { type Color, COLORS, type Highlight as Mark, type Ink, isColor, type Note } from './notes.ts';

/** Çizginin yeri dışındaki her şeyi. */
type Pen = Omit<Ink, 'at' | 'points'>;
export type Tool = { kind: 'highlight'; color: Color } | Pen | { kind: 'eraser' };

/** Çizimin kimliği, belge düzenlenip yeri tazelense de aynı kalır. */
interface Item {
  id: number;
  note: Note;
}
type Items = readonly Item[];

export interface Annotator {
  /** Belgenin üstünde duran, çizgileri taşıyan katman. */
  layer: SVGSVGElement;
  /** Çizimleri bu öğenin metnine yerleştirir; geri alma geçmişi sıfırlanır. */
  attach(root: HTMLElement): void;
  /** Metin değişti: çizimler yeni yerlerine taşınır. */
  refresh(): void;
  notes(): Note[];
  /** Aynı çizimler için aynı metin; kaydedilmemiş çizim olup olmadığı bununla anlaşılır. */
  version(): string;
  snapshot(): Items;
  restore(items: Items): void;
  /** Dosyanın yeni halindeki çizimlere geçer; ardından `attach` çağrılmalıdır. */
  load(notes: readonly Note[]): void;
  tool(): Tool | null;
  setTool(tool: Tool | null): void;
  /** Seçili metni boyar; seçim yoksa false. */
  highlightSelection(color: Color): boolean;
  undo(): void;
  redo(): void;
  canUndo(): boolean;
  canRedo(): boolean;
}

const NS = 'http://www.w3.org/2000/svg';
/** Metni belgeye ait olmayan ya da okuma ve düzenlemede farklı görünen öğeler. */
const SKIP = '.mdv-copy, .mdv-code-note, .mdv-math, .mdv-raw, .mdv-chip, .sr-only, script, style';
const BASE_FONT = 15;
/** Şekil aracıyla bundan kısa sürükleme, yanlışlıkla tıklamadır. */
const MIN_SHAPE = 4;

/** `host`: katmanın içinde durduğu, konumu `relative` olan öğe. `onChange` kullanıcı bir şey çizince ya da silince çağrılır. */
export function createAnnotator(host: HTMLElement, initial: readonly Note[], onChange: () => void): Annotator {
  let nextId = 0;
  const item = (note: Note): Item => ({ id: nextId++, note });
  let items: Items = initial.map(item);
  let past: Items[] = [];
  let future: Items[] = [];
  let tool: Tool | null = null;
  let root: HTMLElement | null = null;
  let map: TextMap | null = null;
  /** Vurguların metindeki yeri; bulunamayan burada yoktur. */
  let spans = new Map<number, [from: number, to: number]>();
  let paths = new Map<number, SVGPathElement>();

  const layer = document.createElementNS(NS, 'svg');
  layer.classList.add('mdv-ink');
  layer.setAttribute('aria-hidden', 'true');

  // ---------------------------------------------------------------- yerleştirme

  /** Katmanın içindeki konum. */
  const local = (x: number, y: number) => {
    const box = layer.getBoundingClientRect();
    return [x - box.left, y - box.top] as const;
  };
  const scale = () => parseFloat(getComputedStyle(document.documentElement).fontSize) / BASE_FONT;

  /** Harfin sol üst köşesi; kapalı bir bölümdeyse null. */
  function corner(index: number): readonly [number, number] | null {
    const box = map!.range(index, index + 1)?.getClientRects()[0];
    return box ? local(box.left, box.top) : null;
  }

  function origin({ at }: Ink): readonly [number, number] | null {
    if (!at) return [0, 0];
    const index = map!.find(at);
    return index === null ? null : corner(index);
  }

  function pathFor({ color, width, opacity, fill }: Pen, size = 1): SVGPathElement {
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('stroke-width', String(width * size));
    if (opacity !== undefined) path.setAttribute('opacity', String(opacity));
    if (fill) path.dataset.fill = '';
    if (isColor(color)) path.dataset.color = color;
    else path.style.setProperty('--swatch', color);
    return path;
  }

  /** Bütün çizimleri baştan kurar. */
  function render(): void {
    if (!map) return;
    spans = new Map();
    paths = new Map();
    for (const { id, note } of items) {
      if (note.kind === 'highlight') {
        const [from, to] = [map.find(note.from), map.find(note.to)];
        const length = note.to[0] - note.from[0];
        if (from !== null && to !== null && to > from && to - from <= length * 4 + 200) spans.set(id, [from, to]);
      } else {
        const path = pathFor(note);
        path.setAttribute('d', toPath(note.points, note.shape, note.width));
        paths.set(id, path);
      }
    }
    layer.replaceChildren(...paths.values());
    paint();
    position();
  }

  /** Boyalar tarayıcının vurgu katmanındadır; belgenin öğelerine dokunulmaz, metin kayınca kendileri kayar. */
  function paint(): void {
    for (const color of COLORS) {
      const ranges = items.flatMap(({ id, note }) => {
        const span = note.kind === 'highlight' && note.color === color ? spans.get(id) : undefined;
        return span ? [map!.range(...span)!] : [];
      });
      if (ranges.length) CSS.highlights.set(`mdv-${color}`, new Highlight(...ranges));
      else CSS.highlights.delete(`mdv-${color}`);
    }
  }

  function position(): void {
    if (!map) return;
    const size = scale();
    // Önce hepsi ölçülür, sonra yazılır; sırayla yapılsa her çizgi sayfayı yeniden yerleştirirdi.
    const places = items.map(({ id, note }) => [paths.get(id), note.kind === 'ink' ? origin(note) : null] as const);
    for (const [path, at] of places) {
      if (!path) continue;
      path.style.display = at ? '' : 'none';
      if (at) path.setAttribute('transform', `translate(${round(at[0])} ${round(at[1])}) scale(${size})`);
    }
  }

  let queued = false;
  function queuePosition(): void {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      position();
    });
  }
  const resized = new ResizeObserver(queuePosition);
  host.addEventListener('scroll', queuePosition, { capture: true, passive: true });
  host.addEventListener('toggle', queuePosition, true);
  // Kâğıdın genişliği ve yazı boyu farklıdır; çizgiler baskı düzeni kurulurken hemen yeniden yerleşir.
  matchMedia('print').addEventListener('change', position);

  // ---------------------------------------------------------------- değişiklik

  function commit(next: Items, before: Items = items): void {
    past.push(before);
    future = [];
    items = next;
    render();
    onChange();
  }

  function travel(from: Items[], to: Items[]): void {
    const target = from.pop();
    if (!target) return;
    to.push(items);
    items = target;
    render();
    onChange();
  }

  function highlightSelection(color: Color): boolean {
    const selection = getSelection();
    if (!map || !root || !selection?.rangeCount || selection.isCollapsed) return false;
    const range = selection.getRangeAt(0);
    const span = range.intersectsNode(root) ? map.span(range) : null;
    if (!span) return false;
    selection.removeAllRanges();
    let [from, to] = span;
    const rest: Item[] = [];
    const mark = (a: number, b: number, c: Color) => item({ kind: 'highlight', color: c, from: map!.place(a), to: map!.place(b) });
    for (const old of items) {
      const at = spans.get(old.id);
      if (old.note.kind !== 'highlight' || !at || at[1] < from || at[0] > to) {
        rest.push(old);
      } else if (old.note.color === color) {
        // Aynı renk birleşir, başka renk yeni boyanın altında kalan kısmını kaybeder.
        [from, to] = [Math.min(from, at[0]), Math.max(to, at[1])];
      } else {
        if (at[0] >= from && at[1] <= to) continue;
        if (at[0] >= to || at[1] <= from) rest.push(old);
        else {
          if (at[0] < from) rest.push(mark(at[0], from, old.note.color));
          if (at[1] > to) rest.push(mark(to, at[1], old.note.color));
        }
      }
    }
    commit([...rest, mark(from, to, color)]);
    return true;
  }

  // ---------------------------------------------------------------- kalem ve silgi

  let stroke: { points: number[]; path: SVGPathElement } | null = null;
  let erasing: { before: Items; last: [number, number] } | null = null;

  layer.addEventListener('pointerdown', (event) => {
    if (!tool || event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    layer.setPointerCapture(event.pointerId);
    const [x, y] = local(event.clientX, event.clientY);
    if (tool.kind === 'eraser') {
      erasing = { before: items, last: [x, y] };
      eraseAt(x, y);
    } else if (tool.kind === 'ink') {
      const start = [round(x), round(y)];
      stroke = { points: tool.shape ? [...start, ...start] : start, path: pathFor(tool, scale()) };
      trace(tool);
      layer.append(stroke.path);
    }
  });

  /** Sürmekte olan çizgiyi ekrana işler. */
  function trace({ shape, width }: Pen): void {
    stroke!.path.setAttribute('d', toPath(stroke!.points, shape, width * scale()));
  }

  layer.addEventListener('pointermove', (event) => {
    if (!stroke && !erasing) return;
    if (stroke && tool?.kind === 'ink' && tool.shape) {
      const [x, y] = local(event.clientX, event.clientY);
      const points = [...stroke.points.slice(0, 2), round(x), round(y)];
      stroke.points = event.shiftKey ? constrain(tool.shape, points) : points;
      trace(tool);
      return;
    }
    const events = event.getCoalescedEvents();
    for (const { clientX, clientY } of events.length ? events : [event]) {
      const [x, y] = local(clientX, clientY);
      if (stroke) {
        const [px, py] = stroke.points.slice(-2) as [number, number];
        if (Math.hypot(x - px, y - py) >= 1) stroke.points.push(round(x), round(y));
      } else if (erasing) {
        // Hızlı harekette aradaki çizgiler atlanmasın.
        const [ax, ay] = erasing.last;
        const steps = Math.ceil(Math.hypot(x - ax, y - ay) / 6);
        for (let i = 1; i <= steps; i++) eraseAt(ax + ((x - ax) * i) / steps, ay + ((y - ay) * i) / steps);
        erasing.last = [x, y];
      }
    }
    if (stroke && tool?.kind === 'ink') trace(tool);
  });

  layer.addEventListener('pointerup', () => {
    if (stroke && tool?.kind === 'ink') {
      const { points, path } = stroke;
      stroke = null;
      const [x, y, toX, toY] = points as [number, number, number, number];
      if (tool.shape && Math.hypot(toX - x, toY - y) < MIN_SHAPE) path.remove();
      else commit([...items, item(anchored(points, tool))]);
    }
    finishErasing();
  });
  layer.addEventListener('pointercancel', () => {
    stroke?.path.remove();
    stroke = null;
    finishErasing();
  });

  function finishErasing(): void {
    const before = erasing?.before;
    erasing = null;
    if (before && before.length !== items.length) commit(items, before);
  }

  function eraseAt(x: number, y: number): void {
    const box = layer.getBoundingClientRect();
    const size = scale();
    const hit = ({ id, note }: Item) => {
      if (note.kind === 'ink') {
        const at = paths.get(id)?.style.display === 'none' ? null : origin(note);
        return at !== null && touches(note, (x - at[0]) / size, (y - at[1]) / size, 6);
      }
      const span = spans.get(id);
      const inside = (r: DOMRect) => x >= r.left - box.left && x <= r.right - box.left && y >= r.top - box.top && y <= r.bottom - box.top;
      return span !== undefined && [...map!.range(...span)!.getClientRects()].some(inside);
    };
    const left = items.filter((i) => !hit(i));
    if (left.length === items.length) return;
    items = left;
    render();
  }

  /** Çizgiyi, ortasına en yakın harfe bağlar. */
  function anchored(points: number[], pen: Pen): Ink {
    const [xs, ys] = [0, 1].map((axis) => points.filter((_, i) => i % 2 === axis)) as [number[], number[]];
    const middle = (values: number[]) => (values.reduce((a, b) => Math.min(a, b)) + values.reduce((a, b) => Math.max(a, b))) / 2;
    const box = layer.getBoundingClientRect();
    const index = letterAt(box.left + middle(xs), box.top + middle(ys));
    const at = index === null ? null : corner(index);
    const size = scale();
    const [ox, oy] = at ?? [0, 0];
    const relative = simplify(points.map((value, i) => round((value - (i % 2 ? oy : ox)) / size)));
    return { ...pen, at: at ? map!.place(index!) : null, points: relative };
  }

  function letterAt(x: number, y: number): number | null {
    layer.style.pointerEvents = 'none';
    const caret = document.caretRangeFromPoint(x, y);
    layer.style.pointerEvents = '';
    const start = caret && root!.contains(caret.startContainer) ? map!.startOf(caret.startContainer) : null;
    if (caret === null || start === null) return map!.nearest(x, y);
    const text = (caret.startContainer as Text).data;
    const count = (s: string) => s.replace(/\s+/g, '').length;
    return start + Math.min(count(text.slice(0, caret.startOffset)), count(text) - 1);
  }

  let painting: ReturnType<typeof setTimeout> | undefined;
  // Hemen ardından başlayan yeni sürükleme, öncekinin gecikmiş boyamasıyla yarıda kesilmesin.
  document.addEventListener('pointerdown', () => clearTimeout(painting), true);
  document.addEventListener('pointerup', (event) => {
    // Düğmeye basınca bu dinleyici değil, düğmenin kendisi boyar.
    if (tool?.kind !== 'highlight' || !(event.target instanceof Node) || !host.contains(event.target)) return;
    const { color } = tool;
    painting = setTimeout(() => highlightSelection(color));
  });
  host.addEventListener(
    'click',
    (event) => {
      // Bağlantının üzerinden geçerek boyarken sayfa değişmesin.
      if (tool && (event.target as Element).closest('a')) event.preventDefault();
    },
    true,
  );

  return {
    layer,
    attach(next) {
      root = next;
      map = new TextMap(root, SKIP);
      past = [];
      future = [];
      resized.disconnect();
      resized.observe(root);
      render();
    },
    refresh() {
      if (!root || !map) return;
      const next = new TextMap(root, SKIP);
      if (next.text !== map.text) {
        map = next;
        render();
        items = items.map(({ id, note }) => ({ id, note: refreshed(id, note) }));
      } else {
        // Metin aynı ama öğeler yenilenmiş olabilir.
        map = next;
        render();
      }
    },
    notes: () => items.map(({ note }) => note),
    version: () => items.map(({ id }) => id).join(),
    snapshot: () => items,
    restore(before) {
      items = before;
    },
    load(notes) {
      items = notes.map(item);
    },
    tool: () => tool,
    setTool(next) {
      tool = next;
      if (next) host.dataset.tool = next.kind;
      else delete host.dataset.tool;
      onChange();
    },
    highlightSelection,
    undo: () => travel(past, future),
    redo: () => travel(future, past),
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
  };

  /** Yeri bulunan çizimin komşu harflerini tazeler; bulunamayan olduğu gibi kalır. */
  function refreshed(id: number, note: Note): Note {
    if (note.kind === 'ink') {
      const index = note.at && map!.find(note.at);
      return index === null ? note : { ...note, at: map!.place(index) };
    }
    const span = spans.get(id);
    return span ? ({ ...note, from: map!.place(span[0]), to: map!.place(span[1]) } satisfies Mark) : note;
  }
}
