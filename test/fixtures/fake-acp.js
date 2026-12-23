// Agente ACP de mentira para os testes: responde em pedaços, pede permissão e sabe retomar a sessão.
let buf = '';
const out = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
const upd = (sessionId, update) => out({ method: 'session/update', params: { sessionId, update } });
let permId = 1000; const permWait = new Map();
process.stdin.on('data', (c) => {
  buf += c; let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
    if (!m.method) { permWait.get(m.id)?.(m.result); continue; }
    if (m.method === 'initialize') out({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true } } });
    else if (m.method === 'session/new' && process.env.CONFLITO && m.params.mcpServers.length) out({ id: m.id, error: { code: -32603, message: 'session MCP server name conflicts with a host or plugin server' } });
    else if (m.method === 'session/new') { if (!m.params.mcpServers.length) { process.stderr.write('mcp:nenhum\n'); out({ id: m.id, result: { sessionId: 'S1' } }); continue; } process.stderr.write(`mcp:${m.params.mcpServers[0].name}:${m.params.mcpServers[0].args.at(-1)}\n`); out({ id: m.id, result: { sessionId: 'S1' } }); }
    else if (m.method === 'session/load') { upd('S1', { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'antes' } }); upd('S1', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'lembrado' } }); out({ id: m.id, result: null }); }
    else if (m.method === 'session/prompt') {
      const text = m.params.prompt[0].text;
      if (text === 'pede') {
        const id = ++permId;
        permWait.set(id, (r) => { upd('S1', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `escolheu ${r.outcome.optionId}` } }); out({ id: m.id, result: { stopReason: 'end_turn' } }); });
        out({ id, method: 'session/request_permission', params: { sessionId: 'S1', toolCall: { toolCallId: 't1', title: 'Apagar arquivo' }, options: [{ optionId: 'sim', name: 'Permitir', kind: 'allow_once' }, { optionId: 'nao', name: 'Recusar', kind: 'reject_once' }] } });
        continue;
      }
      upd('S1', { sessionUpdate: 'tool_call', toolCallId: 'x', title: 'Lendo', status: 'pending' });
      upd('S1', { sessionUpdate: 'tool_call_update', toolCallId: 'x', status: 'completed' });
      upd('S1', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'eco: ' } });
      upd('S1', { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } });
      out({ id: m.id, result: { stopReason: 'end_turn' } });
    }
  }
});
