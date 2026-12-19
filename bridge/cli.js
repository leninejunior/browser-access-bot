#!/usr/bin/env node
// Linha de comando do browser-access-bot: para qualquer bot que roda comandos no terminal, sem MCP.
//   browser-access-bot tabs
//   browser-access-bot open https://exemplo.com [--browser edge]
//   browser-access-bot click <aba> <ref>      browser-access-bot type <aba> <ref> "texto" [--submit]
//   browser-access-bot press <aba> Enter      browser-access-bot snapshot <aba>     browser-access-bot screenshot <aba> arquivo.jpg
//   browser-access-bot errors <aba> [--clear]   browser-access-bot check <aba> [endereço] [--out tela.jpg]
//   browser-access-bot eval <aba> "document.title"   browser-access-bot wait <aba> "texto"   browser-access-bot scroll <aba> [dy]
//   browser-access-bot back <aba>             browser-access-bot close <aba>
//   browser-access-bot link "Nome" http://127.0.0.1:…   liga ao chat do painel um agente que recebe mensagens num endereço local
// Opções: --name "Nome do bot" (grupo de abas; ou BROWSER_ACCESS_BOT_AGENT), --browser edge, --json.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { token, PORT } from './hub.js';
import { fmtReport } from './report.js';

const argv = process.argv.slice(2);
const flags = {}; const pos = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--submit' || a === '--json' || a === '--full' || a === '--clear') flags[a.slice(2)] = true;
  else if (a.startsWith('--')) flags[a.slice(2)] = argv[++i];
  else pos.push(a);
}
const agent = flags.name || process.env.BROWSER_ACCESS_BOT_AGENT || process.env.MAUS_CHROME_AGENT || 'Agente';
const [cmd, ...rest] = pos;
const HELP = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//   ') || l.startsWith('// Opções')).map((l) => l.slice(3)).join('\n');
if (!cmd || cmd === 'help' || flags.help) { console.log(`browser-access-bot — controla abas no seu Chrome ou Edge\n\n${HELP}`); process.exit(0); }

if (cmd === 'link') {
  const { createChat } = await import('./chat.js');
  const { DIR } = await import('./hub.js');
  const [name, url] = rest;
  if (!name || !url) { console.error('Uso: browser-access-bot link "Nome" http://127.0.0.1:…'); process.exit(1); }
  const chat = createChat({ dir: DIR });
  const { agents } = await chat.handle('agents');
  const old = agents.find((a) => a.name === name && a.kind === 'hook');
  await chat.handle('save', { id: old?.id, kind: 'hook', name, url });
  console.log(`${name} ligado ao chat do painel.`);
  process.exit(0);
}

const tab = (v) => { const n = Number(v); if (!Number.isInteger(n)) fail(`Número de aba inválido: ${v ?? '(faltou)'}`); return n; };
function fail(m) { console.error(`browser-access-bot: ${m}`); process.exit(1); }
const BUILD = {
  tabs: () => ({}),
  open: () => ({ url: rest[0] || fail('Faltou o endereço.'), ...(rest[1] ? { tab: tab(rest[1]) } : {}) }),
  snapshot: () => ({ tab: tab(rest[0]) }),
  click: () => ({ tab: tab(rest[0]), ref: rest[1] || fail('Faltou a ref (e1, e2…).') }),
  type: () => ({ tab: tab(rest[0]), ref: rest[1] || fail('Faltou a ref.'), text: rest[2] ?? '', submit: !!flags.submit }),
  press: () => ({ tab: tab(rest[0]), key: rest[1] || 'Enter' }),
  screenshot: () => ({ tab: tab(rest[0]), fullPage: !!flags.full }),
  errors: () => ({ tab: tab(rest[0]), clear: !!flags.clear }),
  check: () => ({ tab: tab(rest[0]), ...(rest[1] ? { url: rest[1] } : {}), ...(flags.wait ? { wait: Number(flags.wait) } : {}), fullPage: !!flags.full }),
  eval: () => ({ tab: tab(rest[0]), expression: rest[1] || fail('Faltou o código.') }),
  wait: () => ({ tab: tab(rest[0]), text: rest[1] || fail('Faltou o texto.'), ...(flags.timeout ? { timeout: Number(flags.timeout) } : {}) }),
  scroll: () => ({ tab: tab(rest[0]), dy: Number(rest[1] || 600) }),
  back: () => ({ tab: tab(rest[0]) }),
  close: () => ({ tab: tab(rest[0]) }),
};
if (!BUILD[cmd]) fail(`Comando desconhecido: ${cmd}. Rode "browser-access-bot help".`);
const args = BUILD[cmd]();

async function post() {
  return fetch(`http://127.0.0.1:${PORT}/cmd`, { method: 'POST', headers: { 'x-maus-token': token(), 'content-type': 'application/json' }, body: JSON.stringify({ cmd, args, browser: flags.browser, agent }) });
}
let started = false;
async function call() {
  for (let attempt = 0; attempt < 10; attempt++) {
    let r;
    try { r = await post(); }
    catch (e) {
      if (!(e.cause && e.cause.code === 'ECONNREFUSED')) throw e;
      if (!started) { spawn(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), 'serve.js')], { detached: true, stdio: 'ignore' }).unref(); started = true; }
      await new Promise((s) => setTimeout(s, 1000)); continue;
    }
    const j = await r.json();
    if (r.status === 503) { await new Promise((s) => setTimeout(s, 1000)); continue; }
    if (r.status !== 200 || !j.ok) fail(j.error);
    return j.result;
  }
  fail('A extensão "Browser Access Bot" não está conectada. Confira se ela está instalada e ligada no navegador.');
}

const res = await call();
if (flags.json) { console.log(JSON.stringify(res, null, 1)); process.exit(0); }
if (cmd === 'tabs') for (const t of res) console.log(`${t.tab}${t.owner ? ` [${t.owner}${t.mine ? ', sua' : ''}]` : t.maus ? ' [Maus]' : ''}${t.active ? ' *' : ''} ${t.title} — ${t.url}`);
else if (cmd === 'screenshot') { const f = rest[1] || `aba-${args.tab}.jpg`; fs.writeFileSync(f, Buffer.from(res.data, 'base64')); console.log(f); }
else if (cmd === 'errors') console.log(fmtReport(res));
else if (cmd === 'check') { const f = flags.out || `aba-${args.tab}.jpg`; fs.writeFileSync(f, Buffer.from(res.data, 'base64')); console.log(`${fmtReport(res.report)}\n\nPrint: ${f}`); }
else if (res && res.elements) console.log(`Aba ${res.tab}: "${res.title}" em ${res.url}${res.loading ? ' (ainda carregando)' : ''}\n\nElementos:\n${res.elements.join('\n') || '(nenhum)'}\n\nTexto:\n${res.text}`);
else console.log(typeof res === 'string' ? res : JSON.stringify(res));
