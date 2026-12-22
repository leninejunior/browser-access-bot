// Painel lateral: conversa com o agente escolhido. Tudo passa pela extensão até a central no computador.
const $ = (id) => document.getElementById(id);
let port = null; let seq = 0;
const waits = new Map();
const PANEL = crypto.randomUUID(); // vários painéis abertos: cada pedido precisa de um número só dele
const queues = new Map(); // conversa -> mensagens escritas enquanto o agente respondia
// Este painel pertence a uma aba: a conversa é "<agente>@<aba>".
const TAB = Number(new URLSearchParams(location.search).get('tab')) || null;
const BROWSER = /Edg\//.test(navigator.userAgent) ? 'edge' : 'chrome';
const conv = (agentId) => (TAB ? `${agentId}@${TAB}` : agentId);
let agents = []; let presets = []; let current = null; let messages = []; let busy = false; let ctx = null;

function connectPort() {
  port = chrome.runtime.connect({ name: 'panel' });
  port.onMessage.addListener(onPort);
  port.onDisconnect.addListener(() => { for (const w of waits.values()) w.fail(new Error('A extensão reiniciou.')); waits.clear(); setTimeout(() => { connectPort(); loadAgents(); }, 500); });
}
function call(op, params) {
  return new Promise((ok, fail) => { const cid = `${PANEL}-${++seq}`; waits.set(cid, { ok, fail }); port.postMessage({ cid, op, params }); setTimeout(() => { if (waits.delete(cid)) fail(new Error('Sem resposta da central.')); }, 70000); });
}
function onPort(m) {
  if (m.type === 'status') { $('dot').classList.toggle('on', m.connected); $('dot').title = m.connected ? 'Central conectada' : 'Central desligada'; if (m.connected) loadAgents(); return; }
  if (m.type === 'chat') { const w = waits.get(m.cid); waits.delete(m.cid); if (w) m.ok ? w.ok(m.result) : w.fail(new Error(m.error)); return; }
  if (m.type === 'chat-event') onEvent(m.event);
}
function onEvent(e) {
  if (!current || e.agent !== conv(current)) return;
  if (e.type === 'message') { if (!messages.some((x) => x.id === e.message.id)) messages.push(e.message); render(); }
  else if (e.type === 'chunk') { const x = messages.find((y) => y.id === e.id); if (x) { x.text += e.text; render(); } }
  else if (e.type === 'update') { const i = messages.findIndex((y) => y.id === e.message.id); if (i >= 0) messages[i] = e.message; render(); }
  else if (e.type === 'history') { messages = e.messages; render(); }
  else if (e.type === 'busy') { busy = e.busy; renderBusy(); flush(); }
}

// ---------- mensagens ----------
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function md(text) {
  const parts = String(text).split(/```(?:\w*)\n?([\s\S]*?)```/g);
  return parts.map((p, i) => i % 2 ? `<pre><code>${esc(p)}</code></pre>` : esc(p)
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>')).join('');
}
function render() {
  const box = $('msgs');
  const atEnd = box.parentElement.scrollHeight - box.parentElement.scrollTop - box.parentElement.clientHeight < 60;
  box.innerHTML = '';
  for (const m of messages) {
    const d = document.createElement('div');
    d.className = `m ${m.role}`;
    if (m.role === 'agent') d.innerHTML = md(m.text);
    else if (m.role === 'tool') d.textContent = `${m.text}${m.status === 'completed' ? ' ✓' : m.status === 'failed' ? ' ✗' : '…'}`;
    else if (m.role === 'permission') {
      d.textContent = m.text;
      if (m.answered) { const s = document.createElement('div'); s.className = 'typing'; s.textContent = m.answered === 'cancelled' ? 'Recusado.' : 'Respondido.'; d.append(s); }
      else for (const o of m.options || []) { const b = document.createElement('button'); b.textContent = o.name; b.onclick = () => call('answer', { id: conv(current), message: m.id, option: o.id }); d.append(document.createElement('br'), b); }
    } else d.textContent = m.text;
    box.append(d);
  }
  for (const text of queues.get(conv(current)) || []) { const d = document.createElement('div'); d.className = 'm user queued'; d.textContent = text; d.title = 'Na fila: vai quando o agente terminar'; box.append(d); }
  $('empty').hidden = messages.length > 0;
  renderBusy();
  if (atEnd) box.parentElement.scrollTop = box.parentElement.scrollHeight;
}
function renderBusy() {
  $('send').disabled = !current; $('stop').hidden = !busy;
  let t = $('typing');
  if (busy && !t) { t = document.createElement('div'); t.id = 'typing'; t.className = 'typing'; t.textContent = 'Pensando…'; $('msgs').append(t); }
  if (!busy && t) t.remove();
}

// ---------- agentes ----------
async function loadAgents() {
  try { ({ agents, presets } = await call('agents')); } catch (e) { return showErr(e.message); }
  const sel = $('agent');
  const saved = (await chrome.storage.local.get('panelAgent')).panelAgent;
  sel.innerHTML = '';
  for (const a of agents) sel.add(new Option(a.name, a.id));
  if (!agents.length) { sel.add(new Option('Nenhum agente: toque em ⚙', '')); current = null; messages = []; render(); return; }
  const pick = agents.find((a) => a.id === (current || saved)) || agents[0];
  sel.value = pick.id;
  openAgent(pick.id);
}
async function openAgent(id) {
  if (id !== current) { current = id; messages = []; busy = false; render(); }
  chrome.storage.local.set({ panelAgent: id });
  try { const r = await call('history', { id: conv(id) }); if (id === current) { messages = r.messages; busy = r.busy; render(); flush(); } }
  catch (e) { showErr(e.message); }
}
function showErr(text) { messages.push({ id: `e${Date.now()}`, role: 'error', text }); render(); }

// Espelho: enquanto o painel está aberto, puxa o que foi escrito no app do agente.
setInterval(async () => {
  if (!current || busy || document.hidden || !port) return;
  const a = agents.find((x) => x.id === current);
  if (!a || a.kind !== 'maus') return;
  try { const r = await call('history', { id: conv(current) }); if (a.id === current && JSON.stringify(r.messages.map((m) => m.text)) !== JSON.stringify(messages.map((m) => m.text))) { messages = r.messages; render(); } } catch {}
}, 4000);

// ---------- enviar ----------
async function send() {
  const text = $('input').value.trim();
  if (!text) return;
  if (!current) return showErr('Escolha um agente primeiro.');
  const full = ctx && ctx.selection ? `${text}\n\n[Texto selecionado na página:\n${ctx.selection}]` : text;
  $('input').value = ''; clearCtx();
  const key = conv(current);
  queues.set(key, [...(queues.get(key) || []), full]);
  render(); $('chat').scrollTop = $('chat').scrollHeight;
  flush();
}
// Manda a próxima da fila. Se falhar, o texto volta para a caixa.
async function flush() {
  if (!current || busy) return;
  const key = conv(current); const q = queues.get(key);
  if (!q || !q.length) return;
  const text = q[0];
  busy = true; renderBusy();
  let tab = null;
  if (TAB) { try { const t = await chrome.tabs.get(TAB); tab = { tab: TAB, browser: BROWSER, url: t.url, title: t.title }; } catch {} }
  const unqueue = () => { const i = q.indexOf(text); if (i >= 0) q.splice(i, 1); };
  try { const sent = call('send', { id: key, text, tab }); unqueue(); await sent; }
  catch (e) {
    unqueue();
    if (key !== conv(current)) return;
    busy = false; const rest = q.splice(0); $('input').value = [text, ...rest, $('input').value].filter(Boolean).join('\n'); showErr(e.message);
  }
}
$('send').onclick = send;
$('input').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
$('stop').onclick = () => call('cancel', { id: conv(current) }).catch(() => {});
$('agent').onchange = (e) => e.target.value && openAgent(e.target.value);
$('newChat').onclick = async () => { if (current && confirm('Começar uma conversa nova com este agente aqui no painel?')) { await call('new', { id: conv(current) }).catch((e) => showErr(e.message)); messages = []; render(); } };
$('attach').onclick = async () => {
  try { ctx = await call('page', { tab: TAB }); $('ctxText').textContent = ctx.selection ? '📎 texto selecionado' : '📎 nada selecionado: o agente já sabe qual é a aba'; $('ctx').hidden = false; }
  catch (e) { showErr(e.message); }
};
function clearCtx() { ctx = null; $('ctx').hidden = true; }
$('ctxX').onclick = clearCtx;

// ---------- configurações ----------
const form = $('form');
function showSettings(on) { $('settings').hidden = !on; $('chat').hidden = on; $('composer').hidden = on; if (on) renderSettings(); }
$('gear').onclick = () => showSettings($('settings').hidden);
$('cancelForm').onclick = () => showSettings(false);
function kindView() { const k = form.elements.kind.value; form.querySelector('.maus').hidden = k !== 'maus'; form.querySelector('.acp').hidden = k !== 'acp' && k !== 'cli'; form.querySelector('.cli-hint').hidden = k !== 'cli'; }
form.elements.kind.onchange = kindView;
function fill(a) {
  form.reset(); form.elements.id.value = a.id || ''; form.elements.kind.value = a.kind; form.elements.name.value = a.name || '';
  form.elements.url.value = a.url || 'http://127.0.0.1:8800'; form.elements.botId.value = a.botId || ''; form.elements.command.value = a.command || ''; form.elements.cwd.value = a.cwd || '';
  form.elements.key.placeholder = a.hasKey ? 'chave guardada; cole outra para trocar' : 'cole aqui; ela fica só no seu computador';
  $('formTitle').textContent = a.id ? `Editar ${a.name}` : 'Adicionar agente'; $('formErr').textContent = ''; kindView();
}
function renderSettings() {
  const ul = $('list'); ul.innerHTML = '';
  for (const a of agents) {
    const li = document.createElement('li');
    li.innerHTML = `<span>${esc(a.name)} <small>${a.linked ? 'ligado automaticamente' : a.kind === 'maus' ? 'Maus' : a.kind === 'cli' ? 'CLI' : 'ACP'}${a.auto ? ' · achado no computador' : ''}</small></span>`;
    const ed = document.createElement('button'); ed.textContent = 'Editar'; ed.onclick = () => fill(a); ed.hidden = !!a.linked;
    const rm = document.createElement('button'); rm.textContent = 'Tirar'; rm.onclick = async () => { if (confirm(`Tirar ${a.name} do painel?`)) { ({ agents } = await call('remove', { id: a.id })); renderSettings(); loadAgents(); } };
    li.append(ed, rm); ul.append(li);
  }
  const pr = $('presets'); pr.innerHTML = '';
  for (const p of presets) { const b = document.createElement('button'); b.type = 'button'; b.textContent = `+ ${p.name}`; b.onclick = () => fill(p); pr.append(b); }
  if (!form.elements.name.value) fill(presets[0] || { kind: 'maus' });
}
form.onsubmit = async (e) => {
  e.preventDefault();
  const p = Object.fromEntries(new FormData(form));
  try { ({ agents } = await call('save', p)); form.elements.key.value = ''; showSettings(false); loadAgents(); }
  catch (err) { $('formErr').textContent = err.message; }
};

// O título do painel mostra de qual aba ele é.
async function showTab() { if (!TAB) return; try { const t = await chrome.tabs.get(TAB); document.title = t.title || 'Chat'; $('empty').textContent = `Esta conversa é só desta aba (${t.title || t.url}). O agente sabe qual é a página e age nela.`; } catch {} }
if (TAB) chrome.tabs.onUpdated.addListener((id, ch) => { if (id === TAB && ch.title) showTab(); });
showTab();
connectPort();
loadAgents();
