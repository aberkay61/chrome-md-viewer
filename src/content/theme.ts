import { el, icon } from './dom.ts';
import { strings } from '../shared/strings.ts';

type Theme = 'light' | 'dark';

const SUN = ['M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4'];
const MOON = ['M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z'];

const systemDark = matchMedia('(prefers-color-scheme: dark)');

/** Kayıtlı temayı uygular; kayıt yoksa sistem ayarını izler. */
export async function applyTheme(): Promise<void> {
  const { theme } = await chrome.storage.local.get<{ theme?: Theme }>('theme');
  if (theme) return set(theme);
  const follow = () => {
    if (!chosen) set(systemDark.matches ? 'dark' : 'light');
  };
  systemDark.addEventListener('change', follow);
  follow();
}

/** Kullanıcı bu sayfada bir tema seçtiyse sistem değişikliği onu ezmez. */
let chosen = false;
let button: HTMLButtonElement | undefined;

export function themeButton(): HTMLButtonElement {
  button = el('button', {
    type: 'button',
    className: 'mdv-icon mdv-theme',
    onclick: () => {
      chosen = true;
      const theme = current() === 'dark' ? 'light' : 'dark';
      set(theme);
      void chrome.storage.local.set({ theme });
    },
  });
  label();
  return button;
}

const current = () => document.documentElement.dataset.theme as Theme;

function set(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  label();
}

function label(): void {
  if (!button) return;
  const text = current() === 'dark' ? strings.toLight : strings.toDark;
  button.title = text;
  button.setAttribute('aria-label', text);
  button.replaceChildren(icon(...(current() === 'dark' ? SUN : MOON)));
}
