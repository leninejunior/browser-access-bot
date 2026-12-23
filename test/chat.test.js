import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createChat, normalizeMaus } from '../bridge/chat.js';

const until = async (f, ms = 5000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = f(); if (v) return v; await new Promise((r) => setTimeout(r, 30)); } throw new Error('demorou'); };
const FAKE = `"${process.execPath}" "${path.resolve('test/fixtures/fake-acp.js')}"`;

test('agente ACP: conversa, ferramentas, permissão e retomada da sessão', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bab-chat-'));
  const events = []; const logs = [];
  let chat = createChat({ dir, emit: (e) => events.push(e), log: (l) => logs.push(l) });
  t.after(() => chat.stopAll());
  const { agents } = await chat.handle('save', { kind: 'acp', name: 'Falso', command: FAKE });
  const id = agents[0].id;
  assert.equal(agents[0].hasKey, false);
  await chat.handle('send', { id, text: 'oi' });
  await until(() => events.some((e) => e.type === 'busy' && e.busy === false));
  let { messages } = await chat.handle('history', { id });
  assert.deepEqual(messages.map((m) => [m.role, m.text]), [['user', 'oi'], ['tool', 'Lendo'], ['agent', 'eco: oi']]);
  assert.equal(messages[1].status, 'completed');
  assert.ok(events.some((e) => e.type === 'chunk' && e.text === 'oi'));
  // o agente recebe as ferramentas do navegador com o próprio nome
  assert.ok(logs.some((l) => l.includes('mcp:browser-access-bot:Falso')));
  // permissão: o painel escolhe
  events.length = 0;
  await chat.handle('send', { id, text: 'pede' });
  const q = await until(() => events.find((e) => e.type === 'message' && e.message.role === 'permission'));
  assert.deepEqual(q.message.options.map((o) => o.name), ['Permitir', 'Recusar']);
  await chat.handle('answer', { id, message: q.message.id, option: 'nao' });
  await until(() => events.some((e) => e.type === 'busy' && e.busy === false));
  ({ messages } = await chat.handle('history', { id }));
  assert.equal(messages.at(-1).text, 'escolheu nao');
  // outro processo da central: retoma a mesma sessão (session/load) em vez de começar do zero
  chat.stopAll();
  chat = createChat({ dir, emit: (e) => events.push(e) });
  events.length = 0;
  await chat.handle('history', { id }); // devolve já o que está guardado
  await until(() => events.some((e) => e.type === 'history')); // e avisa quando a sessão carregar
  ({ messages } = await chat.handle('history', { id }));
  assert.deepEqual(messages.map((m) => [m.role, m.text]), [['user', 'antes'], ['agent', 'lembrado']]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'chat-state.json'), 'utf8'))[id].sessionId, 'S1');
});

test('Maus: espelha a conversa da Bot API e nunca devolve a chave ao painel', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bab-maus-'));
  const thread = []; const seen = [];
  const srv = http.createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c;
    seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, body });
    res.setHeader('content-type', 'application/json');
    if (req.headers.authorization !== 'Bearer CHAVE') { res.statusCode = 401; return res.end('{"error":"Invalid key"}'); }
    if (req.method === 'POST') { const j = JSON.parse(body); thread.push({ role: 'user', text: j.message }, { role: 'assistant', text: `resposta a ${j.message}` }); return res.end(JSON.stringify({ reply: `resposta a ${j.message}`, thread: 'T9' })); }
    return res.end(JSON.stringify({ thread: 'T9', messages: thread }));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  t.after(() => srv.close());
  const url = `http://127.0.0.1:${srv.address().port}`;
  const events = [];
  const chat = createChat({ dir, emit: (e) => events.push(e) });
  await assert.rejects(chat.handle('save', { kind: 'maus', name: 'Maus', url, botId: 'abc12345-x' }), /chave/);
  const { agents } = await chat.handle('save', { kind: 'maus', name: 'Maus', url, botId: 'abc12345-x', key: 'CHAVE' });
  const id = agents[0].id;
  assert.equal(agents[0].hasKey, true);
  assert.ok(!JSON.stringify(agents).includes('CHAVE'));
  assert.equal(fs.statSync(path.join(dir, 'agents.json')).mode & 0o777, 0o600);
  await chat.handle('send', { id, text: 'olá' });
  await until(() => events.some((e) => e.type === 'busy' && e.busy === false));
  let { messages } = await chat.handle('history', { id });
  assert.deepEqual(messages.map((m) => [m.role, m.text]), [['user', 'olá'], ['agent', 'resposta a olá']]);
  // a pessoa escreveu no app: o painel vê na próxima leitura
  thread.push({ role: 'user', text: 'escrito no app' }, { role: 'assistant', text: 'visto' });
  ({ messages } = await chat.handle('history', { id }));
  assert.deepEqual(messages.slice(-2).map((m) => m.text), ['escrito no app', 'visto']);
  // a segunda mensagem continua a mesma conversa
  await chat.handle('send', { id, text: 'de novo' });
  await until(() => seen.filter((s) => s.method === 'POST').length === 2);
  assert.equal(JSON.parse(seen.filter((s) => s.method === 'POST')[1].body).thread, 'T9');
  assert.ok(seen.every((s) => s.url.startsWith('/hooks/api/bots/abc12345-x/messages')));
  // chave trocada pelo painel sem reenviar: continua guardada
  const r = await chat.handle('save', { id, kind: 'maus', name: 'Maus 2', url, botId: 'abc12345-x' });
  assert.equal(r.agents[0].hasKey, true);
});

test('normaliza formatos de histórico do Maus', () => {
  assert.deepEqual(normalizeMaus({ messages: [{ id: 1, from: 'person', content: 'a' }, { id: 2, role: 'bot', text: 'b' }] }).map((m) => [m.role, m.text]), [['user', 'a'], ['agent', 'b']]);
  assert.equal(normalizeMaus({ reply: 'x' }), null);
});

test('agente ligado por endereço local: mensagem sai, resposta volta pelo painel_responder', async () => {
  const http = await import('node:http');
  const got = [];
  const srv = http.createServer(async (req, res) => { let b = ''; for await (const c of req) b += c; got.push(JSON.parse(b)); res.writeHead(200); res.end('{}'); });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bab-hook-'));
  const events = [];
  const chat = createChat({ dir, emit: (e) => events.push(e) });
  await assert.rejects(chat.handle('save', { kind: 'hook', name: 'Maus', url: 'https://exemplo.com/x' }));
  const { agents } = await chat.handle('save', { kind: 'hook', name: 'Maus', url: `http://127.0.0.1:${srv.address().port}/hooks/wh_x/segredo` });
  const a = agents[0];
  assert.equal(a.url, undefined); assert.equal(a.linked, true);
  await chat.handle('send', { id: a.id, text: 'oi' });
  await new Promise((ok) => setTimeout(ok, 100));
  assert.deepEqual(got[0], { conversa: a.id, mensagem: 'oi' });
  assert.ok(events.some((e) => e.type === 'busy' && e.busy === true));
  await chat.handle('reply', { id: a.id, text: 'olhando…', final: false });
  assert.ok(!events.some((e) => e.type === 'busy' && e.busy === false));
  await chat.handle('reply', { id: a.id, text: 'pronto' });
  assert.ok(events.some((e) => e.type === 'busy' && e.busy === false));
  const { messages } = await chat.handle('history', { id: a.id });
  assert.deepEqual(messages.map((m) => [m.role, m.text]), [['user', 'oi'], ['agent', 'olhando…'], ['agent', 'pronto']]);
  assert.ok(!JSON.stringify((await chat.handle('agents')).agents).includes('segredo'));
  chat.stopAll(); srv.close();
});

test('cada aba tem a sua conversa e o agente sabe qual é a aba', async () => {
  const http = await import('node:http');
  const got = [];
  const srv = http.createServer(async (req, res) => { let b = ''; for await (const c of req) b += c; got.push(JSON.parse(b)); res.writeHead(200); res.end('{}'); });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bab-tab-'));
  const chat = createChat({ dir });
  const { agents } = await chat.handle('save', { kind: 'hook', name: 'Maus', url: `http://127.0.0.1:${srv.address().port}/h` });
  const id = agents[0].id;
  await chat.handle('send', { id: `${id}@11`, text: 'resume', tab: { tab: 11, browser: 'chrome', url: 'https://a.com', title: 'A' } });
  await chat.handle('send', { id: `${id}@22`, text: 'traduz', tab: { tab: 22, url: 'https://b.com', title: 'B' } });
  await new Promise((ok) => setTimeout(ok, 100));
  assert.equal(got[0].conversa, `${id}@11`); assert.equal(got[0].aba.tab, 11); assert.equal(got[1].aba.url, 'https://b.com');
  await chat.handle('reply', { id: `${id}@22`, text: 'feito' });
  assert.deepEqual((await chat.handle('history', { id: `${id}@11` })).messages.map((m) => m.text), ['resume']);
  assert.deepEqual((await chat.handle('history', { id: `${id}@22` })).messages.map((m) => m.text), ['traduz', 'feito']);
  await chat.handle('remove', { id });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'chat-state.json'), 'utf8')), {});
  chat.stopAll(); srv.close();
});

test('ACP: a mensagem aparece na hora, antes de o agente abrir, e não some ao retomar', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bab-chat-'));
  let events = [];
  let chat = createChat({ dir, emit: (e) => events.push(e) });
  t.after(() => chat.stopAll());
  const { agents } = await chat.handle('save', { kind: 'acp', name: 'Falso', command: FAKE });
  const id = `${agents[0].id}@7`;
  await chat.handle('send', { id, text: 'um' });
  assert.equal(events.find((e) => e.type === 'message').message.text, 'um'); // sem esperar o processo
  await assert.rejects(chat.handle('send', { id, text: 'dois' }), /ainda está respondendo/);
  await until(() => events.some((e) => e.type === 'busy' && e.busy === false));
  chat.stopAll(); events = [];
  chat = createChat({ dir, emit: (e) => events.push(e) });
  await chat.handle('send', { id, text: 'três' });
  const h = await chat.handle('history', { id });
  assert.equal(h.busy, true);
  assert.equal(h.messages.filter((m) => m.text === 'três').length, 1);
  await until(() => events.some((e) => e.type === 'busy' && e.busy === false));
  const { messages } = await chat.handle('history', { id });
  assert.equal(messages.filter((m) => m.role === 'user' && m.text === 'três').length, 1);
  assert.equal(messages.at(-1).text, 'eco: três');
});

test('CLI de uma resposta: a mensagem vai por variável, nunca vira código no shell, e leva o contexto', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bab-cli-'));
  const events = [];
  const chat = createChat({ dir, emit: (e) => events.push(e) });
  t.after(() => chat.stopAll());
  const fake = `"${process.execPath}" -e "process.stdout.write('eco: ' + process.argv.at(-1))"`;
  const { agents } = await chat.handle('save', { kind: 'cli', name: 'Uma', command: fake });
  const id = agents.find((a) => a.name === 'Uma').id;
  const done = async (n) => until(() => events.filter((e) => e.type === 'busy' && e.busy === false).length >= n);
  await chat.handle('send', { id, text: 'oi $(touch PERIGO) `x`' });
  await done(1);
  await chat.handle('send', { id, text: 'segunda' });
  await done(2);
  const { messages } = await chat.handle('history', { id });
  assert.equal(messages[1].text, 'eco: oi $(touch PERIGO) `x`');
  assert.match(messages[3].text, /Pessoa: oi[\s\S]*Nova mensagem:\nsegunda$/);
  assert.equal(fs.existsSync(path.join(os.homedir(), 'PERIGO')), false);
});

test('agentes instalados entram sozinhos e, se tirados, não voltam', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bab-auto-'));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'bab-bin-'));
  fs.writeFileSync(path.join(bin, 'cursor-agent'), '#!/bin/sh\necho ok\n', { mode: 0o755 });
  const old = process.env.PATH; process.env.PATH = `${bin}${path.delimiter}${old}`;
  try {
    const { detect } = await import('../bridge/detect.js');
    detect({ fresh: true });
    const chat = createChat({ dir });
    let { agents, presets } = await chat.handle('agents');
    const cur = agents.find((a) => a.name === 'Cursor');
    assert.ok(cur && cur.kind === 'cli' && cur.auto);
    assert.ok(presets.some((p) => p.name === 'Cursor'));
    await chat.handle('remove', { id: cur.id });
    ({ agents } = await chat.handle('agents'));
    assert.equal(agents.some((a) => a.name === 'Cursor'), false);
  } finally { process.env.PATH = old; }
});

test('reconhece desafio para humanos na página (sem resolver)', async () => {
  const { challenge } = await import('../extension/page.js');
  const fake = (iframes, sel, text) => ({ querySelectorAll: () => iframes.map((src) => ({ src })), querySelector: (q) => (sel && q.includes(sel) ? {} : null), title: '', body: { innerText: text } });
  globalThis.document = fake(['https://www.google.com/recaptcha/api2/anchor?k=x'], null, '');
  assert.equal(challenge(), 'reCAPTCHA');
  globalThis.document = fake([], '.cf-turnstile', '');
  assert.equal(challenge(), 'Cloudflare');
  globalThis.document = fake([], null, 'Por favor, confirme que você é humano');
  assert.equal(challenge(), 'verificação humana');
  globalThis.document = fake([], null, 'Bem-vindo ao painel');
  assert.equal(challenge(), null);
  delete globalThis.document;
});

test('agente que já tem a extensão configurada: abre a sessão sem mandar outra cópia', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bab-chat-'));
  const events = []; const logs = [];
  const chat = createChat({ dir, emit: (e) => events.push(e), log: (l) => logs.push(l) });
  t.after(() => chat.stopAll());
  const { agents } = await chat.handle('save', { kind: 'acp', name: 'Dup', command: `CONFLITO=1 ${FAKE}` });
  await chat.handle('send', { id: agents[0].id, text: 'oi' });
  await until(() => events.some((e) => e.type === 'busy' && e.busy === false));
  const { messages } = await chat.handle('history', { id: agents[0].id });
  assert.equal(messages.at(-1).text, 'eco: oi');
  assert.ok(logs.some((l) => l.includes('mcp:nenhum')));
});
