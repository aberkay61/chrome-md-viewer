import mermaid from 'mermaid';
import type { RenderDiagram } from '../content/rich.ts';

const LIGHT = {
  background: '#ffffff', primaryColor: '#f3f4f6', primaryTextColor: '#1a1a1a', primaryBorderColor: '#8a8f98',
  secondaryColor: '#e6effa', tertiaryColor: '#fafafa', lineColor: '#5b6068', textColor: '#1a1a1a',
};
const DARK = {
  background: '#1c1c1c', primaryColor: '#2b2b2b', primaryTextColor: '#ececec', primaryBorderColor: '#757575',
  secondaryColor: '#24364a', tertiaryColor: '#232323', lineColor: '#a3a3a3', textColor: '#ececec',
};

export const renderDiagram: RenderDiagram = async (source, dark) => {
  const { svg, width, height } = await mermaid.render('mdv', source, {
    config: {
      securityLevel: 'strict',
      theme: 'base',
      fontFamily: '"Segoe UI", sans-serif',
      themeVariables: { ...(dark ? DARK : LIGHT), darkMode: dark, fontFamily: '"Segoe UI", sans-serif', fontSize: '14px' },
    },
  });
  // Resim olarak: SVG'nin içindeki hiçbir şey çalışmaz, dışarıdan bir şey yüklenmez.
  return { url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, width: Math.ceil(width), height: Math.ceil(height) };
};
