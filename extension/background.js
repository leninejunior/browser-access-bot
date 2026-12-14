import { snapshot, act, scroll } from './page.js';

const PORT = 47823;
const GROUP_TITLE = 'Maus';
let ws = null;

function connect() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  try { ws = new WebSocket(`ws://127.0.0.1:${PORT}/ext`); } catch { return; }
  ws.onopen = () => { ws.send(JSON.stringify({ type: 'hello', version: chrome.runtime.getManifest().version })); setBadge(true); };
  ws.onclose = () => { ws = null; setBadge(false); setTimeout(connect, 3000); };
  ws.onerror = () => {};
  ws.onmessage = async (ev) => {
    let msg; try { msg = JSON.parse(ev.data); } catch { return; }
    if (msg.type === 'ping') return ws.send(JSON.stringify({ type: 'pong' }));
    if (!msg.id) return;
    try { reply(msg.id, { ok: true, result: await handle(msg.cmd, msg.args || {}) }); }
    catch (e) { reply(msg.id, { ok: false, error: String(e && e.message || e) }); }
  };
}
function reply(id, body) { if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ id, ...body })); }
function setBadge(on) {
  chrome.action.setBadgeText({ text: on ? '' : 'off' });
  chrome.action.setBadgeBackgroundColor({ color: '#999' });
  chrome.storage.session.set({ connected: on });
}

async function mausGroup(windowId) {
  const groups = await chrome.tabGroups.query({ title: GROUP_TITLE, windowId });
  return groups[0] && groups[0].id;
}
async function tabInfo(t) { return { tab: t.id, url: t.url, title: t.title, active: t.active, maus: t.groupId !== -1 && t.groupId === await mausGroup(t.windowId) }; }
async function waitLoad(tabId, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const t = await chrome.tabs.get(tabId);
    if (t.status === 'complete') return t;
    await new Promise((r) => setTimeout(r, 250));
  }
  return chrome.tabs.get(tabId);
}
async function run(tabId, func, args) {
  const [r] = await chrome.scripting.executeScript({ target: { tabId }, func, args, world: 'ISOLATED' });
  if (!r) throw new Error('A página não respondeu.');
  return r.result;
}
async function look(tabId, maxText) {
  const t = await waitLoad(tabId);
  return { tab: tabId, ...(await run(tabId, snapshot, [maxText || 6000])), loading: t.status !== 'complete' };
}

async function handle(cmd, a) {
  switch (cmd) {
    case 'tabs': {
      const tabs = await chrome.tabs.query({});
      return Promise.all(tabs.map(tabInfo));
    }
    case 'open': {
      let tab;
      if (a.tab) tab = await chrome.tabs.update(a.tab, { url: a.url });
      else {
        const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null);
        tab = await chrome.tabs.create({ url: a.url, active: false, windowId: win ? win.id : undefined });
        const g = await mausGroup(tab.windowId);
        if (g) await chrome.tabs.group({ groupId: g, tabIds: [tab.id] });
        else { const id = await chrome.tabs.group({ tabIds: [tab.id] }); await chrome.tabGroups.update(id, { title: GROUP_TITLE, color: 'purple' }); }
      }
      await new Promise((r) => setTimeout(r, 300));
      return look(tab.id, a.maxText);
    }
    case 'snapshot': return look(a.tab, a.maxText);
    case 'click':
    case 'type': {
      const r = await run(a.tab, act, [a.ref, cmd, a.text ?? '', !!a.submit]);
      if (!r.ok) throw new Error(r.error);
      await new Promise((res) => setTimeout(res, 600));
      return look(a.tab, a.maxText);
    }
    case 'scroll': return run(a.tab, scroll, [a.dy || 600]);
    case 'back': await chrome.tabs.goBack(a.tab); return look(a.tab, a.maxText);
    case 'close': await chrome.tabs.remove(a.tab); return { closed: a.tab };
    default: throw new Error(`Comando desconhecido: ${cmd}`);
  }
}

chrome.alarms.create('keepalive', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(connect);
chrome.runtime.onStartup.addListener(connect);
chrome.runtime.onInstalled.addListener(connect);
connect();
