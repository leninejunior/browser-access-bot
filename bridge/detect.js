// Acha os agentes de linha de comando instalados no computador, sem a pessoa digitar nada.
// "acp": o agente fala o Agent Client Protocol (conversa contínua, ferramentas, permissões no painel).
// "cli": o agente só tem modo de uma resposta por vez (ex.: `cursor-agent -p "pergunta"`); o painel
//        manda a conversa recente junto, para ele não perder o fio.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// bin: nomes do executável. acp: comando ACP. args: modo de uma resposta (a mensagem entra no fim).
export const CATALOG = [
  { name: 'Claude Code', bins: ['claude'], acp: 'npx -y @agentclientprotocol/claude-agent-acp' },
  { name: 'Codex', bins: ['codex'], acp: 'npx -y @zed-industries/codex-acp' },
  { name: 'Gemini', bins: ['gemini'], acp: 'gemini --experimental-acp' },
  { name: 'OpenCode', bins: ['opencode'], acp: '{bin} acp' },
  { name: 'Kilo', bins: ['kilo', 'kilocode'], acp: '{bin} acp' },
  { name: 'Qwen Code', bins: ['qwen'], acp: '{bin} --experimental-acp' },
  { name: 'Muse', bins: ['muse'], acp: '{bin} acp' },
  { name: 'Goose', bins: ['goose'], acp: '{bin} acp' },
  { name: 'Auggie', bins: ['auggie'], acp: '{bin} --acp' },
  { name: 'Cursor', bins: ['cursor-agent'], args: ['-p', '--output-format', 'text'] },
  { name: 'Qoder', bins: ['qodercli'], args: ['-p'] },
  { name: 'Droid', bins: ['droid'], args: ['exec'] },
  { name: 'Kiro', bins: ['kiro-cli'], args: ['chat', '--no-interactive'] },
  { name: 'Copilot', bins: ['copilot'], args: ['-p'] },
  { name: 'Amp', bins: ['amp'], args: ['-x'] },
];

const home = os.homedir();
const EXTRA = ['/opt/homebrew/bin', '/usr/local/bin', '.local/bin', '.bun/bin', '.npm-global/bin', '.opencode/bin', '.volta/bin', '.cargo/bin', 'bin']
  .map((d) => (path.isAbsolute(d) ? d : path.join(home, d)));

// O PATH de quem abriu a central pode ser curto (ex.: ligado pelo sistema ao iniciar).
// Junta o PATH do shell de login da pessoa, uma vez só.
let loginPath;
export function fullPath() {
  if (loginPath === undefined) {
    loginPath = '';
    if (process.platform !== 'win32') {
      const sh = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash');
      try { loginPath = execFileSync(sh, ['-lc', 'printf %s "$PATH"'], { timeout: 4000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch {}
    }
  }
  const parts = [process.env.PATH, loginPath, ...EXTRA].filter(Boolean).join(path.delimiter).split(path.delimiter);
  return [...new Set(parts.filter(Boolean))].join(path.delimiter);
}

function which(bin, dirs) {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const d of dirs) for (const e of exts) {
    const f = path.join(d, bin + e);
    try { fs.accessSync(f, fs.constants.X_OK); if (fs.statSync(f).isFile()) return f; } catch {}
  }
  return null;
}

let cache = null;
// Lista do que está instalado: [{ name, kind, command | bin+args, path }]
export function detect({ fresh = false } = {}) {
  if (cache && !fresh && Date.now() - cache.at < 60_000) return cache.list;
  const dirs = fullPath().split(path.delimiter);
  const list = [];
  for (const c of CATALOG) {
    let found = null; let bin = null;
    for (const b of c.bins) { found = which(b, dirs); if (found) { bin = b; break; } }
    if (!found) continue;
    if (c.acp) list.push({ name: c.name, kind: 'acp', command: c.acp.replace('{bin}', JSON.stringify(found)), path: found, bin });
    else list.push({ name: c.name, kind: 'cli', bin: found, args: c.args, command: [found, ...c.args].map((x) => (/\s/.test(x) ? JSON.stringify(x) : x)).join(' '), path: found });
  }
  cache = { at: Date.now(), list };
  return list;
}

// Qual executável um agente configurado usa (para não listar o mesmo duas vezes).
export function binOf(a) {
  if (a.kind === 'cli' && a.bin) return path.basename(a.bin).replace(/\.(exe|cmd|bat)$/i, '');
  const cmd = String(a.command || '');
  for (const c of CATALOG) {
    if (c.acp && !c.acp.includes('{bin}') && cmd.trim() === c.acp) return c.bins[0];
    for (const b of c.bins) if (new RegExp(`(^|[\\s/"])${b.replace(/[-]/g, '\\-')}(["\\s]|$)`).test(cmd)) return b;
  }
  return null;
}
