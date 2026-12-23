// Chat do painel lateral: a mesma conversa do agente, vista de dentro do navegador.
// Cada agente entra por um adaptador:
//   - "maus": a Bot API do OpenMausBot. A conversa é uma conversa de verdade do app, espelhada nos dois lados.
//   - "hook": qualquer agente que receba a mensagem por um endereço local (ex.: uma automação do
//             OpenMausBot) e responda ao painel pela ferramenta painel_responder do servidor MCP.
//             Não precisa de chave nem id: o endereço já é o acesso.
//   - "acp":  qualquer agente que fale o Agent Client Protocol (Claude Code, Codex, Gemini CLI…).
//             Se o agente souber retomar sessão (session/load), a conversa continua de onde parou.
// Configuração em <DIR>/agents.json (permissão 600). Chaves nunca vão para o navegador nem para o registro.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detect, binOf, fullPath } from './detect.js';

const MCP = path.join(path.dirname(fileURLToPath(import.meta.url)), 'mcp.js');
const MAX_MSGS = 300;

export const PRESETS = [
  { kind: 'maus', name: 'Maus', url: 'http://127.0.0.1:8800' },
];

const clean = (s, n = 24) => String(s || '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, n);
const now = () => new Date().toISOString();
const stripNote = (t) => String(t).replace(/^\[Painel aberto na aba [^\]]*\]\n\n/, '');

export function createChat({ dir, emit = () => {}, log = () => {} }) {
  const file = path.join(dir, 'agents.json');
  const stateFile = path.join(dir, 'chat-state.json');
  const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
  const write = (f, v) => { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.writeFileSync(f, JSON.stringify(v, null, 2), { mode: 0o600 }); fs.chmodSync(f, 0o600); };
  let agents = read(file, []);
  const state = read(stateFile, {}); // id -> { thread | sessionId, messages }
  const live = new Map(); // id -> adaptador em uso
  const saveState = () => write(stateFile, state);
  const st = (id) => (state[id] ||= { messages: [] });

  // O que o painel pode ver: nunca a chave.
  const pub = (a) => ({ id: a.id, name: a.name, kind: a.kind, url: a.kind === 'hook' ? undefined : a.url, linked: a.kind === 'hook', botId: a.botId, command: a.command || (a.bin ? [a.bin, ...(a.args || [])].map((x) => (/\s/.test(x) ? JSON.stringify(x) : x)).join(' ') : undefined), auto: !!a.auto, hasKey: !!a.key, busy: !!live.get(a.id)?.busy });
  const list = () => agents.map(pub);

  function push(id, msg, quiet = false) {
    const s = st(id);
    const m = { id: msg.id || crypto.randomUUID(), at: now(), ...msg };
    s.messages.push(m);
    if (s.messages.length > MAX_MSGS) s.messages.splice(0, s.messages.length - MAX_MSGS);
    saveState();
    if (!quiet) emit({ type: 'message', agent: id, message: m });
    return m;
  }
  function replaceAll(id, msgs) {
    const s = st(id);
    const before = JSON.stringify(s.messages.map((m) => [m.role, m.text]));
    s.messages = msgs.slice(-MAX_MSGS);
    if (JSON.stringify(s.messages.map((m) => [m.role, m.text])) === before) return;
    saveState();
    emit({ type: 'history', agent: id, messages: s.messages });
  }
  const setBusy = (id, busy) => { const l = live.get(id); if (l) l.busy = busy; emit({ type: 'busy', agent: id, busy }); };

  // Cada aba tem a sua conversa: a chave é "<agente>@<aba>" (sem aba, só o agente).
  const agentOf = (key) => agents.find((x) => x.id === String(key || '').split('@')[0]);
  const keysOf = (agentId) => [...new Set([...live.keys(), ...Object.keys(state)])].filter((k) => k === agentId || k.startsWith(`${agentId}@`));
  function adapter(a, key = a.id) {
    if (live.has(key)) return live.get(key);
    const c = { ...a, id: key, agentId: a.id };
    const ad = a.kind === 'maus' ? mausAdapter(c) : a.kind === 'hook' ? hookAdapter(c) : a.kind === 'cli' ? cliAdapter(c) : acpAdapter(c);
    live.set(key, ad);
    return ad;
  }
  // O agente precisa saber em que aba o painel está aberto.
  const tabNote = (tab) => tab && tab.tab ? `[Painel aberto na aba ${tab.tab} do navegador${tab.browser ? ` (${tab.browser})` : ''}: "${tab.title || ''}" — ${tab.url || ''}. Quando o pedido for sobre a página, aja nesta aba.]\n\n` : '';

  // ---------- Maus (Bot API do OpenMausBot) ----------
  function mausAdapter(a) {
    const base = `${String(a.url || 'http://127.0.0.1:8800').replace(/\/+$/, '')}/hooks/api/bots/${encodeURIComponent(a.botId)}/messages`;
    const headers = { authorization: `Bearer ${a.key}`, 'content-type': 'application/json' };
    const ad = { busy: false };
    async function fetchHistory() {
      const thread = st(a.id).thread;
      if (!thread) return;
      const r = await fetch(`${base}?thread=${encodeURIComponent(thread)}`, { headers });
      if (r.status === 404) return; // a conversa sumiu do app
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(mausError(r.status, j));
      const msgs = normalizeMaus(j);
      if (msgs) replaceAll(a.id, msgs);
      return j;
    }
    ad.sync = fetchHistory;
    ad.send = async (text, tab) => {
      const s = st(a.id);
      push(a.id, { role: 'user', text });
      text = tabNote(tab) + text;
      setBusy(a.id, true);
      try {
        const body = { message: text, wait: 50, ...(s.thread ? { thread: s.thread } : {}) };
        let r = await fetch(base, { method: 'POST', headers, body: JSON.stringify(body) });
        let j = await r.json().catch(() => ({}));
        // conversa que a API não pode mais continuar: abre outra
        if ((r.status === 404 || r.status === 403) && s.thread) {
          push(a.id, { role: 'system', text: 'A conversa anterior não pode mais ser continuada. Abri uma nova.' });
          delete s.thread; saveState();
          delete body.thread;
          r = await fetch(base, { method: 'POST', headers, body: JSON.stringify(body) });
          j = await r.json().catch(() => ({}));
        }
        if (j.thread && j.thread !== s.thread) { s.thread = j.thread; saveState(); }
        if (r.status === 200) {
          const synced = await fetchHistory().catch(() => null);
          if (!synced && j.reply) push(a.id, { role: 'agent', text: j.reply });
          return;
        }
        if (r.status === 202) {
          if (j.status === 'needs_approval') push(a.id, { role: 'system', text: 'O agente pediu uma aprovação. Responda na conversa dentro do app; a resposta aparece aqui depois.' });
          for (let i = 0; i < 120; i++) { // até 10 min
            await new Promise((ok) => setTimeout(ok, 5000));
            const h = await fetchHistory().catch(() => null);
            const last = st(a.id).messages.at(-1);
            if (h && last && last.role === 'agent' && !(h.status === 'working')) return;
          }
          return;
        }
        throw new Error(mausError(r.status, j));
      } finally { setBusy(a.id, false); }
    };
    ad.stop = () => {};
    return ad;
  }

  // ---------- Hook (endereço local + painel_responder) ----------
  function hookAdapter(a) {
    const ad = { busy: false };
    let timer = null;
    const done = () => { clearTimeout(timer); timer = null; setBusy(a.id, false); };
    ad.send = async (text, tab) => {
      push(a.id, { role: 'user', text });
      setBusy(a.id, true);
      try {
        const r = await fetch(a.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ conversa: a.id, mensagem: text, ...(tab ? { aba: tab } : {}) }) });
        if (!r.ok) throw new Error(`${a.name} não recebeu a mensagem (${r.status}). Confira se o app está aberto.`);
      } catch (e) { done(); throw e; }
      clearTimeout(timer);
      timer = setTimeout(() => { push(a.id, { role: 'system', text: `${a.name} ainda não respondeu. A resposta aparece aqui quando chegar.` }); done(); }, 15 * 60 * 1000);
    };
    ad.reply = (text, final = true) => { push(a.id, { role: 'agent', text }); if (final) done(); };
    ad.cancel = () => done();
    ad.stop = () => clearTimeout(timer);
    return ad;
  }

  // ---------- ACP (Claude Code, Codex, Gemini CLI…) ----------
  function acpAdapter(a) {
    const ad = { busy: false };
    let proc = null; let buf = ''; let seq = 0; let ready = null; let caps = {};
    const waiting = new Map();
    let current = null; // mensagem do agente sendo escrita
    const askPerm = new Map();
    let pending = null; // mensagem da pessoa esperando o agente abrir
    const send = (m) => proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
    const req = (method, params) => new Promise((ok, fail) => { const id = ++seq; waiting.set(id, { ok, fail }); send({ id, method, params }); });

    function onUpdate(u) {
      const k = u.sessionUpdate;
      const text = u.content && u.content.type === 'text' ? u.content.text : '';
      if (k === 'agent_message_chunk' && text) {
        if (!current) current = push(a.id, { role: 'agent', text: '' }, ad.replaying);
        current.text += text; saveState();
        if (!ad.replaying) emit({ type: 'chunk', agent: a.id, id: current.id, text });
      } else if (k === 'user_message_chunk' && text) {
        current = null;
        const last = st(a.id).messages.at(-1);
        if (last && last.role === 'user' && ad.replaying) { last.text = stripNote(last.text + text); saveState(); }
        else push(a.id, { role: 'user', text: stripNote(text) }, ad.replaying);
      } else if (k === 'tool_call') {
        current = null;
        push(a.id, { role: 'tool', id: `t-${u.toolCallId}`, text: u.title || 'ferramenta', status: u.status || 'pending' }, ad.replaying);
      } else if (k === 'tool_call_update') {
        const m = st(a.id).messages.find((x) => x.id === `t-${u.toolCallId}`);
        if (m) { if (u.status) m.status = u.status; if (u.title) m.text = u.title; saveState(); if (!ad.replaying) emit({ type: 'update', agent: a.id, message: m }); }
      }
    }
    async function onRequest(m) {
      if (m.method === 'session/request_permission') {
        const p = m.params || {};
        const q = push(a.id, { role: 'permission', text: p.toolCall?.title || 'O agente quer fazer uma ação.', options: (p.options || []).map((o) => ({ id: o.optionId, name: o.name, kind: o.kind })) });
        const choice = await new Promise((ok) => askPerm.set(q.id, ok));
        q.answered = choice || 'cancelled'; saveState(); emit({ type: 'update', agent: a.id, message: q });
        return send({ id: m.id, result: { outcome: choice ? { outcome: 'selected', optionId: choice } : { outcome: 'cancelled' } } });
      }
      send({ id: m.id, error: { code: -32601, message: 'não suportado por este cliente' } });
    }
    function start() {
      const PATH = fullPath();
      proc = spawn(a.command, { shell: true, cwd: a.cwd || os.homedir(), env: { ...process.env, PATH }, stdio: ['pipe', 'pipe', 'pipe'] });
      proc.stderr.on('data', (c) => log(`${a.name}: ${String(c).trim().slice(0, 300)}`));
      proc.stdout.on('data', (c) => {
        buf += c; let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (!line) continue;
          let m; try { m = JSON.parse(line); } catch { continue; }
          if (m.id !== undefined && !m.method) { const w = waiting.get(m.id); waiting.delete(m.id); if (w) m.error ? w.fail(new Error(m.error.message || 'erro do agente')) : w.ok(m.result); }
          else if (m.method === 'session/update') onUpdate(m.params?.update || {});
          else if (m.id !== undefined) onRequest(m);
        }
      });
      proc.on('exit', (code) => {
        for (const w of waiting.values()) w.fail(new Error(`${a.name} fechou (código ${code}).`));
        waiting.clear(); proc = null; ready = null;
        if (ad.busy) setBusy(a.id, false);
      });
      proc.on('error', (e) => log(`${a.name}: ${e.message}`));
      return (async () => {
        const init = await req('initialize', { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: 'browser-access-bot', version: '0.6.2' } });
        caps = init.agentCapabilities || {};
        // O agente ganha as ferramentas do navegador, com o próprio nome no grupo de abas.
        let mcpServers = [{ name: 'browser-access-bot', command: process.execPath, args: [MCP, '--name', a.name], env: [] }];
        // Se o agente já tem a extensão na configuração dele, alguns (como o Muse) recusam a segunda cópia. Aí vai sem.
        const dup = (e) => /conflict|already|duplicate/i.test(String(e && e.message || e));
        const open = async (method, params) => {
          try { return await req(method, { ...params, mcpServers }); }
          catch (e) { if (!dup(e) || !mcpServers.length) throw e; log(`${a.name}: já tem a extensão configurada; usando a dele.`); mcpServers = []; return req(method, { ...params, mcpServers }); }
        };
        const s = st(a.id);
        const cwd = a.cwd || os.homedir();
        if (s.sessionId && caps.loadSession) {
          // Enquanto o agente recarrega, o painel continua mostrando a conversa guardada.
          const before = s.messages;
          const finish = (msgs) => { ad.replaying = false; current = null; s.messages = msgs; saveState(); emit({ type: 'history', agent: a.id, messages: s.messages }); };
          try { s.messages = []; ad.replaying = true; ad.before = before; await open('session/load', { sessionId: s.sessionId, cwd }); finish([...s.messages, ...(pending ? [pending] : [])]); return; }
          catch { finish(pending && !before.includes(pending) ? [...before, pending] : before); }
        }
        const r = await open('session/new', { cwd });
        if (s.sessionId) push(a.id, { role: 'system', text: 'Comecei uma sessão nova com o agente.' });
        s.sessionId = r.sessionId; saveState();
      })();
    }
    // Não espera o agente abrir: devolve já a conversa guardada e avisa quando a sessão carregar.
    ad.sync = async () => { if (!ready) ready = start(); ready.catch((e) => log(`${a.name}: ${e.message}`)); };
    ad.messages = () => (ad.replaying ? [...ad.before.filter((m) => m !== pending), ...(pending ? [pending] : [])] : st(a.id).messages);
    ad.send = async (text, tab) => {
      // Mostra a mensagem na hora; abrir o agente pode levar alguns segundos.
      pending = push(a.id, { role: 'user', text }); setBusy(a.id, true);
      try {
        if (!ready) ready = start();
        await ready;
        current = null; pending = null;
        await req('session/prompt', { sessionId: st(a.id).sessionId, prompt: [{ type: 'text', text: tabNote(tab) + text }] });
      } finally { current = null; pending = null; setBusy(a.id, false); }
    };
    ad.answer = (msgId, optionId) => { const f = askPerm.get(msgId); if (f) { askPerm.delete(msgId); f(optionId); } };
    ad.cancel = () => { if (proc && st(a.id).sessionId) send({ method: 'session/cancel', params: { sessionId: st(a.id).sessionId } }); for (const f of askPerm.values()) f(null); askPerm.clear(); };
    ad.stop = () => { if (proc) proc.kill(); };
    return ad;
  }

  // ---------- CLI de uma resposta (Cursor, Qoder, Droid, Kiro…) ----------
  // Cada mensagem roda o comando uma vez. A mensagem vai por variável de ambiente, nunca colada no
  // comando (nada do que se digita no painel vira código no shell).
  function cliAdapter(a) {
    const ad = { busy: false };
    let proc = null;
    const VAR = 'BROWSER_ACCESS_BOT_PROMPT';
    const ref = process.platform === 'win32' ? `"%${VAR}%"` : `"$${VAR}"`;
    const cmdLine = () => {
      const base = a.bin ? [a.bin, ...(a.args || [])].map((x) => JSON.stringify(x)).join(' ') : String(a.command);
      return base.includes('{prompt}') ? base.replaceAll('{prompt}', ref) : `${base} ${ref}`;
    };
    ad.send = async (text, tab) => {
      const before = st(a.id).messages.filter((m) => m.role === 'user' || m.role === 'agent').slice(-10);
      push(a.id, { role: 'user', text });
      setBusy(a.id, true);
      const story = before.length ? `Conversa até agora (para contexto):\n${before.map((m) => `${m.role === 'user' ? 'Pessoa' : 'Você'}: ${m.text}`).join('\n')}\n\nNova mensagem:\n` : '';
      const prompt = tabNote(tab) + story + text;
      try {
        const out = await new Promise((ok, fail) => {
          let so = ''; let se = '';
          proc = spawn(cmdLine(), { shell: true, cwd: a.cwd || os.homedir(), env: { ...process.env, PATH: fullPath(), [VAR]: prompt }, stdio: ['ignore', 'pipe', 'pipe'] });
          const t = setTimeout(() => proc && proc.kill(), 15 * 60 * 1000);
          proc.stdout.on('data', (c) => { so += c; });
          proc.stderr.on('data', (c) => { se += c; });
          proc.on('error', (e) => { clearTimeout(t); fail(e); });
          proc.on('close', (code, sig) => {
            clearTimeout(t); proc = null;
            if (code === 0 && so.trim()) return ok(so.trim());
            if (sig) return fail(new Error(`${a.name} foi interrompido.`));
            fail(new Error(`${a.name} não respondeu (código ${code}). ${(se || so).trim().split('\n').slice(-3).join(' ').slice(0, 400)}`.trim()));
          });
        });
        push(a.id, { role: 'agent', text: out.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '') });
      } finally { setBusy(a.id, false); }
    };
    ad.cancel = () => { if (proc) proc.kill(); };
    ad.stop = () => { if (proc) proc.kill(); };
    return ad;
  }

  // Agentes instalados no computador entram sozinhos no painel. Os que a pessoa tirou não voltam.
  const hiddenFile = path.join(dir, 'hidden-agents.json');
  function autoAdd() {
    const hidden = new Set(read(hiddenFile, []));
    const have = new Set(agents.map(binOf).filter(Boolean));
    let changed = false;
    for (const d of detect()) {
      const b = path.basename(d.bin.replace(/\.(exe|cmd|bat)$/i, ''));
      if (have.has(b) || hidden.has(b)) continue;
      agents.push(d.kind === 'cli'
        ? { id: crypto.randomUUID(), name: d.name, kind: 'cli', bin: d.path, args: d.args, auto: true }
        : { id: crypto.randomUUID(), name: d.name, kind: 'acp', command: d.command, auto: true });
      have.add(b); changed = true;
    }
    if (changed) write(file, agents);
  }

  // ---------- o que o painel pede ----------
  async function handle(op, p = {}) {
    switch (op) {
      case 'agents': {
        try { autoAdd(); } catch (e) { log(`detecção de agentes: ${e.message}`); }
        const found = detect().map((d) => ({ kind: d.kind, name: d.name, command: d.command }));
        return { agents: list(), presets: [...found, ...PRESETS, { kind: 'cli', name: 'Outro CLI', command: '' }] };
      }
      case 'save': {
        const kind = ['maus', 'hook', 'cli'].includes(p.kind) ? p.kind : 'acp';
        const name = clean(p.name) || (kind === 'maus' ? 'Maus' : 'Agente');
        const old = agents.find((x) => x.id === p.id);
        const a = { id: old ? old.id : crypto.randomUUID(), name, kind };
        if (kind === 'hook') {
          a.url = p.url ? String(p.url).trim() : old?.url;
          if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(a.url || '')) throw new Error('O endereço do agente precisa ser local (http://127.0.0.1:…).');
        } else if (kind === 'maus') {
          a.url = String(p.url || 'http://127.0.0.1:8800').trim();
          if (!/^https?:\/\//.test(a.url)) throw new Error('O endereço precisa começar com http:// ou https://');
          a.botId = String(p.botId || '').trim();
          if (!/^[\w-]{8,}$/.test(a.botId)) throw new Error('Informe o id do bot (fica no cartão da Bot API).');
          a.key = p.key ? String(p.key).trim() : old?.key;
          if (!a.key) throw new Error('Cole a chave da Bot API.');
        } else if (kind === 'cli' && old && old.bin && !String(p.command || '').trim()) {
          a.bin = old.bin; a.args = old.args;
          if (p.cwd) a.cwd = String(p.cwd);
        } else {
          a.command = String(p.command || '').trim();
          if (!a.command) throw new Error('Informe o comando que abre o agente.');
          if (p.cwd) a.cwd = String(p.cwd);
        }
        if (old) { for (const k of keysOf(old.id)) { live.get(k)?.stop(); live.delete(k); } agents = agents.map((x) => (x.id === old.id ? a : x)); }
        else agents.push(a);
        write(file, agents);
        return { agents: list() };
      }
      case 'remove': {
        const gone = agents.find((x) => x.id === p.id);
        const b = gone && binOf(gone);
        if (b) { const h = new Set(read(hiddenFile, [])); h.add(b); write(hiddenFile, [...h]); }
        for (const k of keysOf(p.id)) { live.get(k)?.stop(); live.delete(k); delete state[k]; }
        agents = agents.filter((x) => x.id !== p.id);
        write(file, agents); saveState();
        return { agents: list() };
      }
      case 'history': {
        const a = agentOf(p.id);
        if (!a) throw new Error('Agente não encontrado.');
        await adapter(a, p.id).sync?.().catch((e) => log(`${a.name}: ${e.message}`));
        return { messages: live.get(p.id)?.messages?.() || st(p.id).messages, busy: !!live.get(p.id)?.busy };
      }
      case 'send': {
        const a = agentOf(p.id);
        if (!a) throw new Error('Agente não encontrado.');
        const text = String(p.text || '').slice(0, 20000);
        if (!text.trim()) throw new Error('Mensagem vazia.');
        const ad = adapter(a, p.id);
        if (ad.busy) throw new Error(`${a.name} ainda está respondendo.`);
        const tab = p.tab && Number.isInteger(p.tab.tab) ? { tab: p.tab.tab, browser: p.tab.browser, url: String(p.tab.url || '').slice(0, 2000), title: String(p.tab.title || '').slice(0, 300) } : null;
        ad.send(text, tab).catch((e) => push(p.id, { role: 'error', text: e.message }));
        return { ok: true };
      }
      case 'reply': { // vem do agente, pela ferramenta painel_responder
        const a = agentOf(p.id) || agents.find((x) => x.name.toLowerCase() === String(p.id || '').toLowerCase());
        if (!a) throw new Error('Conversa do painel não encontrada.');
        const key = agentOf(p.id) ? String(p.id) : a.id;
        const text = String(p.text || '').slice(0, 50000);
        if (!text.trim()) throw new Error('Resposta vazia.');
        const ad = adapter(a, key);
        if (ad.reply) ad.reply(text, p.final !== false); else push(key, { role: 'agent', text });
        return { ok: true };
      }
      case 'answer': { live.get(p.id)?.answer?.(p.message, p.option); return { ok: true }; }
      case 'cancel': { live.get(p.id)?.cancel?.(); return { ok: true }; }
      case 'new': {
        if (!agentOf(p.id)) throw new Error('Agente não encontrado.');
        live.get(p.id)?.stop(); live.delete(p.id); state[p.id] = { messages: [] }; saveState();
        emit({ type: 'history', agent: p.id, messages: [] });
        return { ok: true };
      }
      case 'tabClosed': { // a aba fechou: encerra os agentes abertos para ela
        for (const k of [...live.keys()].filter((k) => k.endsWith(`@${p.tab}`))) { live.get(k).stop(); live.delete(k); }
        return { ok: true };
      }
      default: throw new Error(`Pedido desconhecido: ${op}`);
    }
  }
  return { handle, stopAll: () => { for (const l of live.values()) l.stop(); } };
}

function mausError(status, j) {
  const why = { 401: 'chave errada', 403: 'a Bot API está desligada para este bot', 409: 'o bot está ocupado', 429: 'muitas mensagens em um minuto', 502: 'o bot não conseguiu responder' }[status];
  return `Maus respondeu ${status}${why ? ` (${why})` : ''}${j && j.error ? `: ${j.error}` : ''}`;
}

// A resposta de GET …/messages?thread= pode vir em formatos diferentes conforme a versão do app.
export function normalizeMaus(j) {
  const arr = Array.isArray(j) ? j : j.messages || j.items || j.history;
  if (!Array.isArray(arr)) return null;
  return arr.map((m, i) => {
    const r = String(m.role || m.from || m.author || m.sender || '').toLowerCase();
    const role = /user|person|human|owner|api/.test(r) ? 'user' : /system/.test(r) ? 'system' : 'agent';
    const text = typeof m.text === 'string' ? m.text : typeof m.content === 'string' ? m.content : typeof m.message === 'string' ? m.message : typeof m.body === 'string' ? m.body : Array.isArray(m.content) ? m.content.map((c) => c.text || '').join('') : '';
    return { id: String(m.id || m.messageId || i), role, text: role === 'user' ? stripNote(text) : text, at: m.at || m.createdAt || m.time || m.timestamp || null };
  }).filter((m) => m.text);
}
