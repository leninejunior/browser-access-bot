// Confere a sintaxe de todo o JavaScript e se as versões da ponte e da extensão batem. Sem dependências.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

let bad = 0;
const files = ['bridge', 'extension', 'scripts', 'test'].flatMap((d) => fs.readdirSync(d, { recursive: true }).map((f) => path.join(d, f))).filter((f) => /\.m?js$/.test(f));
for (const f of files) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) { bad++; console.error(`${f}\n${r.stderr}`); }
}
const version = (f) => JSON.parse(fs.readFileSync(f, 'utf8')).version;
if (version('package.json') !== version('extension/manifest.json')) { bad++; console.error('package.json e extension/manifest.json estão com versões diferentes.'); }
console.log(`${files.length} arquivos conferidos, ${bad} problema(s).`);
process.exit(bad ? 1 : 0);
