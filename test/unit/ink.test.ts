import { describe, expect, it } from 'vitest';
import { constrain, distance, simplify, toPath, touches } from '../../src/notes/ink.ts';
import type { Shape } from '../../src/notes/notes.ts';

describe('çizgi', () => {
  it('düz çizgide yalnızca uçlar kalır, köşe korunur', () => {
    expect(simplify(Array.from({ length: 50 }, (_, i) => [i, 0]).flat())).toEqual([0, 0, 49, 0]);
    const corner = [...Array.from({ length: 20 }, (_, i) => [i, 0]), ...Array.from({ length: 20 }, (_, i) => [19, i])].flat();
    expect(simplify(corner)).toEqual([0, 0, 19, 0, 19, 19]);
  });

  it('sadeleşen çizgi elle çizilenden en çok yarım piksel ayrılır', () => {
    const wave = Array.from({ length: 400 }, (_, i) => [i, Math.sin(i / 20) * 40]).flat();
    const kept = simplify(wave);
    expect(kept.length).toBeLessThan(wave.length / 5);
    for (let i = 0; i < wave.length; i += 2) expect(distance(kept, wave[i]!, wave[i + 1]!)).toBeLessThanOrEqual(0.6);
  });

  it('on bin noktada taşma olmaz', () => {
    expect(simplify(Array.from({ length: 20_000 }, (_, i) => [i, i % 2 ? 9 : 0]).flat()).length).toBe(40_000);
  });

  it('tek dokunuş nokta olarak görünür', () => {
    expect(simplify([5, 5])).toEqual([5, 5]);
    expect(toPath([5, 5])).toBe('M5 5h0.01');
    expect(toPath([0, 0, 10, 0, 10, 10])).toMatch(/^M0 0Q/);
  });

  it('uzaklık, parçanın kendisine ölçülür', () => {
    expect(distance([0, 0, 10, 0], 5, 3)).toBe(3);
    expect(distance([0, 0, 10, 0], 14, 3)).toBe(5);
  });
});

describe('şekiller', () => {
  it('hangi köşeden çekilirse çekilsin aynı dikdörtgen ve elips çıkar', () => {
    expect(toPath([10, 20, 50, 40], 'rect')).toBe('M10 20H50V40H10Z');
    expect(toPath([50, 40, 10, 20], 'rect')).toBe('M10 20H50V40H10Z');
    expect(toPath([50, 40, 10, 20], 'ellipse')).toBe('M10 30A20 10 0 1 1 50 30A20 10 0 1 1 10 30Z');
    expect(toPath([10, 20, 50, 40], 'line')).toBe('M10 20L50 40');
  });

  it('okun ucu bitiş noktasındadır, kalın çizgide büyür ama oktan uzun olmaz', () => {
    const barbs = (points: number[], width: number) =>
      toPath(points, 'arrow', width).match(/-?[\d.]+/g)!.map(Number);
    const [, , tipX, tipY, ax, ay, , , bx, by] = barbs([0, 0, 100, 0], 2) as number[];
    expect([tipX, tipY]).toEqual([100, 0]);
    expect(ax).toBe(bx);
    expect(ax).toBeLessThan(95);
    expect(ay).toBe(-by!);
    expect(barbs([0, 0, 100, 0], 12)[4]).toBeLessThan(ax!);
    expect(barbs([0, 0, 6, 0], 12)[4]).toBeGreaterThanOrEqual(0);
  });

  it('silgi boş şeklin kenarına, dolu şeklin her yerine değer', () => {
    const box = (shape: Shape) => ({ points: [0, 0, 100, 60], shape, width: 2 });
    const rect = box('rect');
    expect([touches(rect, 50, 0, 6), touches(rect, 100, 30, 6), touches(rect, 50, 30, 6)]).toEqual([true, true, false]);
    expect(touches({ ...rect, fill: true }, 50, 30, 6)).toBe(true);
    const ellipse = box('ellipse');
    expect([touches(ellipse, 50, 60, 3), touches(ellipse, 2, 2, 3), touches(ellipse, 50, 30, 3)]).toEqual([true, false, false]);
    expect([touches({ ...ellipse, fill: true }, 50, 30, 3), touches({ ...ellipse, fill: true }, 2, 2, 3)]).toEqual([true, false]);
    expect(touches({ points: [0, 0, 100, 0], width: 20 }, 50, 14, 6)).toBe(true);
  });

  it('Shift: düz çizgi 45 derecelik açılara, dikdörtgen kareye oturur', () => {
    expect(constrain('line', [0, 0, 100, 8])).toEqual([0, 0, 100.3, 0]);
    expect(constrain('arrow', [10, 10, 60, 55])).toEqual([10, 10, 57.6, 57.6]);
    expect(constrain('rect', [10, 10, 60, 30])).toEqual([10, 10, 60, 60]);
    expect(constrain('ellipse', [10, 10, -20, 50])).toEqual([10, 10, -30, 50]);
  });
});
