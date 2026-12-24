import { base64ToBytes, bytesToBase64 } from '../shared/bytes.ts';
import type { FingerprintResponse, ReadResponse, Request, WriteResponse } from '../shared/messages.ts';
import { strings } from '../shared/strings.ts';

/** Bu sekmede açık olan dosyayı service worker üzerinden okur. */
export async function readOpened(): Promise<Uint8Array> {
  const response = await send<ReadResponse>({ type: 'read' });
  if (!response.ok) throw new Error(strings.readFailed(response.error));
  return base64ToBytes(response.base64);
}

/** Dosyanın diskteki halinin özeti. */
export async function openedFingerprint(): Promise<string> {
  const response = await send<FingerprintResponse>({ type: 'fingerprint' });
  if (!response.ok) throw new Error(strings.readFailed(response.error));
  return response.fingerprint;
}

/** Tarayıcının sayfada gösterdiği düz metin; sayfa düz metin sayfası değilse null. Satır sonları hep `\n`dir. */
export function textOnPage(): string | null {
  const [pre, ...others] = document.body.children;
  return pre instanceof HTMLPreElement && others.length === 0 ? pre.textContent : null;
}

export function writeOpened(bytes: Uint8Array): Promise<WriteResponse> {
  return send<WriteResponse>({ type: 'write', base64: bytesToBase64(bytes) });
}

async function send<Response>(request: Request): Promise<Response> {
  // Eklenti sayfa açıkken güncellenir ya da kapatılırsa bağlantı kopar.
  if (!chrome.runtime?.sendMessage) throw new Error(strings.extensionGone);
  try {
    return await chrome.runtime.sendMessage(request);
  } catch (error) {
    throw chrome.runtime?.id === undefined && /context invalidated/i.test(String(error))
      ? new Error(strings.extensionGone)
      : error;
  }
}
