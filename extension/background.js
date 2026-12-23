import { snapshot, act, attach, scroll, locate, hasText, challenge, banner } from './page.js';
import { Monitor, redact } from './monitor.js';

const PORT = 47823;
const DEFAULT_AGENT = 'Maus';
const COLORS = ['blue', 'green', 'orange', 'cyan', 'pink', 'red', 'yellow', 'grey'];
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
    if (msg.type === 'chat') { const p = chatWait.get(msg.cid); chatWait.delete(msg.cid); if (p) p.postMessage(msg); return; }
    if (msg.type === 'chat-event') { for (const p of panels) p.postMessage(msg); return; }
    if (!msg.id) return;
    try { reply(msg.id, { ok: true, result: await handle(msg.cmd, msg.args || {}, cleanAgent(msg.agent)) }); }
    catch (e) { reply(msg.id, { ok: false, error: String(e && e.message || e) }); }
  };
}
function reply(id, body) { if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ id, ...body })); }
// Painel lateral: o chat com o agente. O painel fala com a extensão; a extensão leva até a central no Mac.
const panels = new Set();
const chatWait = new Map();
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'panel') return;
  panels.add(port);
  port.postMessage({ type: 'status', connected: !!(ws && ws.readyState === WebSocket.OPEN) });
  port.onDisconnect.addListener(() => { panels.delete(port); for (const [k, p] of chatWait) if (p === port) chatWait.delete(k); });
  port.onMessage.addListener(async (m) => {
    if (m.op === 'page') {
      try { port.postMessage({ type: 'chat', cid: m.cid, ok: true, result: await pageContext(m.params && m.params.tab) }); }
      catch (e) { port.postMessage({ type: 'chat', cid: m.cid, ok: false, error: String(e.message || e) }); }
      return;
    }
    if (!ws || ws.readyState !== WebSocket.OPEN) { connect(); for (let i = 0; i < 25 && !(ws && ws.readyState === WebSocket.OPEN); i++) await new Promise((r) => setTimeout(r, 200)); }
    if (!ws || ws.readyState !== WebSocket.OPEN) { return port.postMessage({ type: 'chat', cid: m.cid, ok: false, error: 'A central no computador não está rodando. Abra uma conversa no seu agente ou rode "npx browser-access-bot-serve".' }); }
    chatWait.set(m.cid, port);
    ws.send(JSON.stringify({ type: 'chat', cid: m.cid, op: m.op, params: m.params || {} }));
  });
});
// A aba que a pessoa está vendo: endereço, título e o texto que ela selecionou. Só quando ela pede.
async function pageContext(tabId) {
  const t = tabId ? await chrome.tabs.get(tabId).catch(() => null) : (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
  if (!t) throw new Error('Nenhuma aba aberta.');
  let selection = '';
  try { const [r] = await chrome.scripting.executeScript({ target: { tabId: t.id }, func: () => String(getSelection() || '').slice(0, 4000) }); selection = r && r.result || ''; } catch {}
  return { tab: t.id, url: t.url, title: t.title, selection };
}
// Um painel por aba: o ícone abre o chat só na aba onde foi clicado; trocar de aba esconde,
// voltar mostra de novo, e cada aba tem a sua conversa.
chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
chrome.sidePanel?.setOptions({ enabled: false }).catch(() => {});
chrome.action.onClicked.addListener((tab) => {
  if (!chrome.sidePanel || !tab.id) return;
  chrome.sidePanel.setOptions({ tabId: tab.id, path: `sidepanel.html?tab=${tab.id}`, enabled: true });
  chrome.sidePanel.open({ tabId: tab.id }).catch(() => {});
});
chrome.tabs.onRemoved.addListener((tabId) => {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'chat', cid: `closed-${tabId}`, op: 'tabClosed', params: { tab: tabId } }));
});

function setBadge(on) {
  for (const p of panels) p.postMessage({ type: 'status', connected: on });
  chrome.action.setBadgeText({ text: on ? '' : 'off' });
  chrome.action.setBadgeBackgroundColor({ color: '#999' });
  chrome.storage.session.set({ connected: on });
}

// Cada bot tem o seu grupo de abas, com o nome dele. Só ele mexe nas abas do grupo dele.
function cleanAgent(a) { const n = String(a || '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 24); return n || DEFAULT_AGENT; }
function colorOf(agent) {
  if (agent === DEFAULT_AGENT) return 'purple';
  let h = 0; for (const c of agent) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
}
async function knownAgents() { return (await chrome.storage.local.get('agents')).agents || [DEFAULT_AGENT]; }
async function remember(agent) { const list = await knownAgents(); if (!list.includes(agent)) await chrome.storage.local.set({ agents: [...list, agent] }); }
async function agentGroup(windowId, agent) {
  const groups = await chrome.tabGroups.query({ title: agent, windowId });
  return groups[0] && groups[0].id;
}
async function ownerOf(t, titles) {
  if (t.groupId === -1) return null;
  const title = titles ? titles.get(t.groupId) : (await chrome.tabGroups.get(t.groupId).catch(() => ({}))).title;
  return (await knownAgents()).includes(title) ? title : null;
}
async function tabInfo(t, agent, titles) {
  const owner = await ownerOf(t, titles);
  return { tab: t.id, url: t.url, title: t.title, active: t.active, owner, mine: owner === agent, maus: owner === DEFAULT_AGENT };
}
// Ler (retrato, print) pode em qualquer aba; mexer, só nas suas ou nas da própria pessoa (fora de grupo de bot).
const READ_ONLY = new Set(['snapshot', 'screenshot', 'wait']);
async function guard(cmd, a, agent) {
  if (!a.tab || READ_ONLY.has(cmd)) return;
  const owner = await ownerOf(await chrome.tabs.get(a.tab));
  if (owner && owner !== agent) throw new Error(`A aba ${a.tab} é do ${owner}: só ele mexe nela. Abra uma aba sua com chrome_open.`);
}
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
  const c = await run(tabId, challenge, []).catch(() => null);
  return { tab: tabId, ...(await run(tabId, snapshot, [maxText || 6000])), loading: t.status !== 'complete', ...(c ? { challenge: c } : {}) };
}

// Controle completo pelo depurador do Chrome (o mesmo protocolo do Playwright): cliques e teclas
// verdadeiros, print de aba em segundo plano e execução de código. Se falhar, cai no modo simples.
const attached = new Set();
const monitors = new Map();
const forget = (id) => { attached.delete(id); monitors.delete(id); };
chrome.debugger.onDetach.addListener((src) => forget(src.tabId));
chrome.tabs.onRemoved.addListener(forget);
chrome.debugger.onEvent.addListener((src, method, params) => { monitors.get(src.tabId)?.event(method, params); });
async function cdp(tabId, method, params = {}) {
  if (!attached.has(tabId)) {
    await chrome.debugger.attach({ tabId }, '1.3');
    attached.add(tabId);
    await chrome.debugger.sendCommand({ tabId }, 'Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
  }
  return chrome.debugger.sendCommand({ tabId }, method, params);
}
// Grava console e rede da aba, só depois que um bot pede. Devolve true se começou agora.
async function watch(tabId) {
  if (monitors.has(tabId)) return false;
  await cdp(tabId, 'Page.enable');
  monitors.set(tabId, new Monitor((requestId) => cdp(tabId, 'Network.getResponseBody', { requestId })));
  try { for (const d of ['Network', 'Runtime', 'Log']) await cdp(tabId, `${d}.enable`); }
  catch (e) { monitors.delete(tabId); throw e; }
  return true;
}
async function errorReport(tabId, started) {
  const m = monitors.get(tabId);
  if (!m) throw new Error('A gravação parou: a depuração desta aba foi cancelada no navegador.');
  const r = await m.report();
  const t = await chrome.tabs.get(tabId);
  const blank = await run(tabId, () => !(document.body && document.body.innerText.trim()), []).catch(() => false);
  return { tab: tabId, title: redact(t.title), url: redact(t.url), loading: t.status !== 'complete', blank, started, ...r };
}
const KEYS = { Enter: [13, '\r'], Tab: [9, '\t'], Escape: [27, ''], Backspace: [8, ''], Delete: [46, ''], ArrowUp: [38, ''], ArrowDown: [40, ''], ArrowLeft: [37, ''], ArrowRight: [39, ''], PageDown: [34, ''], PageUp: [33, ''], Home: [36, ''], End: [35, ''], Space: [32, ' '] };
async function key(tabId, name) {
  const [code, text] = KEYS[name] || [name.toUpperCase().charCodeAt(0), name];
  const base = { key: name === 'Space' ? ' ' : name, code: name, windowsVirtualKeyCode: code };
  await cdp(tabId, 'Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', text: text || undefined, ...base });
  await cdp(tabId, 'Input.dispatchKeyEvent', { type: 'keyUp', ...base });
}
async function realClick(tabId, ref) {
  const p = await run(tabId, locate, [ref, false]);
  if (!p.ok) throw new Error(p.error);
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased'])
    await cdp(tabId, 'Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
}
async function realType(tabId, ref, text, submit) {
  const p = await run(tabId, locate, [ref, true]);
  if (!p.ok) throw new Error(p.error);
  if (p.tag === 'SELECT') { const r = await run(tabId, act, [ref, 'type', text, false]); if (!r.ok) throw new Error(r.error); return; }
  await cdp(tabId, 'Input.insertText', { text });
  if (submit) await key(tabId, 'Enter');
}
// A aba do Maus nunca rouba o lugar da aba que a pessoa estava vendo.
const restoreTo = new Map();
// Só nos segundos logo depois de uma ação do Maus: se a pessoa clicar na aba depois, ela fica.
function keepBack(tabId, prevId) { if (prevId) restoreTo.set(tabId, { prev: prevId, until: Date.now() + 4000 }); }
function touch(tabId) { const r = restoreTo.get(tabId); if (r) r.until = Date.now() + 4000; }
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  const r = restoreTo.get(tabId);
  if (!r || Date.now() > r.until) return;
  await sleep(50);
  chrome.tabs.update(r.prev, { active: true }).catch(() => restoreTo.delete(tabId));
});
chrome.tabs.onRemoved.addListener((id) => restoreTo.delete(id));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function handle(cmd, a, agent) {
  await guard(cmd, a, agent);
  if (a.tab) touch(a.tab);
  switch (cmd) {
    case 'tabs': {
      const [tabs, groups] = await Promise.all([chrome.tabs.query({}), chrome.tabGroups.query({})]);
      const titles = new Map(groups.map((g) => [g.id, g.title]));
      return Promise.all(tabs.map((t) => tabInfo(t, agent, titles)));
    }
    case 'open': {
      let tab;
      if (a.tab) tab = await chrome.tabs.update(a.tab, { url: a.url });
      else {
        const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null);
        const [prev] = await chrome.tabs.query({ active: true, windowId: win ? win.id : chrome.windows.WINDOW_ID_CURRENT });
        tab = await chrome.tabs.create({ url: a.url, active: false, windowId: win ? win.id : undefined });
        keepBack(tab.id, prev && prev.id);
        await remember(agent);
        const g = await agentGroup(tab.windowId, agent);
        if (g) await chrome.tabs.group({ groupId: g, tabIds: [tab.id] });
        else { const id = await chrome.tabs.group({ tabIds: [tab.id] }); await chrome.tabGroups.update(id, { title: agent, color: colorOf(agent) }); }
      }
      await sleep(300);
      const now = await chrome.tabs.get(tab.id);
      if (now.active && restoreTo.get(tab.id)) await chrome.tabs.update(restoreTo.get(tab.id).prev, { active: true }).catch(() => {});
      return look(tab.id, a.maxText);
    }
    case 'snapshot': return look(a.tab, a.maxText);
    case 'click':
    case 'type': {
      try {
        if (cmd === 'click') await realClick(a.tab, a.ref); else await realType(a.tab, a.ref, a.text ?? '', !!a.submit);
      } catch (e) {
        if (/não existe mais/.test(e.message)) throw e;
        const r = await run(a.tab, act, [a.ref, cmd, a.text ?? '', !!a.submit]);
        if (!r.ok) throw new Error(r.error);
      }
      await sleep(700);
      return look(a.tab, a.maxText);
    }
    case 'upload': {
      const r = await run(a.tab, attach, [a.selector || 'input[type=file]', a.files]);
      if (!r.ok) throw new Error(r.error);
      await sleep(1500);
      return look(a.tab, a.maxText);
    }
    case 'press': { await key(a.tab, a.key); await sleep(500); return look(a.tab, a.maxText); }
    case 'screenshot': {
      const r = await cdp(a.tab, 'Page.captureScreenshot', { format: 'jpeg', quality: 70, fromSurface: true, captureBeyondViewport: !!a.fullPage });
      return { data: r.data, mimeType: 'image/jpeg' };
    }
    case 'errors': {
      const started = await watch(a.tab);
      const r = await errorReport(a.tab, started);
      if (a.clear) monitors.get(a.tab)?.clear();
      return r;
    }
    case 'check': {
      await watch(a.tab);
      const m = monitors.get(a.tab);
      m.clear();
      if (a.url) await chrome.tabs.update(a.tab, { url: a.url }); else await cdp(a.tab, 'Page.reload');
      await sleep(500);
      await waitLoad(a.tab);
      // Depois de carregar, espera a rede acalmar: é quando as telas buscam os dados.
      const end = Date.now() + Math.min(Math.max(a.wait || 8000, 1000), 25000);
      while (Date.now() < end && !m.idle(1000)) await sleep(200);
      const report = await errorReport(a.tab, false);
      const shot = await cdp(a.tab, 'Page.captureScreenshot', { format: 'jpeg', quality: 70, fromSurface: true, captureBeyondViewport: !!a.fullPage });
      return { report, data: shot.data, mimeType: 'image/jpeg' };
    }
    case 'eval': {
      const r = await cdp(a.tab, 'Runtime.evaluate', { expression: a.expression, returnByValue: true, awaitPromise: true, userGesture: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    }
    case 'wait': {
      const end = Date.now() + Math.min(a.timeout || 10000, 50000);
      while (Date.now() < end) { if (await run(a.tab, hasText, [a.text]).catch(() => false)) return look(a.tab, a.maxText); await sleep(400); }
      throw new Error(`O texto "${a.text}" não apareceu.`);
    }
    case 'handoff': {
      // Chama a pessoa para um passo que só ela faz (CAPTCHA, login, código) e espera ela terminar.
      const msg = String(a.message || 'resolva a verificação desta página e clique em Pronto.').slice(0, 200);
      const end = Date.now() + Math.min(Math.max(a.timeout || 240000, 10000), 280000);
      const startC = await run(a.tab, challenge, []).catch(() => null);
      chrome.action.setBadgeText({ tabId: a.tab, text: '!' }); chrome.action.setBadgeBackgroundColor({ tabId: a.tab, color: '#5b21b6' });
      const t0 = await chrome.tabs.get(a.tab);
      if (t0.groupId > -1) await chrome.tabGroups.update(t0.groupId, { collapsed: false }).catch(() => {});
      if (chrome.notifications) {
        const nid = `handoff-${a.tab}`;
        handoffTabs.set(nid, a.tab);
        chrome.notifications.create(nid, { type: 'basic', iconUrl: 'icon128.png', title: `${agent || DEFAULT_AGENT} precisa de você`, message: `${msg}\nAba: ${t0.title || t0.url}`, priority: 2, requireInteraction: true });
      }
      let why = null;
      await run(a.tab, banner, [false]).catch(() => {}); // faixa velha de outra espera não conta como clique
      try {
        while (Date.now() < end) {
          const b = await run(a.tab, banner, [true, agent || DEFAULT_AGENT, msg]).catch(() => null);
          if (b === 'done') { why = 'a pessoa clicou em Pronto'; break; }
          if (startC) {
            const c = await run(a.tab, challenge, []).catch(() => 'carregando');
            if (!c) { await sleep(1500); if (!(await run(a.tab, challenge, []).catch(() => 'x'))) { why = 'o desafio sumiu da página'; break; } }
          }
          await sleep(1500);
        }
      } finally {
        chrome.action.setBadgeText({ tabId: a.tab, text: '' }).catch(() => {});
        if (chrome.notifications) chrome.notifications.clear(`handoff-${a.tab}`);
        if (why) await run(a.tab, banner, [false]).catch(() => {});
      }
      const page = await look(a.tab, a.maxText);
      return { ...page, handoff: why ? { done: true, why } : { done: false, why: 'a pessoa ainda não terminou; a faixa continua na página. Chame de novo para esperar mais.' } };
    }
    case 'scroll': return run(a.tab, scroll, [a.dy || 600]);
    case 'back': await chrome.tabs.goBack(a.tab); return look(a.tab, a.maxText);
    case 'reload': setTimeout(() => chrome.runtime.reload(), 200); return { reloading: true };
    case 'focus': restoreTo.delete(a.tab); await chrome.tabs.update(a.tab, { active: true }); return { focused: a.tab };
    case 'close': if (attached.has(a.tab)) await chrome.debugger.detach({ tabId: a.tab }).catch(() => {}); await chrome.tabs.remove(a.tab); return { closed: a.tab };
    default: throw new Error(`Comando desconhecido: ${cmd}`);
  }
}

// Clicar na notificação leva a pessoa até a aba que precisa dela.
const handoffTabs = new Map();
if (chrome.notifications) chrome.notifications.onClicked.addListener(async (nid) => {
  const tab = handoffTabs.get(nid); if (!tab) return;
  restoreTo.delete(tab);
  const t = await chrome.tabs.update(tab, { active: true }).catch(() => null);
  if (t) await chrome.windows.update(t.windowId, { focused: true }).catch(() => {});
});

chrome.alarms.create('keepalive', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(connect);
chrome.runtime.onStartup.addListener(connect);
chrome.runtime.onInstalled.addListener(connect);
connect();
