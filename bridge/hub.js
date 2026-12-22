// Central do Browser Access Bot: um único processo escuta em 127.0.0.1 e liga os bots à extensão.
// Sem dependências: WebSocket mínimo (só texto) e HTTP do Node.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createChat } from './chat.js';

// Variáveis novas BROWSER_ACCESS_BOT_*; as antigas MAUS_CHROME_* continuam valendo.
export const env = (k) => process.env[`BROWSER_ACCESS_BOT_${k}`] || process.env[`MAUS_CHROME_${k}`];
const OLD_DIR = path.join(os.homedir(), '.maus-chrome');
export const PORT = Number(env('PORT') || 47823);
export const DIR = env('DIR') || (fs.existsSync(OLD_DIR) ? OLD_DIR : path.join(os.homedir(), '.browser-access-bot'));

export function token() {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  const f = path.join(DIR, 'token');
  try { return fs.readFileSync(f, 'utf8').trim(); } catch {}
  const t = crypto.randomBytes(24).toString('hex');
  const tmp = `${f}.${process.pid}`;
  fs.writeFileSync(tmp, t, { mode: 0o600 });
  try { fs.linkSync(tmp, f); } catch (e) { if (e.code !== 'EEXIST') throw e; } finally { fs.rmSync(tmp, { force: true }); }
  return fs.readFileSync(f, 'utf8').trim();
}

function config() { try { return JSON.parse(fs.readFileSync(path.join(DIR, 'config.json'), 'utf8')); } catch { return {}; } }
function saveConfig(c) { fs.writeFileSync(path.join(DIR, 'config.json'), JSON.stringify(c, null, 2), { mode: 0o600 }); }

// Qual navegador está do outro lado, pelo User-Agent que o próprio navegador manda (extensão não forja).
export function browserOf(ua = '') {
  if (/\bEdg\//.test(ua)) return 'edge';
  if (/\bOPR\//.test(ua)) return 'opera';
  if (/\bVivaldi\//.test(ua)) return 'vivaldi';
  return 'chrome';
}

// Aceita só a extensão: Origin chrome-extension://<id>. Em cada navegador, a primeira que conectar fica
// registrada (BROWSER_ACCESS_BOT_EXTENSION_ID fixa outra). Páginas da web não conseguem forjar esse Origin.
function extensionAllowed(origin, browser) {
  const m = /^chrome-extension:\/\/([a-p]{32})$/.exec(origin || '');
  if (!m) return false;
  if (env('EXTENSION_ID')) return env('EXTENSION_ID') === m[1];
  const c = config();
  const ids = { ...(c.extensionId ? { chrome: c.extensionId } : {}), ...(c.extensionIds || {}) };
  if (ids[browser]) return ids[browser] === m[1];
  ids[browser] = m[1];
  const { extensionId, ...rest } = c;
  saveConfig({ ...rest, extensionIds: ids });
  return true;
}

// Registro de quem fez o quê: hora, bot, navegador, comando, aba e endereço aberto. Nunca o texto digitado.
function logActivity(entry) {
  try {
    const f = path.join(DIR, 'activity.log');
    try { if (fs.statSync(f).size > 1_000_000) fs.renameSync(f, `${f}.1`); } catch {}
    fs.appendFileSync(f, JSON.stringify(entry) + '\n', { mode: 0o600 });
  } catch {}
}

const NAMES = { chrome: 'Chrome', edge: 'Edge', opera: 'Opera', vivaldi: 'Vivaldi' };
export const browserName = (b) => NAMES[b] || b;

function frame(str) {
  const data = Buffer.from(str);
  const len = data.length;
  const head = len < 126 ? Buffer.from([0x81, len]) : len < 65536 ? Buffer.from([0x81, 126, len >> 8, len & 255]) : Buffer.concat([Buffer.from([0x81, 127]), (() => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(len)); return b; })()]);
  return Buffer.concat([head, data]);
}

function parseFrames(state, chunk, onText, onClose) {
  state.buf = Buffer.concat([state.buf, chunk]);
  for (;;) {
    const b = state.buf;
    if (b.length < 2) return;
    const fin = b[0] & 0x80, op = b[0] & 0x0f, masked = b[1] & 0x80;
    let len = b[1] & 0x7f, off = 2;
    if (len === 126) { if (b.length < 4) return; len = b.readUInt16BE(2); off = 4; }
    else if (len === 127) { if (b.length < 10) return; len = Number(b.readBigUInt64BE(2)); off = 10; }
    const mask = masked ? b.subarray(off, off + 4) : null;
    if (masked) off += 4;
    if (b.length < off + len) return;
    const payload = Buffer.from(b.subarray(off, off + len));
    if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
    state.buf = b.subarray(off + len);
    if (op === 8) return onClose();
    if (op === 1 || op === 0) {
      state.parts.push(payload);
      if (fin) { onText(Buffer.concat(state.parts).toString('utf8')); state.parts = []; }
    }
  }
}

export function startHub({ log = () => {} } = {}) {
  const secret = token();
  const exts = new Map(); // navegador -> { socket, send, version }
  const pending = new Map();
  const chat = createChat({ dir: DIR, log, emit: (ev) => { const s = JSON.stringify({ type: 'chat-event', event: ev }); for (const e of exts.values()) e.send(s); } });
  const pick = (b) => {
    if (b) return exts.get(b);
    return exts.get('chrome') || exts.values().next().value;
  };

  const server = http.createServer(async (req, res) => {
    const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.headers['x-maus-token'] !== secret) return send(403, { error: 'proibido' });
    if (req.method === 'GET' && req.url === '/status') {
      const browsers = [...exts].map(([b, e]) => ({ browser: b, version: e.version }));
      return send(200, { extension: browsers.length > 0, version: browsers[0]?.version || null, browsers });
    }
    if (req.method === 'POST' && req.url === '/reply') {
      let b = ''; for await (const c of req) b += c;
      let m; try { m = JSON.parse(b); } catch { return send(400, { error: 'JSON inválido' }); }
      try { return send(200, await chat.handle('reply', m)); } catch (e) { return send(404, { error: e.message }); }
    }
    if (req.method !== 'POST' || req.url !== '/cmd') return send(404, { error: 'não existe' });
    let body = '';
    for await (const c of req) body += c;
    let msg; try { msg = JSON.parse(body); } catch { return send(400, { error: 'JSON inválido' }); }
    const ext = pick(msg.browser);
    if (!ext) return send(503, { error: msg.browser ? `o ${browserName(msg.browser)} não está conectado` : 'extensão desconectada', browsers: [...exts.keys()] });
    const id = crypto.randomUUID();
    const limit = msg.cmd === 'handoff' ? 295000 : 60000;
    const timer = setTimeout(() => { pending.delete(id); send(504, { error: `a extensão não respondeu em ${limit / 1000} s` }); }, limit);
    pending.set(id, (r) => { clearTimeout(timer); send(200, r); });
    const args = msg.args || {};
    const agent = typeof msg.agent === 'string' ? msg.agent.slice(0, 24) : undefined;
    const browser = [...exts].find(([, e]) => e === ext)[0];
    logActivity({ at: new Date().toISOString(), agent: agent || null, browser, cmd: msg.cmd, tab: args.tab ?? null, url: msg.cmd === 'open' ? args.url : undefined });
    ext.send(JSON.stringify({ id, cmd: msg.cmd, args, agent }));
  });

  server.on('upgrade', (req, socket) => {
    const browser = browserOf(req.headers['user-agent']);
    if (req.url !== '/ext' || !extensionAllowed(req.headers.origin, browser) || !req.headers['sec-websocket-key']) {
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return;
    }
    const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const me = { socket, send: (s) => socket.write(frame(s)), version: null };
    const old = exts.get(browser);
    if (old) old.socket.destroy();
    exts.set(browser, me);
    log(`extensão conectada (${browserName(browser)})`);
    const state = { buf: Buffer.alloc(0), parts: [] };
    const ping = setInterval(() => me.send(JSON.stringify({ type: 'ping' })), 20000);
    const gone = () => { clearInterval(ping); if (exts.get(browser) === me) { exts.delete(browser); log(`extensão desconectada (${browserName(browser)})`); } };
    socket.on('data', (c) => parseFrames(state, c, (text) => {
      let m; try { m = JSON.parse(text); } catch { return; }
      if (m.type === 'hello') me.version = m.version;
      if (m.type === 'chat' && m.cid) {
        chat.handle(m.op, m.params).then((result) => me.send(JSON.stringify({ type: 'chat', cid: m.cid, ok: true, result })),
          (e) => me.send(JSON.stringify({ type: 'chat', cid: m.cid, ok: false, error: String(e && e.message || e) })));
        return;
      }
      if (m.id && pending.has(m.id)) { const cb = pending.get(m.id); pending.delete(m.id); cb(m); }
    }, () => socket.end()));
    socket.on('close', gone);
    socket.on('error', gone);
  });

  server.on('close', () => chat.stopAll());
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });
}
