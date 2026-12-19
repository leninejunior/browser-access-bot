// Gravador de erros de uma aba: console, exceções e chamadas de rede que falharam.
// Só recebe eventos do depurador; não guarda cabeçalhos, cookies nem o corpo enviado nas chamadas.
const MAX = 50;
const MAX_TEXT = 1000;
const MAX_BODY = 600;
const SENSITIVE = '[\\w.-]*(?:passw(?:or)?d|senha|secret|token|api[_-]?key|authorization|cookie|session(?:id)?|credential|signature|cpf|cnpj)[\\w.-]*';
const IN_URL = new RegExp(`([?&#;](?:${SENSITIVE}|code|key|sig|auth|jwt|pwd)=)[^&#\\s"']+`, 'gi');
const IN_JSON = new RegExp(`(\\\\?["']${SENSITIVE}\\\\?["']\\s*:\\s*)(?:\\\\?"(?:\\\\.|[^"\\\\])*\\\\?"|'[^']*'?|[^\\s,}\\]]+)`, 'gi');
const IN_PAIR = new RegExp(`(\\b${SENSITIVE}\\s*[=:]\\s*)(?!\\[oculto\\]|Bearer\\b|Basic\\b)[^\\s,;&"'}]+`, 'gi');

export function redact(s) {
  return String(s ?? '')
    .replace(/\b(Bearer|Basic)\s+[\w.~+/=-]{6,}/gi, '$1 [oculto]')
    .replace(/\beyJ[\w-]{5,}\.[\w-]+(?:\.[\w-]*)?/g, '[oculto]')
    .replace(/(:\/\/)[^/\s@]+@/g, '$1[oculto]@')
    .replace(IN_URL, '$1[oculto]')
    .replace(IN_JSON, '$1"[oculto]"')
    .replace(IN_PAIR, '$1[oculto]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, '[cpf]');
}
// Esconde antes de cortar: um segredo partido no corte não seria mais reconhecido.
function clean(s, max = MAX_TEXT) { const t = redact(String(s ?? '').slice(0, 100_000)); return t.length > max ? `${t.slice(0, max)}…` : t; }
function place(f) { return f && f.url ? clean(`${f.url}:${(f.lineNumber ?? 0) + 1}${f.columnNumber != null ? `:${f.columnNumber + 1}` : ''}`, 300) : null; }
function arg(o) {
  if ('value' in o) return typeof o.value === 'string' ? o.value : JSON.stringify(o.value);
  if (o.preview && o.subtype !== 'error' && o.preview.properties) return `{${o.preview.properties.map((p) => `"${p.name}": "${p.value}"`).join(', ')}}`;
  return o.description || o.unserializableValue || o.type;
}

export class Monitor {
  constructor(getBody) { this.getBody = getBody; this.clear(); }
  clear() {
    this.since = Date.now();
    this.console = []; this.network = []; this.requests = new Map(); this.bodies = new Set();
    this.dropped = 0; this.document = null; this.lastActivity = Date.now();
  }
  add(list, item) {
    const same = list.find((x) => x.key === item.key);
    if (same) { same.count++; return same; }
    if (list.length >= MAX) { this.dropped++; return null; }
    const entry = { ...item, count: 1 };
    list.push(entry);
    return entry;
  }
  log(level, text, at, requestId) {
    const t = clean(text);
    this.add(this.console, { key: `${level}|${t}|${at}`, level, text: t, at, requestId });
  }
  fail(id, r, extra) {
    return this.add(this.network, { key: `${r.method} ${r.url} ${extra.status || ''} ${extra.error || ''}`, id, method: r.method, url: clean(r.url, 400), type: r.type, ...extra });
  }
  event(method, p) {
    switch (method) {
      case 'Runtime.consoleAPICalled': {
        const level = { error: 'error', assert: 'error', warning: 'warning' }[p.type];
        if (level) this.log(level, (p.args || []).map(arg).join(' '), place(p.stackTrace?.callFrames?.[0]));
        break;
      }
      case 'Runtime.exceptionThrown': {
        const d = p.exceptionDetails;
        const ex = d.exception;
        this.log('exception', ex ? arg(ex) : d.text, place(d.stackTrace?.callFrames?.[0] || d));
        break;
      }
      case 'Log.entryAdded': {
        const e = p.entry;
        if (e.level === 'error' || e.level === 'warning') this.log(e.level, e.text, e.url ? clean(e.url + (e.lineNumber != null ? `:${e.lineNumber + 1}` : ''), 300) : null, e.networkRequestId);
        break;
      }
      case 'Network.requestWillBeSent': {
        if (/^(data|blob|chrome-extension):/.test(p.request.url)) break;
        this.lastActivity = Date.now();
        this.requests.set(p.requestId, { url: p.request.url, method: p.request.method, type: p.type, started: Date.now(), main: p.type === 'Document' && p.requestId === p.loaderId });
        break;
      }
      case 'Network.responseReceived': {
        const r = this.requests.get(p.requestId);
        if (!r) break;
        r.status = p.response.status;
        if (r.main) this.document = { url: clean(r.url, 400), status: r.status };
        if (r.status >= 400) r.entry = this.fail(p.requestId, r, { status: r.status });
        break;
      }
      case 'Network.loadingFinished': {
        const r = this.requests.get(p.requestId);
        if (!r) break;
        this.requests.delete(p.requestId);
        this.lastActivity = Date.now();
        if (r.entry && r.entry.body === undefined && ['XHR', 'Fetch', 'Document'].includes(r.type)) {
          const entry = r.entry;
          const job = Promise.resolve(this.getBody(p.requestId))
            .then((b) => { if (b && !b.base64Encoded && b.body) entry.body = clean(b.body.replace(/\s+/g, ' '), MAX_BODY); })
            .catch(() => {}).finally(() => this.bodies.delete(job));
          this.bodies.add(job);
        }
        break;
      }
      case 'Network.loadingFailed': {
        const r = this.requests.get(p.requestId);
        if (!r) break;
        this.requests.delete(p.requestId);
        this.lastActivity = Date.now();
        // Cancelada pela própria página (troca de tela, busca refeita) não é erro.
        if (r.entry || (p.canceled && !p.blockedReason)) break;
        const why = p.corsErrorStatus ? `CORS: ${p.corsErrorStatus.corsError}` : p.blockedReason ? `bloqueada: ${p.blockedReason}` : p.errorText;
        this.fail(p.requestId, r, { error: clean(why, 200) });
        break;
      }
    }
  }
  idle(ms) { return this.requests.size === 0 && Date.now() - this.lastActivity >= ms; }
  async report() {
    await Promise.race([Promise.all(this.bodies), new Promise((r) => setTimeout(r, 2000))]);
    const ids = new Set(this.network.map((n) => n.id));
    // O Chrome repete no console cada chamada que falhou; ela já está na lista de rede.
    const rows = this.console.filter((c) => !c.requestId || !ids.has(c.requestId));
    const pub = ({ key, id, requestId, ...x }) => x;
    const now = Date.now();
    const pending = [...this.requests.values()].filter((r) => !r.status && now - r.started > 5000 && !['EventSource', 'WebSocket', 'Media', 'Ping'].includes(r.type))
      .slice(0, 10).map((r) => ({ method: r.method, url: clean(r.url, 400), seconds: Math.round((now - r.started) / 1000) }));
    return {
      since: this.since, document: this.document,
      errors: rows.filter((c) => c.level !== 'warning').map(pub),
      warnings: rows.filter((c) => c.level === 'warning').map(pub),
      network: this.network.map(pub), pending, dropped: this.dropped,
    };
  }
}
