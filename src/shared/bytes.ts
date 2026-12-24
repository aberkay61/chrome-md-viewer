export type Encoding = 'utf-8' | 'utf-16le' | 'utf-16be' | 'windows-1254';
export type Eol = '\n' | '\r\n';

export interface DecodedFile {
  /** BOM içermez; satır sonları dosyadaki gibidir. */
  text: string;
  encoding: Encoding;
  hasBom: boolean;
  /** UTF-8 dosyada okunamayan baytlar vardı; metinde `\uFFFD` olarak görünürler. */
  damaged: boolean;
  /** Dosyada çoğunlukta olan satır sonu. */
  eol: Eol;
}

export function decodeFile(bytes: Uint8Array): DecodedFile {
  const { encoding, hasBom, damaged = false } = detectEncoding(bytes);
  // TextDecoder baştaki BOM'u kendisi atar.
  const text = new TextDecoder(encoding).decode(bytes);
  return { text, encoding, hasBom, damaged, eol: dominantEol(text) };
}

export function encodeFile(text: string, withBom: boolean): Uint8Array {
  return new TextEncoder().encode(withBom ? '\uFEFF' + text : text);
}

function detectEncoding(bytes: Uint8Array): { encoding: Encoding; hasBom: boolean; damaged?: boolean } {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return { encoding: 'utf-16le', hasBom: true };
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return { encoding: 'utf-16be', hasBom: true };
  const hasBom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { encoding: 'utf-8', hasBom };
  } catch {
    // Türkçe harflerin çoğu UTF-8 olarak okunuyorsa dosya UTF-8'dir, yalnızca birkaç baytı bozuktur.
    const text = new TextDecoder('utf-8').decode(bytes);
    const damaged = text.split('\uFFFD').length - 1;
    const intact = text.match(/[^\x00-\x7F\uFFFD]/gu)?.length ?? 0;
    if (intact > damaged) return { encoding: 'utf-8', hasBom, damaged: true };
    return { encoding: 'windows-1254', hasBom: false };
  }
}

function dominantEol(text: string): Eol {
  const all = text.split('\n').length - 1;
  const crlf = text.split('\r\n').length - 1;
  return crlf > all - crlf ? '\r\n' : '\n';
}

export function bytesToBase64(bytes: Uint8Array): string {
  // Parça parça: fromCharCode tek çağrıda çok sayıda argüman alamaz.
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

/** İçeriğin kısa özeti (cyrb53); dosyanın değişip değişmediğini göndermeden karşılaştırmak için. */
export function fingerprint(bytes: Uint8Array): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (const byte of bytes) {
    a = Math.imul(a ^ byte, 2654435761);
    b = Math.imul(b ^ byte, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${bytes.length}-${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}

export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}
