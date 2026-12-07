/* Unlist – background worker: opens the app and raises the re-scan reminders. Nothing else runs in the background. */
async function openApp(hash) {
  const url = chrome.runtime.getURL('index.html') + (hash || '');
  try {
    const base = chrome.runtime.getURL('index.html');
    let open = null;
    if (chrome.runtime.getContexts) { // Chrome; Firefox has no getContexts, so it falls back to a tab query
      const ctxs = await chrome.runtime.getContexts({ contextTypes: ['TAB'] });
      const c = ctxs.find(c => c.documentUrl && c.documentUrl.startsWith(base));
      if (c && c.tabId >= 0) open = { id: c.tabId, windowId: c.windowId };
    } else {
      const tabs = await chrome.tabs.query({ url: base + '*' });
      if (tabs[0]) open = { id: tabs[0].id, windowId: tabs[0].windowId };
    }
    if (open) { await chrome.tabs.update(open.id, hash ? { active: true, url } : { active: true }); await chrome.windows.update(open.windowId, { focused: true }); return; }
  } catch (e) {}
  chrome.tabs.create({ url });
}
const TAB_ST = new Map(); // tab -> what Unlist is doing there; a page asks for it when it loads, so the bar survives redirects
const putSt = (id, st) => TAB_ST.set(id, st); // memory only: nothing about a person is written to disk. The app page re-sends the status of open guide tabs now and then, so a restarted worker learns it again.
const getSt = async id => TAB_ST.get(id) || null;
chrome.tabs.onRemoved.addListener(id => TAB_ST.delete(id));
/* A guided page (a site opened from Unlist for a removal or a manual step) keeps its bar across navigations and redirects, while the tab stays on that site's own domains. */
const reg = h => String(h || '').toLowerCase().replace(/^www\./, '').split('.').slice(-2).join('.');
chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  const st = await getSt(tabId);
  if (!st || !st.persist || info.status !== 'complete' || !/^https?:/i.test(tab.url || '')) return;
  let host = ''; try { host = new URL(tab.url).hostname; } catch (e) { return; }
  if (!(st.domains || []).some(d => reg(d) === reg(host))) return;
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['js/pirlib.js', 'ext/recipe-scripts.js', 'ext/pir.js'] });
    await chrome.scripting.executeScript({ target: { tabId }, func: s => window.__unlist && window.__unlist.bar(s), args: [st] });
  } catch (e) {}
});
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (!m) return;
  if (m.type === 'unlist-version') reply({ version: chrome.runtime.getManifest().version }); // lets the app page check that the service worker was reloaded too
  else if (m.type === 'unlist-reset') { TAB_ST.clear(); reply({ ok: true }); } // erase everything: forget what the tabs were doing
  else if (m.type === 'unlist-status' && m.tabId != null) putSt(m.tabId, m.st);
  else if (m.type === 'unlist-step' && sender.tab) getSt(sender.tab.id).then(s => { if (s) putSt(sender.tab.id, Object.assign({}, s, { step: m.step })); });
  else if (m.type === 'unlist-status-get') { if (!sender.tab) { reply({ st: null }); return; } getSt(sender.tab.id).then(s => reply({ st: s })); return true; }
  else if (m.type === 'unlist-close' && sender.tab) chrome.tabs.remove(sender.tab.id).catch(() => {});
  else if (m.type === 'unlist-back') openApp();
});
chrome.action.onClicked.addListener(() => openApp());
chrome.runtime.onInstalled.addListener(d => { if (d.reason === 'install') openApp(); });
chrome.alarms.onAlarm.addListener(a => {
  if (a.name.startsWith('unlist-snooze')) { chrome.notifications.create(a.name, { type: 'basic', iconUrl: chrome.runtime.getURL('ext/icon128.png'), title: 'A site is waiting for you', message: 'You asked Unlist to remind you. Click to see what is left.' }); return; }
  const verify = a.name.startsWith('unlist-verify');
  if (a.name !== 'unlist-rescan' && !verify) return;
  chrome.notifications.create('unlist-rescan', { type: 'basic', iconUrl: chrome.runtime.getURL('ext/icon128.png'),
    title: verify ? 'Check that your removals worked' : 'Time for your Unlist re-scan',
    message: verify ? 'A removal request is not a removal. Click to scan again and see which listings are gone.' : 'Data brokers re-list people when they buy fresh records. Click to check your family again.' });
});
chrome.notifications.onClicked.addListener(id => { if (id.startsWith('unlist-snooze')) { chrome.notifications.clear(id); openApp('#scan'); return; } if (id === 'unlist-rescan') { chrome.notifications.clear(id); openApp('#scan'); } });
