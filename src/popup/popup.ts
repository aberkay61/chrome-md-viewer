const byId = (id: string) => document.getElementById(id)!;

void chrome.extension.isAllowedFileSchemeAccess().then((allowed) => {
  byId(allowed ? 'ready' : 'blocked').hidden = false;
});
byId('settings').addEventListener('click', () => {
  void chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });
});
