// Texto do relatório de erros de uma aba, igual para o MCP e para a linha de comando.
const times = (n) => n > 1 ? ` (${n}x)` : '';
export function fmtReport(r) {
  const out = [`Aba ${r.tab}: "${r.title}" em ${r.url}`];
  if (r.started) out.push('A gravação começou agora. Chamadas de rede anteriores não aparecem: repita a ação e leia de novo, ou use a prova de tela (check), que recarrega a página.');
  else out.push(`Gravando desde ${new Date(r.since).toLocaleTimeString('pt-BR')}.`);
  if (r.document) out.push(`Página principal: HTTP ${r.document.status}`);
  if (r.blank) out.push('ATENÇÃO: a tela está sem nenhum texto visível.');
  if (r.loading) out.push('ATENÇÃO: a página ainda não terminou de carregar.');
  const bad = r.errors.length + r.network.length + r.pending.length;
  out.push(bad ? `Resultado: ${r.errors.length} erro(s) no console, ${r.network.length} chamada(s) com falha, ${r.pending.length} sem resposta.` : 'Resultado: nenhum erro capturado.');
  const section = (title, rows) => { if (rows.length) out.push('', `${title}:`, ...rows); };
  const line = (c) => `- ${c.level === 'exception' ? 'Exceção: ' : ''}${c.text}${times(c.count)}${c.at ? `\n  em ${c.at}` : ''}`;
  section('Erros no console', r.errors.map(line));
  section('Chamadas com falha', r.network.map((n) => `- ${n.method} ${n.url} → ${n.status || n.error}${times(n.count)}${n.body ? `\n  resposta: ${n.body}` : ''}`));
  section('Sem resposta até agora', r.pending.map((p) => `- ${p.method} ${p.url} (${p.seconds} s)`));
  section('Avisos', r.warnings.map(line));
  if (r.dropped) out.push('', `Mais ${r.dropped} registro(s) ficaram de fora do limite.`);
  return out.join('\n');
}
