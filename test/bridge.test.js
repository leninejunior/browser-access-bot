import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'maus-chrome-'));
const PORT = 47900 + Math.floor(Math.random() * 50);
const ID = 'abcdefghijklmnopabcdefghijklmnop';
process.env.MAUS_CHROME_DIR = DIR;
process.env.MAUS_CHROME_PORT = String(PORT);

function fakeExtension(origin = `chrome-extension://${ID}`) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ext`, { headers: { origin } });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (!m.id) return;
    const result = m.cmd === 'tabs' ? [{ tab: 7, url: 'https://x.test/', title: 'X', active: true, maus: true }] : { echo: m.args };
    ws.send(JSON.stringify({ id: m.id, ok: true, result }));
  };
  return new Promise((res, rej) => { ws.onopen = () => res(ws); ws.onerror = () => rej(new Error('recusado')); setTimeout(() => rej(new Error('timeout ws')), 4000); });
}

function mcp() {
  const p = spawn(process.execPath, ['bridge/mcp.js'], { env: process.env, stdio: ['pipe', 'pipe', 'inherit'] });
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
  assert.equal(init.result.serverInfo.name, 'maus-chrome');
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
  ext.close();
});
