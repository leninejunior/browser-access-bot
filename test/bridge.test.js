import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run = async (...a) => (await promisify(execFile)(process.execPath, ['bridge/cli.js', ...a], { env: process.env, encoding: 'utf8' })).stdout;
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'browser-access-bot-'));
const PORT = 47900 + Math.floor(Math.random() * 50);
const ID = 'abcdefghijklmnopabcdefghijklmnop';
process.env.MAUS_CHROME_DIR = DIR;
process.env.MAUS_CHROME_PORT = String(PORT);

const seen = [];
function fakeExtension(origin = `chrome-extension://${ID}`, ua = 'Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36', tabUrl = 'https://x.test/') {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ext`, { headers: { origin, 'user-agent': ua } });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (!m.id) return;
    seen.push(m);
    if (m.cmd === 'open') return ws.send(JSON.stringify({ id: m.id, ok: true, result: { tab: 9, url: m.args.url, title: 'T', elements: [], text: '' } }));
    const result = m.cmd === 'tabs' ? [{ tab: 7, url: tabUrl, title: 'X', active: true, maus: true }] : { echo: m.args };
    ws.send(JSON.stringify({ id: m.id, ok: true, result }));
  };
  return new Promise((res, rej) => { ws.onopen = () => res(ws); ws.onerror = () => rej(new Error('recusado')); setTimeout(() => rej(new Error('timeout ws')), 4000); });
}

function mcp(extraArgs = [], extraEnv = {}) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith('OMB_')) delete env[k];
  Object.assign(env, extraEnv);
  const p = spawn(process.execPath, ['bridge/mcp.js', ...extraArgs], { env, stdio: ['pipe', 'pipe', 'inherit'] });
  let buf = ''; const waiters = new Map();
  p.stdout.on('data', (c) => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiters.get(m.id)?.(m); } });
  let n = 0;
  const req = (method, params) => new Promise((res, rej) => { setTimeout(() => rej(new Error('sem resposta: ' + method)), 8000); const id = ++n; waiters.set(id, res); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  return { p, req };
}

test('duas conversas usam a mesma extensão e a página da web é barrada', async (t) => {
  const a = mcp(); const b = mcp();
  t.after(() => { a.p.kill(); b.p.kill(); });
  const init = await a.req('initialize', { protocolVersion: '2025-06-18' });
  assert.equal(init.result.serverInfo.name, 'browser-access-bot');
  await b.req('initialize', {});
  const ext = await fakeExtension();
  const list = await a.req('tools/list');
  assert.ok(list.result.tools.some((t) => t.name === 'chrome_open'));
  const r = await b.req('tools/call', { name: 'chrome_tabs', arguments: {} });
  assert.match(r.result.content[0].text, /7 \[Maus\] \* X/);
  // origem de página web não conecta como extensão
  await assert.rejects(fakeExtension('https://evil.test'));
  // sem o token, /cmd é recusado
  const res = await fetch(`http://127.0.0.1:${PORT}/cmd`, { method: 'POST', body: '{"cmd":"tabs"}' });
  assert.equal(res.status, 403);
  // outra extensão não toma o lugar da primeira
  await assert.rejects(fakeExtension('chrome-extension://bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'));
  assert.equal((fs.statSync(path.join(DIR, 'token')).mode & 0o777), 0o600);
  // o Edge conecta junto, com a própria extensão, sem derrubar o Chrome
  const EDGE = 'ccccccccccccccccccccccccccccccccc'.slice(0, 32);
  const edge = await fakeExtension(`chrome-extension://${EDGE}`, 'Mozilla/5.0 Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0', 'https://edge.test/');
  const both = await a.req('tools/call', { name: 'chrome_tabs', arguments: {} });
  assert.match(both.result.content[0].text, /## Chrome[\s\S]*x\.test[\s\S]*## Edge[\s\S]*edge\.test/);
  const onlyEdge = await b.req('tools/call', { name: 'chrome_tabs', arguments: { browser: 'edge' } });
  assert.match(onlyEdge.result.content[0].text, /edge\.test/);
  assert.doesNotMatch(onlyEdge.result.content[0].text, /x\.test/);
  // outra extensão no Edge também é barrada
  await assert.rejects(fakeExtension('chrome-extension://dddddddddddddddddddddddddddddddd', 'Mozilla/5.0 Edg/131.0.0.0'));
  const cfg = JSON.parse(fs.readFileSync(path.join(DIR, 'config.json'), 'utf8'));
  assert.deepEqual(cfg.extensionIds, { chrome: ID, edge: EDGE });
  // cada bot leva o próprio nome: --name, o nome do app ao conectar, ou o app Maus
  const c = mcp(['--name', 'Meu Bot']); const d = mcp(); const e = mcp([], { OMB_DATA_DIR: '/tmp/x' });
  t.after(() => { c.p.kill(); d.p.kill(); e.p.kill(); });
  await c.req('initialize', { clientInfo: { name: 'claude-code' } });
  await d.req('initialize', { clientInfo: { name: 'cursor-vscode' } });
  await e.req('initialize', { clientInfo: { name: 'claude-code' } });
  await c.req('tools/call', { name: 'chrome_open', arguments: { url: 'https://a.test/' } });
  await d.req('tools/call', { name: 'chrome_open', arguments: { url: 'https://b.test/' } });
  await e.req('tools/call', { name: 'chrome_open', arguments: { url: 'https://c.test/', browser: 'edge' } });
  const opens = seen.filter((m) => m.cmd === 'open').map((m) => [m.agent, m.args.url]);
  assert.deepEqual(opens, [['Meu Bot', 'https://a.test/'], ['Cursor', 'https://b.test/'], ['Maus', 'https://c.test/']]);
  // registro de atividade: quem, onde e o quê, sem texto digitado
  await c.req('tools/call', { name: 'chrome_type', arguments: { tab: 9, ref: 'e1', text: 'segredo123' } });
  const log = fs.readFileSync(path.join(DIR, 'activity.log'), 'utf8');
  const lines = log.trim().split('\n').map((l) => JSON.parse(l));
  assert.ok(lines.some((l) => l.agent === 'Maus' && l.browser === 'edge' && l.url === 'https://c.test/'));
  assert.ok(lines.some((l) => l.agent === 'Meu Bot' && l.cmd === 'type' && l.tab === 9));
  assert.doesNotMatch(log, /segredo123/);
  assert.equal((fs.statSync(path.join(DIR, 'activity.log')).mode & 0o777), 0o600);
  // linha de comando, para bots sem MCP (Muse, OpenBot, bots do Orca…)
  const out = await run('open', 'https://cli.test/', '--name', 'Orca bot', '--browser', 'edge');
  assert.match(out, /Aba 9: "T" em https:\/\/cli\.test\//);
  assert.deepEqual(seen.at(-1).agent, 'Orca bot');
  const tabsOut = await run('tabs');
  assert.match(tabsOut, /7 \[Maus\] \* X/);
  edge.close();
  ext.close();
});

test('a mensagem nova chega à extensão como chat-event, com o evento dentro', async (t) => {
  const a = mcp(); t.after(() => a.p.kill());
  await a.req('initialize', {});
  const ws = await fakeExtension(); t.after(() => ws.close());
  const got = [];
  ws.addEventListener('message', (ev) => got.push(JSON.parse(ev.data)));
  let n = 0;
  const call = async (op, params) => { const cid = `t${++n}`; ws.send(JSON.stringify({ type: 'chat', cid, op, params })); for (let i = 0; i < 200; i++) { const m = got.find((x) => x.type === 'chat' && x.cid === cid); if (m) return m; await new Promise((r) => setTimeout(r, 25)); } throw new Error('sem resposta'); };
  const saved = await call('save', { kind: 'acp', name: 'Falso', command: `"${process.execPath}" "${path.resolve('test/fixtures/fake-acp.js')}"` });
  const id = `${saved.result.agents[0].id}@7`;
  await call('send', { id, text: 'oi' });
  const events = () => got.filter((m) => m.type === 'chat-event').map((m) => m.event);
  for (let i = 0; i < 200 && !events().some((e) => e.type === 'busy' && !e.busy); i++) await new Promise((r) => setTimeout(r, 25));
  assert.ok(events().some((e) => e.type === 'message' && e.agent === id && e.message.text === 'oi'));
  assert.ok(events().some((e) => e.type === 'chunk' && e.agent === id));
});
