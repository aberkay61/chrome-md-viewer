import type { WriteResponse } from '../shared/messages.ts';

/** Derlemede konur; testlerde ad farklıdır. */
declare const __HELPER__: string;
const HOST = typeof __HELPER__ === 'string' ? __HELPER__ : 'com.mdgoruntuleyici.yaz';

type Reply = { ok: true } | { ok: false; code: string; detail?: string };

const TIMEOUT = 20_000;
const REASONS: Record<string, string> = {
  locked: 'Dosya başka bir programda açık olabilir.',
  denied: 'Dosya salt okunur ya da bu klasöre yazma iznin yok.',
  full: 'Diskte yer kalmamış.',
};

/**
 * Kullanıcının bilgisayarına kurduğu yardımcıyla (`yardimci/`) dosyanın üzerine yazar; hangi klasörde
 * olduğu fark etmez. Yardımcı kurulu değilse ya da bu yola yazamıyorsa null: eski yol denenmeli.
 */
export async function writeWithHelper(path: string, base64: string): Promise<WriteResponse | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Reply>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, code: 'late', detail: 'Yazma yardımcısı yanıt vermedi.' }), TIMEOUT);
  });
  try {
    const reply = await Promise.race([chrome.runtime.sendNativeMessage(HOST, { path, base64 }) as Promise<Reply>, late]);
    if (reply.ok) return { ok: true };
    if (reply.code === 'path') return null;
    return { ok: false, reason: 'failed', error: REASONS[reply.code] ?? `Dosya yazılamadı. (${reply.detail ?? reply.code})` };
  } catch (error) {
    console.debug('Yazma yardımcısı kullanılamıyor', error);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
