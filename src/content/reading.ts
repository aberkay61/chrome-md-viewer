import { findAnchor, renderMarkdown, type TocEntry } from '../markdown/render.ts';
import { el } from './dom.ts';
import { strings } from '../shared/strings.ts';

export interface Reading {
  article: HTMLElement;
  toc: TocEntry[];
  /** Adresteki `#başlık` hedefini ekranın üstüne getirir. */
  goToHash(): void;
}

/** `onTask`: kutunun kaynaktaki `[` karakterinin yeri ve yeni hali; false dönerse kutu eski haline döner. */
export function createReading(source: string, base: string, onTask: (at: number, done: boolean) => boolean): Reading {
  const { body, toc } = renderMarkdown(source, base);
  const article = el('article', { className: 'mdv-doc' }, body);
  article.querySelectorAll<HTMLElement>('code[class*="language-math"]').forEach(boxFormula);
  article.querySelectorAll('pre').forEach(addCopyButton);
  // Geniş tablo sayfayı değil, kendi kutusunu kaydırır.
  article.querySelectorAll('table').forEach((table) => wrap(table, 'mdv-table'));

  article.querySelectorAll<HTMLElement>('li[data-task]').forEach((item) => {
    const box = item.querySelector<HTMLInputElement>(':scope > input, :scope > p > input');
    if (!box) return;
    box.disabled = false;
    box.setAttribute('aria-label', (box.parentElement!.innerText ?? box.parentElement!.textContent).trim().split('\n')[0]!);
    box.addEventListener('change', () => {
      if (!onTask(Number(item.dataset.task), box.checked)) box.checked = !box.checked;
    });
  });

  const goToHash = () => findAnchor(article, location.hash)?.scrollIntoView();
  article.addEventListener('click', (event) => {
    const link = (event.target as Element).closest<HTMLAnchorElement>('a[href^="#"]');
    // Adres değişmezse hashchange olayı gelmez.
    if (link && link.hash === location.hash) goToHash();
  });
  return { article, toc, goToHash };
}

/** Formülün kaynağını, yerine gösterilecek kutuya koyar; bkz. `enrich`. */
function boxFormula(code: HTMLElement): void {
  const block = code.closest('pre');
  const source = code.textContent!.trim();
  const display = block !== null || code.classList.contains('language-math-display');
  const box = el(block ? 'div' : 'span', { className: display ? 'mdv-math mdv-math-block' : 'mdv-math' });
  box.dataset.source = source;
  (block ?? code).replaceWith(box);
  box.append(el('code', { textContent: source }));
}

function wrap(node: Element, className: string): HTMLElement {
  const box = el('div', { className });
  node.replaceWith(box);
  box.append(node);
  return box;
}

function addCopyButton(pre: HTMLPreElement): void {
  const language = /language-(\S+)/.exec(pre.firstElementChild?.className ?? '')?.[1];
  const button = el('button', { type: 'button', className: 'mdv-copy', textContent: strings.copy });
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(pre.textContent!.replace(/\n$/, ''));
      button.textContent = strings.copied;
    } catch {
      button.textContent = strings.copyFailed;
    }
    setTimeout(() => (button.textContent = strings.copy), 1600);
  });
  const box = wrap(pre, 'mdv-code');
  if (language) box.dataset.language = language;
  box.append(button);
}
