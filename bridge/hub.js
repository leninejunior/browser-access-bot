// Central do maus-chrome: um único processo escuta em 127.0.0.1 e liga as conversas do Maus à extensão.
// Sem dependências: WebSocket mínimo (só texto) e HTTP do Node.
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const PORT = Number(process.env.MAUS_CHROME_PORT || 47823);
export const DIR = process.env.MAUS_CHROME_DIR || path.join(os.homedir(), '.maus-chrome');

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

// Aceita só a extensão: Origin chrome-extension://<id>. A primeira que conectar fica registrada
// (MAUS_CHROME_EXTENSION_ID fixa outra). Páginas da web não conseguem forjar esse Origin.
function extensionAllowed(origin) {
  const m = /^chrome-extension:\/\/([a-p]{32})$/.exec(origin || '');
  if (!m) return false;
  const c = config();
  const pinned = process.env.MAUS_CHROME_EXTENSION_ID || c.extensionId;
  if (pinned) return pinned === m[1];
  saveConfig({ ...c, extensionId: m[1] });
  return true;
}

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
  let ext = null; // { socket, send }
  const pending = new Map();

  const server = http.createServer(async (req, res) => {
    const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.headers['x-maus-token'] !== secret) return send(403, { error: 'proibido' });
    if (req.method === 'GET' && req.url === '/status') return send(200, { extension: !!ext, version: ext && ext.version });
    if (req.method !== 'POST' || req.url !== '/cmd') return send(404, { error: 'não existe' });
    let body = '';
    for await (const c of req) body += c;
    let msg; try { msg = JSON.parse(body); } catch { return send(400, { error: 'JSON inválido' }); }
    if (!ext) return send(503, { error: 'extensão desconectada' });
    const id = crypto.randomUUID();
    const timer = setTimeout(() => { pending.delete(id); send(504, { error: 'a extensão não respondeu em 60 s' }); }, 60000);
    pending.set(id, (r) => { clearTimeout(timer); send(200, r); });
    ext.send(JSON.stringify({ id, cmd: msg.cmd, args: msg.args || {} }));
  });

  server.on('upgrade', (req, socket) => {
    if (req.url !== '/ext' || !extensionAllowed(req.headers.origin) || !req.headers['sec-websocket-key']) {
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return;
    }
    const accept = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const me = { socket, send: (s) => socket.write(frame(s)), version: null };
    if (ext) ext.socket.destroy();
    ext = me;
    log('extensão conectada');
    const state = { buf: Buffer.alloc(0), parts: [] };
    const ping = setInterval(() => me.send(JSON.stringify({ type: 'ping' })), 20000);
    const gone = () => { clearInterval(ping); if (ext === me) { ext = null; log('extensão desconectada'); } };
    socket.on('data', (c) => parseFrames(state, c, (text) => {
      let m; try { m = JSON.parse(text); } catch { return; }
      if (m.type === 'hello') me.version = m.version;
      if (m.id && pending.has(m.id)) { const cb = pending.get(m.id); pending.delete(m.id); cb(m); }
    }, () => socket.end()));
    socket.on('close', gone);
    socket.on('error', gone);
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });
}
