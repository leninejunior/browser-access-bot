import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Monitor, redact } from '../extension/monitor.js';
import { fmtReport } from '../bridge/report.js';

test('segredos são ocultados e o resto do erro continua legível', () => {
  const cases = ['https://x.test/a?access_token=SEGREDO1&page=2', 'https://x.test/cb#id_token=SEGREDO1', 'https://x.test/cb?code=SEGREDO1', '{"password":"SEGREDO1","ok":1}', '{"user_senha": "SEGREDO1 com espaço"}', '{\\"refresh_token\\":\\"SEGREDO1\\"}', 'Authorization: Bearer SEGREDO1', 'token=SEGREDO1', 'eyJhbGciOi.SEGREDO1.abc', 'https://u:SEGREDO1@x.test/', '{"password":"SEGREDO1 cortado', '{"password":"a\\"SEGREDO1"}'];
  for (const c of cases) assert.doesNotMatch(redact(c), /SEGREDO1/, c);
  assert.match(redact(cases[0]), /page=2/);
  assert.match(redact(cases[3]), /"ok":1/);
  assert.equal(redact('fulano@x.test 123.456.789-09'), '[email] [cpf]');
  assert.equal(redact('{"code":"P2002","message":"falhou"}'), '{"code":"P2002","message":"falhou"}');
  assert.equal(redact("Cannot read properties of undefined (reading 'map')"), "Cannot read properties of undefined (reading 'map')");
});

test('relatório: só falhas, sem repetir no console, com resposta do servidor', async () => {
  const m = new Monitor(async () => ({ body: '{"error":"quebrou","token":"abc123"}' }));
  const send = (id, url) => m.event('Network.requestWillBeSent', { requestId: id, loaderId: 'L', type: 'Fetch', request: { url, method: 'GET' } });
  send('1', 'https://x.test/ok'); m.event('Network.responseReceived', { requestId: '1', response: { status: 200 } }); m.event('Network.loadingFinished', { requestId: '1' });
  send('2', 'https://x.test/api'); m.event('Network.responseReceived', { requestId: '2', response: { status: 500 } }); m.event('Network.loadingFinished', { requestId: '2' });
  m.event('Log.entryAdded', { entry: { level: 'error', text: 'Failed to load resource', networkRequestId: '2' } });
  send('3', 'https://x.test/cancelada'); m.event('Network.loadingFailed', { requestId: '3', canceled: true, errorText: 'net::ERR_ABORTED' });
  send('4', 'https://x.test/cors'); m.event('Network.loadingFailed', { requestId: '4', errorText: 'net::ERR_FAILED', corsErrorStatus: { corsError: 'MissingAllowOriginHeader' } });
  for (let i = 0; i < 3; i++) m.event('Runtime.consoleAPICalled', { type: 'error', args: [{ type: 'string', value: 'igual' }] });
  m.event('Runtime.consoleAPICalled', { type: 'log', args: [{ type: 'string', value: 'normal' }] });
  const r = await m.report();
  assert.deepEqual(r.network.map((n) => [n.url, n.status || n.error]), [['https://x.test/api', 500], ['https://x.test/cors', 'CORS: MissingAllowOriginHeader']]);
  assert.equal(r.network[0].body, '{"error":"quebrou","token":"[oculto]"}');
  assert.deepEqual(r.errors.map((e) => [e.text, e.count]), [['igual', 3]]);
  assert.ok(m.idle(0));
  assert.match(fmtReport({ tab: 1, title: 'T', url: 'u', ...r }), /1 erro\(s\) no console, 2 chamada\(s\) com falha/);
  m.clear();
  assert.match(fmtReport({ tab: 1, title: 'T', url: 'u', ...(await m.report()) }), /nenhum erro capturado/);
});
