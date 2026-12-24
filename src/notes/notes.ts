import { strings } from '../shared/strings.ts';

/** Metindeki bir yer: boşluklar sayılmadan harf sırası, önündeki ve arkasındaki birkaç harf. */
export type Place = [index: number, before: string, after: string];

export const COLORS = ['ink', 'red', 'orange', 'yellow', 'green', 'blue', 'pink'] as const;
export type Color = (typeof COLORS)[number];

/** Çizginin rengi: listeden biri (temaya uyar) ya da kullanıcının seçtiği sabit renk. */
export type InkColor = Color | `#${string}`;

export const SHAPES = ['line', 'arrow', 'rect', 'ellipse'] as const;
export type Shape = (typeof SHAPES)[number];

export interface Highlight {
  kind: 'highlight';
  color: Color;
  from: Place;
  to: Place;
}

export interface Ink {
  kind: 'ink';
  color: InkColor;
  width: number;
  /** Yazılmamışsa 1. */
  opacity?: number;
  /** Yazılmamışsa serbest çizgi. Şeklin iki noktası vardır: sürüklemenin başı ve sonu. */
  shape?: Shape;
  /** Dikdörtgenin ya da elipsin içi dolu. */
  fill?: true;
  /** Çizginin tutunduğu harf; belgede hiç metin yoksa null. */
  at: Place | null;
  /** O harfin sol üst köşesine göre x, y, x, y… */
  points: number[];
}

export type Note = Highlight | Ink;

const HEADER = `<!-- mdv-notes: ${strings.notesHeader}`;
const BLOCK = /(?:\r?\n)?<!-- mdv-notes[^\n]*\n([^]*?)\r?\n-->[ \t]*(?:\r?\n|$)/g;

/** Dosyayı belgeye ve sonundaki çizimlere ayırır. Tanınmayan veri belgenin parçası olarak kalır. */
export function splitNotes(text: string): { body: string; notes: Note[] } {
  const block = [...text.matchAll(BLOCK)].at(-1);
  const notes = block?.[1]!.split(/\r?\n/).map(parseNote);
  if (!block || !notes!.every((note) => note !== null)) return { body: text, notes: [] };
  return { body: text.slice(0, block.index) + text.slice(block.index + block[0].length), notes: notes as Note[] };
}

export function joinNotes(body: string, notes: readonly Note[], eol: string): string {
  if (!notes.length) return body;
  const gap = body === '' ? '' : body.endsWith('\n') ? eol : eol + eol;
  // `>` kaçışlı yazılır; yoksa metindeki `-->` yorumu erken kapatırdı.
  const lines = notes.map((note) => JSON.stringify(note).replaceAll('>', '\\u003e'));
  return body + gap + [HEADER, ...lines, '-->', ''].join(eol);
}

function parseNote(line: string): Note | null {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null) return null;
  const { color } = data;
  if (data.kind === 'highlight') {
    const { from, to } = data;
    return isColor(color) && isPlace(from) && isPlace(to) ? { kind: 'highlight', color, from, to } : null;
  }
  if (data.kind === 'ink') {
    const { at, width, points, opacity, shape, fill } = data;
    if (!isInkColor(color) || !(at === null || isPlace(at)) || !isNumber(width, 1, 40) || !Array.isArray(points)) return null;
    if (points.length < 2 || points.length % 2 || !points.every((n) => isNumber(n, -100_000, 100_000))) return null;
    if (opacity !== undefined && !isNumber(opacity, 0.05, 1)) return null;
    if (shape !== undefined && !(isShape(shape) && points.length === 4)) return null;
    return {
      ...{ kind: 'ink', color, width, at, points },
      ...(opacity === undefined ? {} : { opacity }),
      ...(shape === undefined ? {} : { shape }),
      ...(fill === true ? { fill } : {}),
    };
  }
  return null;
}

export const isColor = (value: unknown): value is Color => COLORS.includes(value as Color);
export const isCustom = (value: unknown): value is `#${string}` => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
export const isInkColor = (value: unknown): value is InkColor => isColor(value) || isCustom(value);
export const isShape = (value: unknown): value is Shape => SHAPES.includes(value as Shape);

export const isNumber = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && value >= min && value <= max;

const isPlace = (value: unknown): value is Place =>
  Array.isArray(value) && value.length === 3 && isNumber(value[0], 0, 1e9) && Number.isInteger(value[0]) &&
  value.slice(1).every((s) => typeof s === 'string' && s.length <= 100);
