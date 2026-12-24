const ALLOWED = new Set(['http:', 'https:', 'mailto:']);

/**
 * Belgeden gelen adresi, tarayıcının çözeceği biçimde çözüp denetler; güvensizse null.
 *
 * Yerel sayfada `//sunucu/x` ve `\\sunucu\x` bir Windows ağ paylaşımıdır. Resim olarak
 * yüklenmesi bile oturum bilgisinin özetini o sunucuya gönderir. Bu yüzden yalnızca belgenin
 * kendi bilgisayarındaki (ya da kendi paylaşımındaki) dosyalara izin verilir.
 */
export function safeUrl(value: string, base: string): string | null {
  const url = parse(value, base);
  if (!url) return null;
  if (ALLOWED.has(url.protocol)) return value;
  if (url.protocol === 'data:') return /^data:image\//i.test(url.href) ? value : null;
  if (url.protocol !== 'file:') return null;
  if (url.host === new URL(base).host) return value;
  // `//img.ornek.com/a.png` web sayfaları için yazılmış, protokolsüz bir adrestir.
  const trimmed = value.trim();
  return trimmed.startsWith('//') ? (parse('https:' + trimmed, base)?.href ?? null) : null;
}

/** `srcset` içindeki her adayı ayrı denetler; güvenli aday kalmazsa null. */
export function safeSrcset(value: string, base: string): string | null {
  const safe: string[] = [];
  for (const [, raw, rest] of value.matchAll(/[\s,]*(\S+)([^,]*)/g)) {
    const bare = raw!.replace(/,+$/, '');
    // Adres virgülle bitiyorsa ölçü yoktur, ardından gelen yeni bir adaydır.
    const descriptor = raw === bare ? rest!.trim() : '';
    const url = safeUrl(bare, base);
    if (url && /^(\d+(\.\d+)?[wx])?$/.test(descriptor)) safe.push(descriptor ? `${url} ${descriptor}` : url);
  }
  return safe.length ? safe.join(', ') : null;
}

function parse(value: string, base: string): URL | null {
  try {
    return new URL(value, base);
  } catch {
    return null;
  }
}
