#!/usr/bin/env node
// Deixa a central do maus-chrome rodando sozinha (para bots que usam a linha de comando).
import { startHub } from './hub.js';
try { await startHub({ log: (m) => process.stderr.write(`maus-chrome: ${m}\n`) }); }
catch (e) { if (e.code === 'EADDRINUSE') { process.stderr.write('maus-chrome: a central já está rodando.\n'); process.exit(0); } throw e; }
