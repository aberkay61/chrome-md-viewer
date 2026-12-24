import type { TocEntry } from '../markdown/render.ts';
import { el } from './dom.ts';
import { strings } from '../shared/strings.ts';

/** Soldaki içindekiler. `targets`, başlıkların sayfadaki öğelerini aynı sırayla verir. */
export function createToc(targets: () => (HTMLElement | null)[]) {
  const list = el('ul');
  const nav = el('nav', { className: 'mdv-toc', attrs: { 'aria-label': strings.contents } }, list);
  let entries: TocEntry[] = [];

  function update(next: TocEntry[]): void {
    // Her tuşta çağrılır; başlıklar aynıysa liste yeniden kurulmaz.
    if (next.length > 0 && JSON.stringify(next) === JSON.stringify(entries)) return track();
    entries = next;
    const top = Math.min(...entries.map((e) => e.depth));
    list.replaceChildren(
      ...entries.map((entry, i) => {
        const link = el('a', { href: `#${entry.id}`, textContent: entry.text, title: entry.text });
        link.addEventListener('click', (event) => {
          event.preventDefault();
          targets()[i]?.scrollIntoView();
        });
        return el('li', { attrs: { 'data-depth': String(Math.min(entry.depth - top, 3)) } }, link);
      }),
    );
    nav.hidden = entries.length === 0;
    track();
  }

  /** Ekranın üstündeki bölümün bağlantısını işaretler. */
  function track(): void {
    let active = 0;
    targets().forEach((heading, i) => {
      if (heading && heading.getBoundingClientRect().top < 140) active = i;
    });
    const link = list.children[active]?.firstElementChild;
    const previous = list.querySelector('[aria-current]');
    if (!link || link === previous) return;
    previous?.removeAttribute('aria-current');
    link.setAttribute('aria-current', 'true');
    // scrollIntoView sayfayı da kaydırabilir; yalnızca panel kaysın.
    const [a, b] = [link.getBoundingClientRect(), nav.getBoundingClientRect()];
    if (a.top < b.top) nav.scrollTop += a.top - b.top;
    else if (a.bottom > b.bottom) nav.scrollTop += a.bottom - b.bottom;
  }

  return { nav, update, track };
}
