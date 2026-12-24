import { el } from './dom.ts';

let current: HTMLElement | undefined;

export function clearNotice(): void {
  current?.remove();
}

/** Alt kenarda kısa süre görünen bildirim. */
export function notify(message: string): void {
  clearNotice();
  const toast = el('div', { className: 'mdv-toast', textContent: message, attrs: { role: 'status' } });
  current = toast;
  document.body.append(toast);
  setTimeout(() => toast.remove(), Math.max(2200, message.length * 60));
}
