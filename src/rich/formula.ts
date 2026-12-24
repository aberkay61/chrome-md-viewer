import katex from 'katex';
import type { RenderFormula } from '../content/rich.ts';

export const renderFormula: RenderFormula = (source, displayMode) => {
  const box = document.createElement('span');
  // trust kapalı: belge, formülün içinden bağlantı ya da resim ekleyemez.
  katex.render(source, box, { displayMode, output: 'html', trust: false, strict: false, maxSize: 20 });
  return box;
};
