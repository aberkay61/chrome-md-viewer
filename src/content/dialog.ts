import { el } from './dom.ts';

export interface Choice {
  id: string;
  label: string;
}

/** Soru sorar ve seçilen butonun kimliğini verir. İlk buton vazgeçmedir; Esc de onu seçer. */
export async function ask(message: string, buttons: Choice[]): Promise<string> {
  return (await open(message, buttons)).id;
}

/** Tek satırlık metin sorar; Enter son butonu seçer. */
export function askText(message: string, value: string, buttons: Choice[]): Promise<{ id: string; value: string }> {
  return open(message, buttons, el('input', { type: 'text', value, spellcheck: false }));
}

function open(message: string, buttons: Choice[], input?: HTMLInputElement): Promise<{ id: string; value: string }> {
  return new Promise((resolve) => {
    const nodes = buttons.map(({ id, label }, i) =>
      el('button', {
        type: i === buttons.length - 1 ? 'submit' : 'button',
        className: i === buttons.length - 1 ? 'mdv-button mdv-primary' : 'mdv-button',
        textContent: label,
        onclick: (event) => {
          event.preventDefault();
          finish(id);
        },
      }),
    );
    const label = input ? el('label', {}, message, input) : el('p', {}, message);
    const dialog = el('dialog', { className: 'mdv-dialog' }, el('form', {}, label, el('div', {}, ...nodes)));
    const finish = (id: string) => {
      dialog.remove();
      resolve({ id, value: input?.value.trim() ?? '' });
    };
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      finish(buttons[0]!.id);
    });
    document.body.append(dialog);
    dialog.showModal();
    if (input) input.select();
    else nodes[0]!.focus();
  });
}
