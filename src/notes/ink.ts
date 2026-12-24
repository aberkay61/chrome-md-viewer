import type { Ink, Shape } from './notes.ts';

/** Noktalar düz dizidir: x, y, x, y… Şeklin iki noktası vardır: sürüklemenin başı ve sonu. */

const TOLERANCE = 0.5;
/** Sadeleştirme bu kadar noktalık parçalarda yapılır; uzun bir karalama yoksa tarayıcıyı kilitler. */
const CHUNK = 128;

/** Görünüşü değiştirmeyen noktaları atar (Ramer–Douglas–Peucker). */
export function simplify(points: number[]): number[] {
  const count = points.length / 2;
  if (count < 3) return points;
  const keep = new Uint8Array(count);
  const ranges: [number, number][] = [];
  for (let first = 0; first < count - 1; first += CHUNK) ranges.push([first, Math.min(first + CHUNK, count - 1)]);
  for (const [first, last] of ranges) keep[first] = keep[last] = 1;
  for (let range = ranges.pop(); range; range = ranges.pop()) {
    const [first, last] = range;
    const segment = [...points.slice(first * 2, first * 2 + 2), ...points.slice(last * 2, last * 2 + 2)];
    let [far, at] = [TOLERANCE, -1];
    for (let i = first + 1; i < last; i++) {
      const d = distance(segment, points[i * 2]!, points[i * 2 + 1]!);
      if (d > far) [far, at] = [d, i];
    }
    if (at < 0) continue;
    keep[at] = 1;
    ranges.push([first, at], [at, last]);
  }
  return points.filter((_, i) => keep[i >> 1]);
}

/** Noktanın çizgiye uzaklığı. */
export function distance(points: number[], x: number, y: number): number {
  let best = Math.hypot(points[0]! - x, points[1]! - y);
  for (let i = 2; i < points.length; i += 2) {
    const [ax, ay, bx, by] = [points[i - 2]!, points[i - 1]!, points[i]!, points[i + 1]!];
    const [dx, dy] = [bx - ax, by - ay];
    const length = dx * dx + dy * dy;
    const t = length ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx - x, ay + t * dy - y));
  }
  return best;
}

/** Çizimin SVG yolu. Serbest çizgi, noktaların ortasından geçen yumuşak eğridir. */
export function toPath(points: number[], shape?: Shape, width = 1): string {
  if (shape) return shapePath(points, shape, width);
  const [x, y] = points;
  if (points.length === 2) return `M${x} ${y}h0.01`;
  let path = `M${x} ${y}`;
  for (let i = 2; i < points.length - 2; i += 2) {
    const [cx, cy, nx, ny] = [points[i]!, points[i + 1]!, points[i + 2]!, points[i + 3]!];
    path += `Q${cx} ${cy} ${round((cx + nx) / 2)} ${round((cy + ny) / 2)}`;
  }
  return `${path}L${points.at(-2)} ${points.at(-1)}`;
}

function shapePath(points: number[], shape: Shape, width: number): string {
  if (shape === 'line' || shape === 'arrow') {
    const [x, y, tipX, tipY] = points;
    const line = `M${x} ${y}L${tipX} ${tipY}`;
    if (shape === 'line') return line;
    const [ax, ay, bx, by] = barbs(points, width);
    return `${line}M${ax} ${ay}L${tipX} ${tipY}L${bx} ${by}`;
  }
  const [left, top, right, bottom] = bounds(points);
  if (shape === 'rect') return `M${left} ${top}H${right}V${bottom}H${left}Z`;
  const middle = round((top + bottom) / 2);
  const arc = `A${round((right - left) / 2)} ${round((bottom - top) / 2)} 0 1 1`;
  return `M${left} ${middle}${arc} ${right} ${middle}${arc} ${left} ${middle}Z`;
}

const bounds = ([x1, y1, x2, y2]: number[]) =>
  [Math.min(x1!, x2!), Math.min(y1!, y2!), Math.max(x1!, x2!), Math.max(y1!, y2!)] as const;

/** Okun ucundan geriye giden iki kısa çizginin sonları. */
function barbs([x, y, tipX, tipY]: number[], width: number): [number, number, number, number] {
  const angle = Math.atan2(tipY! - y!, tipX! - x!);
  const size = Math.min(9 + width * 2, Math.hypot(tipX! - x!, tipY! - y!));
  const end = (turn: number) => [round(tipX! - size * Math.cos(angle + turn)), round(tipY! - size * Math.sin(angle + turn))] as const;
  return [...end(0.5), ...end(-0.5)];
}

/** Şeklin çevresi, düz parçalar olarak. */
function outline(points: number[], shape: Shape | undefined, width: number): number[] {
  if (!shape || shape === 'line') return points;
  if (shape === 'arrow') {
    const [ax, ay, bx, by] = barbs(points, width);
    const tip = points.slice(2);
    return [...points, ax, ay, ...tip, bx, by];
  }
  const [left, top, right, bottom] = bounds(points);
  if (shape === 'rect') return [left, top, right, top, right, bottom, left, bottom, left, top];
  const [rx, ry] = [(right - left) / 2, (bottom - top) / 2];
  return Array.from({ length: 65 }, (_, i) => (i / 32) * Math.PI).flatMap((a) => [left + rx + rx * Math.cos(a), top + ry + ry * Math.sin(a)]);
}

/** Nokta çizime değiyor mu? Dolu şeklin içi de sayılır. */
export function touches({ points, shape, width, fill }: Pick<Ink, 'points' | 'shape' | 'width' | 'fill'>, x: number, y: number, margin: number): boolean {
  if (distance(outline(points, shape, width), x, y) <= width / 2 + margin) return true;
  if (!fill || (shape !== 'rect' && shape !== 'ellipse')) return false;
  const [left, top, right, bottom] = bounds(points);
  if (shape === 'rect') return x >= left && x <= right && y >= top && y <= bottom;
  return ((2 * x - left - right) / (right - left)) ** 2 + ((2 * y - top - bottom) / (bottom - top)) ** 2 <= 1;
}

/** Shift basılıyken: düz çizgi 45 derecenin katlarına, dikdörtgen kareye, elips daireye oturur. */
export function constrain(shape: Shape, [x, y, toX, toY]: number[]): number[] {
  const [dx, dy] = [toX! - x!, toY! - y!];
  if (shape === 'rect' || shape === 'ellipse') {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    return [x!, y!, round(x! + (dx < 0 ? -side : side)), round(y! + (dy < 0 ? -side : side))];
  }
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  const length = Math.hypot(dx, dy);
  return [x!, y!, round(x! + length * Math.cos(angle)), round(y! + length * Math.sin(angle))];
}

export const round = (n: number) => Math.round(n * 10) / 10;
