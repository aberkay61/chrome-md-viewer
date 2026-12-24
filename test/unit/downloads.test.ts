import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDownloadsDir, writeToDownloads } from '../../src/background/downloads.ts';
import type { ReadResponse, Request, WriteResponse } from '../../src/shared/messages.ts';
import { FakeDownloads } from './fake-chrome.ts';

const DIR = 'C:\\Users\\a\\Downloads';
let downloads: FakeDownloads;

beforeEach(() => {
  vi.useFakeTimers();
  downloads = new FakeDownloads();
  vi.stubGlobal('chrome', { downloads });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function run<T>(promise: Promise<T>): Promise<T> {
  await vi.advanceTimersByTimeAsync(30_000);
  return promise;
}
const writes = () => downloads.calls.filter((c) => c.filename!.endsWith('.md'));

describe('getDownloadsDir', () => {
  it('klasörü öğrenir, arkasında dosya ve geçmiş satırı bırakmaz', async () => {
    expect(await run(getDownloadsDir())).toBe(DIR);
    expect(downloads.files.size).toBe(0);
    expect(downloads.items).toEqual([]);
  });

  it('konum penceresi açılırsa vazgeçer ve indirmeyi iptal eder', async () => {
    downloads.outcomes = ['dialog'];
    expect(await run(getDownloadsDir())).toBeNull();
    expect(downloads.items).toEqual([]);
  });
});

describe('writeToDownloads', () => {
  it('İndirilenler içindeki dosyanın üzerine yazar', async () => {
    downloads.files.set(`${DIR}\\alt\\x.md`, 'eski');
    expect(await run(writeToDownloads('c:\\users\\a\\downloads\\alt\\x.md', btoa('yeni')))).toEqual({ ok: true });
    expect(writes()).toEqual([
      expect.objectContaining({ filename: 'alt/x.md', conflictAction: 'overwrite', saveAs: false }),
    ]);
    expect([...downloads.files]).toEqual([[`${DIR}\\alt\\x.md`, 'yeni']]);
  });

  it('dışarıdaki dosya için kullanıcıya seçtirir, hiçbir .md yazmaz', async () => {
    expect(await run(writeToDownloads('C:\\Belgeler\\README.md', btoa('x')))).toMatchObject({ reason: 'use-picker' });
    expect(writes()).toEqual([]);
  });

  it('klasörü her yazmadan önce yeniden öğrenir', async () => {
    const path = `${DIR}\\x.md`;
    expect(await run(writeToDownloads(path, btoa('1')))).toEqual({ ok: true });
    downloads.dir = 'D:\\Yeni';
    expect(await run(writeToDownloads(path, btoa('2')))).toMatchObject({ reason: 'use-picker' });
    expect(writes()).toHaveLength(1);
  });

  it('konum sorma ayarı açıksa kullanıcıya seçtirir', async () => {
    downloads.outcomes = ['dialog'];
    expect(await run(writeToDownloads(`${DIR}\\x.md`, btoa('x')))).toMatchObject({ reason: 'use-picker' });
    expect(writes()).toEqual([]);
  });

  it('çok büyük dosyada kullanıcıya seçtirir, indirme başlatmaz', async () => {
    expect(await run(writeToDownloads(`${DIR}\\x.md`, 'A'.repeat(1_500_001)))).toMatchObject({ reason: 'use-picker' });
    expect(downloads.calls).toEqual([]);
  });

  it('dosya beklenenden başka bir yola yazıldıysa hata döner', async () => {
    downloads.outcomes = ['complete', { renamedTo: 'x (1).md' }];
    expect(await run(writeToDownloads(`${DIR}\\x.md`, btoa('x')))).toMatchObject({ ok: false, reason: 'failed' });
  });

  it('yarıda kalan indirmede hata kodunu iletir', async () => {
    downloads.outcomes = ['complete', { interrupted: 'FILE_NO_SPACE' }];
    const result = await run(writeToDownloads(`${DIR}\\x.md`, btoa('x')));
    expect(result).toMatchObject({ ok: false, reason: 'failed', error: expect.stringContaining('FILE_NO_SPACE') });
  });

  it.each(['FILE_ACCESS_DENIED', 'FILE_TRANSIENT_ERROR'])('dosya kısa süre kilitliyse (%s) yeniden dener', async (code) => {
    downloads.files.set(`${DIR}\\x.md`, 'eski');
    downloads.outcomes = ['complete', { interrupted: code }, { interrupted: code }];
    expect(await run(writeToDownloads(`${DIR}\\x.md`, btoa('yeni')))).toEqual({ ok: true });
    expect(downloads.files.get(`${DIR}\\x.md`)).toBe('yeni');
    expect(downloads.items).toEqual([]);
  });

  it('dosya kilitli kalırsa vazgeçip nedenini söyler', async () => {
    downloads.outcomes = ['complete', ...Array(20).fill({ interrupted: 'FILE_ACCESS_DENIED' })];
    const result = await run(writeToDownloads(`${DIR}\\x.md`, btoa('x')));
    expect(result).toMatchObject({ ok: false, reason: 'failed', error: expect.stringContaining('başka bir programda açık') });
    expect(writes().length).toBeLessThan(6);
  });

  it('tarayıcının kabul etmediği adda kullanıcıya seçtirir', async () => {
    downloads.outcomes = ['complete', { rejected: 'Invalid filename' }];
    expect(await run(writeToDownloads(`${DIR}\\con.md`, btoa('x')))).toMatchObject({ reason: 'use-picker' });
  });

  it('tarayıcının değiştireceği adla hiç yazmaz: %20 → _20 başka bir dosyayı ezerdi', async () => {
    downloads.files.set(`${DIR}\\a_20.md`, 'başkası');
    expect(await run(writeToDownloads(`${DIR}\\a%20.md`, btoa('x')))).toMatchObject({ reason: 'use-picker' });
    expect(writes()).toEqual([]);
  });

  it('indirme geçmişinde satır bırakmaz, arayüzü hata olsa da geri açar', async () => {
    downloads.outcomes = ['complete', { interrupted: 'FILE_FAILED' }];
    await run(writeToDownloads(`${DIR}\\x.md`, btoa('x')));
    expect(downloads.items).toEqual([]);
    expect(downloads.ui).toEqual([false, true]);
  });
});

describe('mesaj dinleyicisi', () => {
  type Listener = (r: Request, s: { url?: string }, reply: (r: unknown) => void) => boolean;
  async function send<T>(request: Request, url: string | undefined): Promise<T> {
    let listener!: Listener;
    vi.stubGlobal('chrome', { downloads, runtime: { onMessage: { addListener: (f: Listener) => (listener = f) } } });
    vi.stubGlobal('fetch', async (u: string) => new Response(`içerik:${u}`));
    vi.resetModules();
    await import('../../src/background/index.ts');
    return run(new Promise<T>((resolve) => expect(listener(request, { url }, resolve as never)).toBe(true)));
  }

  it('gönderen sayfanın dosyasını okur', async () => {
    const r = await send<ReadResponse>({ type: 'read' }, 'file:///C:/a/x.md?q#baslik');
    expect(r.ok && new TextDecoder().decode(Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0)))).toBe(
      'içerik:file:///C:/a/x.md',
    );
  });

  it('gönderen sayfanın dosyasına yazar', async () => {
    const r = await send<WriteResponse>({ type: 'write', base64: btoa('x') }, 'file:///C:/Users/a/Downloads/x.MD');
    expect(r).toEqual({ ok: true });
  });

  it.each([undefined, 'https://ornek.com/x.md', 'file:///C:/Users/a/Downloads/x.exe'])('reddeder: %s', async (url) => {
    expect(await send<ReadResponse>({ type: 'read' }, url)).toMatchObject({ ok: false });
    expect(await send<WriteResponse>({ type: 'write', base64: '' }, url)).toMatchObject({ ok: false, reason: 'failed' });
    expect(downloads.calls).toEqual([]);
  });
});
