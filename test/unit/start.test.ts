// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());

async function start(sendMessage: () => Promise<unknown>, page = '<div># Düz metin</div>') {
  vi.resetModules();
  document.documentElement.className = '';
  document.body.innerHTML = page;
  vi.stubGlobal('chrome', { runtime: { sendMessage }, storage: { local: { get: async () => ({ theme: 'light' }) } } });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {} }));
  await import('../../src/content/index.ts');
  await vi.waitFor(() => expect(document.querySelector('[role=alert]')).not.toBeNull());
}

it.each([
  ['service worker hata döndürürse', async () => ({ ok: false, error: 'dosya bulunamadı' })],
  ['service worker yanıt vermezse', async () => Promise.reject(new Error('dosya bulunamadı'))],
])('%s düz metin görünür kalır ve neden yazılır', async (_, sendMessage) => {
  await start(sendMessage);
  expect(document.querySelector('body > div:last-child')!.textContent).toBe('# Düz metin');
  expect(document.documentElement.classList.contains('mdv-plain')).toBe(true);
  expect(document.querySelector('[role=alert]')!.textContent).toContain('dosya bulunamadı');
});
