import { afterEach, describe, expect, it, vi } from 'vitest';
import { writeWithHelper } from '../../src/background/helper.ts';

const PATH = 'H:\\Belgeler\\özet #1.md';
const answer = (sendNativeMessage: unknown) => vi.stubGlobal('chrome', { runtime: { sendNativeMessage } });
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('writeWithHelper', () => {
  it('yolu ve içeriği yardımcıya verir', async () => {
    const send = vi.fn(async () => ({ ok: true }));
    answer(send);
    expect(await writeWithHelper(PATH, 'YQ==')).toEqual({ ok: true });
    expect(send).toHaveBeenCalledWith(expect.any(String), { path: PATH, base64: 'YQ==' });
  });

  it.each([
    'Specified native messaging host not found.',
    'Access to the specified native messaging host is forbidden.',
    'Native host has exited.',
  ])('yardımcı yoksa ya da çalışmıyorsa eski yola bırakır: %s', async (message) => {
    answer(async () => Promise.reject(new Error(message)));
    expect(await writeWithHelper(PATH, '')).toBeNull();
  });

  it('yardımcının yazamayacağı yolu eski yola bırakır', async () => {
    answer(async () => ({ ok: false, code: 'path' }));
    expect(await writeWithHelper(PATH, '')).toBeNull();
  });

  it.each([
    ['locked', /başka bir programda açık/],
    ['denied', /salt okunur/],
    ['full', /yer kalmamış/],
    ['başka', /yazılamadı.*ayrıntı/i],
  ])('yazma hatasının nedenini söyler: %s', async (code, reason) => {
    answer(async () => ({ ok: false, code, detail: 'ayrıntı' }));
    expect(await writeWithHelper(PATH, '')).toEqual({ ok: false, reason: 'failed', error: expect.stringMatching(reason) });
  });

  it('yanıt gelmezse sonsuza kadar beklemez', async () => {
    vi.useFakeTimers();
    answer(() => new Promise(() => {}));
    const result = writeWithHelper(PATH, '');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await result).toMatchObject({ ok: false, reason: 'failed' });
  });
});
