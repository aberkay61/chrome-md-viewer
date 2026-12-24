import { bytesToBase64, fingerprint } from '../shared/bytes.ts';
import type { FingerprintResponse, ReadResponse, Request, WriteResponse } from '../shared/messages.ts';
import { strings } from '../shared/strings.ts';
import { writeToDownloads } from './downloads.ts';
import { writeWithHelper } from './helper.ts';
import { fileUrlToPath } from './paths.ts';

type Response = ReadResponse | FingerprintResponse | WriteResponse;

chrome.runtime.onMessage.addListener((request: Request, sender, reply: (r: Response) => void) => {
  handle(request, sender.url).then(reply, (error: unknown) =>
    reply({ ok: false, reason: 'failed', error: error instanceof Error ? error.message : String(error) }),
  );
  return true; // yanıt sonradan gelecek
});

async function handle(request: Request, senderUrl: string | undefined): Promise<Response> {
  const url = markdownFileUrl(senderUrl);
  if (request.type === 'write') {
    const path = fileUrlToPath(url);
    return (await writeWithHelper(path, request.base64)) ?? writeToDownloads(path, request.base64);
  }
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
  return request.type === 'read' ? { ok: true, base64: bytesToBase64(bytes) } : { ok: true, fingerprint: fingerprint(bytes) };
}

/** Yalnızca gönderen sayfanın kendi .md dosyasına izin verilir. */
function markdownFileUrl(senderUrl: string | undefined): string {
  const url = senderUrl ? new URL(senderUrl) : null;
  if (url?.protocol !== 'file:' || !/\.(md|markdown)$/i.test(url.pathname)) {
    throw new Error(strings.notMarkdown);
  }
  return url.href.replace(/[?#].*$/, '');
}
