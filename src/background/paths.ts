/** `file:///C:/a%20b.md#x` → `C:\a b.md` */
export function fileUrlToPath(url: string): string {
  const { hostname, pathname } = new URL(url);
  const path = decodeURIComponent(pathname).replaceAll('/', '\\');
  return hostname ? `\\\\${hostname}${path}` : path.replace(/^\\/, '');
}

/**
 * Tarayıcının aynen bıraktığı ölçülerek görülen karakterler. Örneğin `%` işaretini `_` yapar;
 * `a%20.md` yerine `a_20.md` adlı başka bir dosya ezilirdi. Listede olmayan bir karakter varsa
 * dosyayı kullanıcı seçer.
 */
const KEPT_AS_IS = /^[\p{L}\p{M}\p{N}\p{Extended_Pictographic} #&'()+,;=@[\]{}!$^`_.’‘“”„«»—–…·•°×©®™€£¥§-]+$/u;

/**
 * Yol `dir` içindeyse, indirme API'sinin istediği "/" ayraçlı göreli yolu verir.
 * Dışarıdaysa ya da tarayıcı adı kendiliğinden değiştirecekse null.
 */
export function relativeInside(dir: string, path: string): string | null {
  const prefix = dir.replace(/\\+$/, '') + '\\';
  if (!path.toLowerCase().startsWith(prefix.toLowerCase())) return null;
  const segments = path.slice(prefix.length).split('\\');
  // Tarayıcı baştaki ve sondaki nokta ile boşluğu değiştirir; başka dosyaya yazmış oluruz.
  const safe = segments.every((s) => KEPT_AS_IS.test(s) && !/^[.\s]|[.\s]$/.test(s));
  return safe ? segments.join('/') : null;
}
