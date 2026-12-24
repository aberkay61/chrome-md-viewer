// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { type Watcher, watchFile } from '../../src/content/watch.ts';
import { fingerprint } from '../../src/shared/bytes.ts';

const bytes = (s: string) => new TextEncoder().encode(s);
let disk: string | null;
let busy: boolean;
let changes: string[];
let looks: number;
let watcher: Watcher;
let visibility: DocumentVisibilityState;
let listeners: { mock: { calls: unknown[][] }; mockRestore(): void };

function start(initial: string | null = 'ilk') {
  watcher = watchFile({
    fingerprint: async () => {
      looks++;
      if (disk === null) throw new Error('yok');
      return fingerprint(bytes(disk));
    },
    read: async () => {
      if (disk === null) throw new Error('yok');
      return bytes(disk);
    },
    initial: initial === null ? null : fingerprint(bytes(initial)),
    busy: () => busy,
    onChange: (b) => void changes.push(new TextDecoder().decode(b)),
  });
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('chrome', { runtime: { id: 'x' } });
  listeners = vi.spyOn(document, 'addEventListener');
  [disk, busy, changes, looks, visibility] = ['ilk', false, [], 0, 'visible'];
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
});
afterEach(() => {
  // Bir sonraki test eskisinin zamanlayıcısını ve dinleyicisini görmesin.
  for (const [type, listener] of listeners.mock.calls) document.removeEventListener(type as string, listener as EventListener);
  listeners.mockRestore();
  vi.stubGlobal('chrome', {});
  vi.useRealTimers();
});

it('değişen dosya bir kez bildirilir', async () => {
  start();
  await pass(5000);
  disk = 'yeni';
  await pass(9000);
  expect(changes).toEqual(['yeni']);
});

it('hâlâ yazılan dosya, yazma bitince bildirilir', async () => {
  start();
  disk = 'yar';
  await pass(2100);
  disk = 'yarım değil';
  await pass(5000);
  expect(changes).toEqual(['yarım değil']);
});

it('kendi yazdığımız bildirilmez; ardından başkası yazarsa bildirilir', async () => {
  start();
  disk = 'bizim';
  watcher.wrote(bytes('bizim'));
  await pass(5000);
  expect(changes).toEqual([]);
  disk = 'ilk';
  await pass(5000);
  expect(changes).toEqual(['ilk']);
});

it('biz yazar yazmaz başkası da yazdıysa bildirilir', async () => {
  start();
  watcher.wrote(bytes('bizim'));
  disk = 'başkası';
  await pass(5000);
  expect(changes).toEqual(['başkası']);
});

it('kayıt sürerken ve sekme görünmezken bakılmaz, sonra kaldığı yerden sürer', async () => {
  start();
  busy = true;
  disk = 'yeni';
  await pass(5000);
  expect(changes).toEqual([]);
  busy = false;
  visibility = 'hidden';
  await pass(5000);
  expect([looks, changes]).toEqual([0, []]);
  visibility = 'visible';
  document.dispatchEvent(new Event('visibilitychange'));
  await pass(400);
  expect(changes).toEqual(['yeni']);
});

it('silinen dosya sessizce beklenir, geri gelince bildirilir', async () => {
  start(null);
  disk = null;
  await pass(20_000);
  expect([changes, looks < 6]).toEqual([[], true]);
  disk = 'geri geldi';
  await pass(7000);
  expect(changes).toEqual(['geri geldi']);
});
