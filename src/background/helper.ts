import type { WriteResponse } from '../shared/messages.ts';
import { strings } from '../shared/strings.ts';

/** Derlemede konur; testlerde ad farklıdır. */
declare const __HELPER__: string;
const HOST = typeof __HELPER__ === 'string' ? __HELPER__ : 'com.aberkay61.markdown_viewer';

type Reply = { ok: true } | { ok: false; code: string; detail?: string };

const TIMEOUT = 20_000;
const REASONS: Record<string, string> = {
  locked: strings.locked,
  denied: strings.readOnly,
  full: strings.diskFull,
};

/**
 * Kullanıcının bilgisayarına kurduğu yardımcıyla (`helper/`) dosyanın üzerine yazar; hangi klasörde
 * olduğu fark etmez. Yardımcı kurulu değilse ya da bu yola yazamıyorsa null: eski yol denenmeli.
 */
export async function writeWithHelper(path: string, base64: string): Promise<WriteResponse | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Reply>((resolve) => {
    timer = setTimeout(() => resolve({ ok: false, code: 'late', detail: strings.helperSilent }), TIMEOUT);
  });
  try {
    const reply = await Promise.race([chrome.runtime.sendNativeMessage(HOST, { path, base64 }) as Promise<Reply>, late]);
    if (reply.ok) return { ok: true };
    if (reply.code === 'path') return null;
    return { ok: false, reason: 'failed', error: REASONS[reply.code] ?? strings.writeFailed(reply.detail ?? reply.code) };
  } catch (error) {
    console.debug('The save helper is not available', error);
    return null;
  } finally {
    clearTimeout(timer);
  }
}
