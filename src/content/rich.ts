import { el } from './dom.ts';
import { strings } from '../shared/strings.ts';

export type RenderFormula = (source: string, display: boolean) => Node;
export type RenderDiagram = (source: string, dark: boolean) => Promise<{ url: string; width: number; height: number }>;

/** Büyük kütüphaneler; yalnızca belgede gerekiyorsa yüklenir. */
export interface Library {
  formula(): Promise<RenderFormula>;
  diagram(): Promise<RenderDiagram>;
}

const load = (name: string) => import(chrome.runtime.getURL(`rich/${name}.js`));
export const bundled: Library = {
  formula: async () => (await load('formula')).renderFormula,
  diagram: async () => (await load('diagram')).renderDiagram,
};

/** Formülleri ve diyagramları yerlerinde çizer. Çizilemeyen, kaynak metin olarak kalır. */
export async function enrich(article: HTMLElement, library: Library = bundled): Promise<void> {
  const formulas = [...article.querySelectorAll<HTMLElement>('.mdv-math')];
  const diagrams = [...article.querySelectorAll<HTMLElement>('.mdv-code[data-language="mermaid"]')];
  await Promise.all([
    formulas.length ? drawFormulas(formulas, library) : null,
    diagrams.length ? drawDiagrams(diagrams, library) : null,
  ]);
}

async function drawFormulas(boxes: HTMLElement[], library: Library): Promise<void> {
  try {
    const render = await library.formula();
    for (const box of boxes) {
      const source = box.dataset.source!;
      try {
        box.replaceChildren(render(source, box.classList.contains('mdv-math-block')));
        box.setAttribute('role', 'math');
        box.setAttribute('aria-label', source);
      } catch (error) {
        box.title = strings.formulaFailed(describe(error));
        box.classList.add('mdv-math-failed');
      }
    }
  } catch (error) {
    console.error('Could not show the formulas', error);
  }
}

async function drawDiagrams(boxes: HTMLElement[], library: Library): Promise<void> {
  try {
    const render = await library.diagram();
    for (const box of boxes) {
      const pre = box.querySelector('pre')!;
      try {
        // Tema değişince beklemeden geçilsin, kâğıda hep açık hali basılsın diye ikisi de hazır durur.
        const [light, dark] = [await render(pre.textContent!, false), await render(pre.textContent!, true)];
        const image = ({ url, width, height }: typeof light, className: string) =>
          el('img', { className, src: url, width, height, alt: strings.diagram });
        pre.before(el('div', { className: 'mdv-diagram' }, image(light, 'mdv-on-light'), image(dark, 'mdv-on-dark')));
        pre.hidden = true;
      } catch (error) {
        box.append(el('p', { className: 'mdv-code-note', textContent: strings.diagramFailed(describe(error)) }));
      }
    }
  } catch (error) {
    console.error('Could not show the diagrams', error);
  }
}

const describe = (error: unknown) => (error instanceof Error ? error.message : String(error)).split('\n')[0]!;
