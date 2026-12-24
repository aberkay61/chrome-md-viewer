import { strings } from '../shared/strings.ts';

const byId = (id: string) => document.getElementById(id)!;

byId('ready').textContent = strings.ready;
byId('no-access').textContent = strings.noFileAccess;
byId('settings').textContent = strings.openSettings;

void chrome.extension.isAllowedFileSchemeAccess().then((allowed) => {
  byId(allowed ? 'ready' : 'blocked').hidden = false;
});
byId('settings').addEventListener('click', () => {
  void chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });
});
