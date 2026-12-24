import { el, icon } from '../content/dom.ts';
import { strings } from '../content/strings.ts';
import type { Annotator, Tool } from './annotator.ts';
import { type Color, type InkColor, isColor, isCustom, isNumber, isShape, type Shape } from './notes.ts';

/** Son kullanılan kalem; tarayıcıda hatırlanır. */
export interface PenPrefs {
  highlight: Color;
  ink: InkColor;
  /** Hazır renklerin dışında en son seçilen renk. */
  custom: `#${string}`;
  width: number;
  /** Yüzde. */
  opacity: number;
  shape: Shape | 'free';
  fill: boolean;
}

const DEFAULTS: PenPrefs = { highlight: 'yellow', ink: 'red', custom: '#7c3aed', width: 2, opacity: 100, shape: 'free', fill: false };
const CHOICES: Record<'highlight' | 'ink', Color[]> = {
  highlight: ['yellow', 'green', 'blue', 'pink', 'orange'],
  ink: ['red', 'blue', 'green', 'orange', 'ink'],
};
const VALID: { [K in keyof PenPrefs]: (value: unknown) => boolean } = {
  highlight: (value) => CHOICES.highlight.includes(value as Color),
  ink: (value) => CHOICES.ink.includes(value as Color) || isCustom(value),
  custom: isCustom,
  width: (value) => isNumber(value, 1, 24),
  opacity: (value) => isNumber(value, 10, 100),
  shape: (value) => value === 'free' || isShape(value),
  fill: (value) => typeof value === 'boolean',
};
const ICONS = {
  highlight: ['M9.500 14.500l-2-2L16 4l4 4-8.500 8.500z', 'M7.500 12.500L6 17l1 1 4.500-1.500', 'M4 21h16'],
  ink: ['M4 20l1-4.500L16.500 4a2.100 2.100 0 0 1 3 0l.5.500a2.100 2.100 0 0 1 0 3L8.500 19z', 'M14.500 6l3.500 3.500'],
  eraser: ['M8.500 19.500l-4.300-4.300a1.700 1.700 0 0 1 0-2.400l8.600-8.600a1.700 1.700 0 0 1 2.400 0l4.600 4.600a1.700 1.700 0 0 1 0 2.400l-8.300 8.300z', 'M8.500 8.500l7 7', 'M8.500 19.500H20'],
  undo: ['M8 5L4 9l4 4', 'M4 9h10a5.500 5.500 0 0 1 0 11h-3'],
  redo: ['M16 5l4 4-4 4', 'M20 9H10a5.500 5.500 0 0 0 0 11h3'],
  free: ['M4 15.500c2.500-9 5.500-10 6.500-5.500s2.500 7 9.500-2'],
  line: ['M5 19L19 5'],
  arrow: ['M5 19L19 5', 'M10.500 5H19v8.500'],
  rect: ['M4 6.500h16v11H4z'],
  ellipse: ['M12 6c4.800 0 8.500 2.600 8.500 6s-3.700 6-8.500 6-8.500-2.600-8.500-6S7.200 6 12 6z'],
};
const PANEL_WIDTH = 232;

export function createPens(annotator: Annotator, saved: Partial<PenPrefs> | undefined) {
  const prefs = { ...DEFAULTS };
  for (const name of Object.keys(VALID) as (keyof PenPrefs)[]) {
    if (VALID[name](saved?.[name])) Object.assign(prefs, { [name]: saved![name] });
  }

  const button = (name: keyof typeof ICONS, label: string, hint: string, onclick: () => void, showLabel = false) =>
    el(
      'button',
      {
        type: 'button',
        className: showLabel ? 'mdv-icon mdv-labelled' : 'mdv-icon',
        title: hint,
        // Tıklama metindeki seçimi bozmasın.
        onmousedown: (event) => event.preventDefault(),
        onclick,
        attrs: { 'aria-label': label },
      },
      icon(...ICONS[name]),
      ...(showLabel ? [el('span', { textContent: label })] : []),
    );

  const hollow = () => prefs.shape !== 'rect' && prefs.shape !== 'ellipse';
  function make(kind: Tool['kind']): Tool {
    if (kind === 'highlight') return { kind, color: prefs.highlight };
    if (kind === 'eraser') return { kind };
    return {
      ...{ kind, color: prefs.ink, width: prefs.width },
      ...(prefs.opacity < 100 ? { opacity: prefs.opacity / 100 } : {}),
      ...(prefs.shape === 'free' ? {} : { shape: prefs.shape }),
      ...(prefs.fill && !hollow() ? { fill: true } : {}),
    };
  }
  const pick = (kind: Tool['kind']) => () => {
    if (kind === 'highlight' && annotator.highlightSelection(prefs.highlight)) return;
    annotator.setTool(annotator.tool()?.kind === kind ? null : make(kind));
  };
  const tools = {
    highlight: button('highlight', strings.highlight, strings.highlightHint, pick('highlight'), true),
    ink: button('ink', strings.draw, strings.drawHint, pick('ink'), true),
    eraser: button('eraser', strings.erase, strings.eraseHint, pick('eraser'), true),
  };

  const remember = () => void chrome.storage.local.set({ pens: prefs });
  function choose(change: Partial<PenPrefs>): void {
    Object.assign(prefs, change);
    const kind = annotator.tool()?.kind;
    // Seçili metin varsa renge basmak onu hemen boyar.
    if (change.highlight) annotator.highlightSelection(change.highlight);
    if (kind) annotator.setTool(make(kind));
  }
  const pickAndRemember = (change: Partial<PenPrefs>) => () => {
    choose(change);
    remember();
  };

  const swatches = (kind: 'highlight' | 'ink') =>
    CHOICES[kind].map((color) => {
      const label = strings.colorNames[color];
      const node = el('button', {
        ...{ type: 'button', className: 'mdv-swatch', title: label, onclick: pickAndRemember({ [kind]: color }) },
        onmousedown: (event) => event.preventDefault(),
        attrs: { 'aria-label': label },
      });
      node.dataset.color = color;
      node.dataset.kind = kind;
      return node;
    });
  const colors = { highlight: swatches('highlight'), ink: swatches('ink') };

  const picker = el('input', {
    type: 'color',
    value: prefs.custom,
    // Tıklamak son seçilen rengi hemen kullanır; tarayıcının renk penceresi de açılır.
    onclick: () => pickAndRemember({ ink: prefs.custom })(),
    oninput: () => choose({ ink: picker.value as `#${string}`, custom: picker.value as `#${string}` }),
    onchange: remember,
    attrs: { 'aria-label': strings.customColor },
  });
  const custom = el('label', { className: 'mdv-swatch mdv-custom', title: strings.customColor }, picker);

  const shapes = (['free', 'line', 'arrow', 'rect', 'ellipse'] as const).map((shape) => {
    const label = strings.shapeNames[shape];
    return [shape, button(shape, label, label + strings.shapeHint(shape), pickAndRemember({ shape }))] as const;
  });

  // ---------------------------------------------------------------- kalınlık, opaklık, dolgu

  function slider(name: 'width' | 'opacity', min: number, max: number, step: number, format: (value: number) => string) {
    const value = el('output');
    const input = el('input', {
      ...{ type: 'range', min: String(min), max: String(max), step: String(step) },
      oninput: () => choose({ [name]: Number(input.value) }),
      onchange: remember,
      attrs: { 'aria-label': strings[name] },
    });
    return {
      element: el('label', { className: 'mdv-slider' }, el('span', { textContent: strings[name] }), value, input),
      update() {
        input.value = String(prefs[name]);
        value.textContent = format(prefs[name]);
      },
    };
  }
  const width = slider('width', 1, 24, 1, String);
  const opacity = slider('opacity', 10, 100, 5, strings.percent);
  const fill = el('input', { type: 'checkbox', onchange: () => pickAndRemember({ fill: fill.checked })() });
  const fillRow = el('label', { className: 'mdv-check' }, fill, strings.fill);

  const sample = icon('M8 10h14');
  sample.classList.add('mdv-sample');
  sample.setAttribute('viewBox', '0 0 30 20');
  const stroke = el(
    'button',
    { type: 'button', className: 'mdv-icon mdv-stroke', title: strings.stroke, attrs: { 'aria-label': strings.stroke } },
    sample,
    icon('M7 10l5 5 5-5'),
  );
  const panel = el('div', { className: 'mdv-pen-panel', popover: 'auto' }, width.element, opacity.element, fillRow);
  stroke.popoverTargetElement = panel;
  panel.addEventListener('beforetoggle', () => {
    const box = stroke.getBoundingClientRect();
    panel.style.top = `${box.bottom + 13}px`;
    panel.style.left = `${Math.max(8, Math.min(box.left, innerWidth - PANEL_WIDTH - 8))}px`;
  });
  // Tarayıcı paneli parmak kalkınca kapatır; çizmeye başlar başlamaz çekilsin.
  annotator.layer.addEventListener('pointerdown', () => {
    if (panel.isConnected && panel.matches(':popover-open')) panel.hidePopover();
  });

  const part = (...nodes: Node[]) => el('div', { className: 'mdv-part' }, ...nodes);
  const parts = {
    highlight: [part(...colors.highlight)],
    ink: [part(...shapes.map(([, node]) => node)), part(...colors.ink, custom), part(stroke, panel)],
    eraser: [],
  };
  const options = el('div', { className: 'mdv-group mdv-options' });
  const undo = button('undo', strings.undoNote, strings.undoNote, annotator.undo);
  const redo = button('redo', strings.redoNote, strings.redoNote, annotator.redo);
  const history = el('div', { className: 'mdv-group' }, undo, redo);

  const element = el(
    'div',
    { className: 'mdv-pens', attrs: { role: 'toolbar', 'aria-label': strings.pens } },
    el('div', { className: 'mdv-group' }, ...Object.values(tools)),
    options,
    history,
  );

  const press = (node: HTMLElement, on: boolean) => node.setAttribute('aria-pressed', String(on));
  const tint = (node: HTMLElement | SVGElement, color: InkColor) => {
    if (isColor(color)) node.dataset.color = color;
    else delete node.dataset.color;
    node.style.setProperty('--swatch', isColor(color) ? null : color);
  };
  let shown: Tool['kind'] | null = null;
  function update(): void {
    const kind = annotator.tool()?.kind ?? null;
    for (const [name, node] of Object.entries(tools)) press(node, name === kind);
    if (kind !== shown) {
      shown = kind;
      options.replaceChildren(...(kind ? parts[kind] : []));
    }
    options.hidden = kind === null || kind === 'eraser';
    for (const name of ['highlight', 'ink'] as const) for (const node of colors[name]) press(node, node.dataset.color === prefs[name]);
    custom.style.setProperty('--swatch', prefs.custom);
    custom.toggleAttribute('data-on', isCustom(prefs.ink));
    for (const [shape, node] of shapes) press(node, shape === prefs.shape);
    width.update();
    opacity.update();
    fill.checked = prefs.fill;
    fillRow.hidden = hollow();
    tint(sample, prefs.ink);
    sample.style.strokeWidth = String(Math.min(prefs.width, 14));
    sample.style.opacity = String(prefs.opacity / 100);
    undo.disabled = !annotator.canUndo();
    redo.disabled = !annotator.canRedo();
    history.hidden = kind === null && undo.disabled && redo.disabled;
  }
  update();
  return { element, update };
}
