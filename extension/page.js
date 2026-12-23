// Funções injetadas na página. Cada uma é autocontida (chrome.scripting serializa a função).

export function snapshot(maxText) {
  const SEL = 'a[href],button,input,textarea,select,summary,[role=button],[role=link],[role=checkbox],[role=tab],[role=menuitem],[role=option],[role=textbox],[role=combobox],[contenteditable=""],[contenteditable=true]';
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0';
  };
  const name = (el) => {
    const t = el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('placeholder')
      || (el.labels && el.labels[0] && el.labels[0].innerText) || el.innerText || el.value || el.getAttribute('alt') || '';
    return t.replace(/\s+/g, ' ').trim().slice(0, 80);
  };
  const role = (el) => el.getAttribute('role') || ({ A: 'link', BUTTON: 'button', TEXTAREA: 'textbox', SELECT: 'select', SUMMARY: 'button' })[el.tagName]
    || (el.tagName === 'INPUT' ? (['checkbox', 'radio', 'submit', 'button'].includes(el.type) ? el.type : 'textbox') : el.isContentEditable ? 'textbox' : el.tagName.toLowerCase());
  document.querySelectorAll('[data-maus-ref]').forEach((el) => el.removeAttribute('data-maus-ref'));
  const lines = [];
  let n = 0;
  for (const el of document.querySelectorAll(SEL)) {
    if (!visible(el) || n >= 400) continue;
    const ref = 'e' + (++n);
    el.setAttribute('data-maus-ref', ref);
    let line = `[${ref}] ${role(el)} "${name(el)}"`;
    if (el.tagName === 'INPUT' && el.type === 'password') line += ' (senha)';
    else if (('value' in el) && el.value && role(el) === 'textbox') line += ` valor="${String(el.value).slice(0, 60)}"`;
    if (el.checked) line += ' marcado';
    if (el.disabled) line += ' desativado';
    lines.push(line);
  }
  const text = (document.body ? document.body.innerText : '').replace(/\n{3,}/g, '\n\n').slice(0, maxText || 6000);
  return { url: location.href, title: document.title, elements: lines, text };
}

// Anexa arquivos num <input type=file> (inclusive escondido ou dentro de shadow root), sem abrir a janela do sistema.
export function attach(selector, files) {
  const find = (root) => {
    const hit = root.querySelector(selector);
    if (hit) return hit;
    for (const el of root.querySelectorAll('*')) {
      const r = el.shadowRoot && find(el.shadowRoot);
      if (r) return r;
    }
    return null;
  };
  const input = find(document);
  if (!input || input.type !== 'file') return { ok: false, error: `Não achei um campo de arquivo com "${selector}".` };
  if (files.length > 1 && !input.multiple) return { ok: false, error: 'Esse campo aceita um arquivo só.' };
  const dt = new DataTransfer();
  for (const f of files) {
    const bytes = Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0));
    dt.items.add(new File([bytes], f.name, { type: f.type }));
  }
  input.files = dt.files;
  input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  input.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
  return { ok: true, accept: input.accept };
}

export function act(ref, action, value, submit) {
  const el = document.querySelector(`[data-maus-ref="${ref}"]`);
  if (!el) return { ok: false, error: `Elemento ${ref} não existe mais. Tire um novo retrato da página.` };
  el.scrollIntoView({ block: 'center', inline: 'center' });
  if (action === 'click') {
    el.focus();
    for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }));
    el.click();
    return { ok: true };
  }
  if (action === 'type') {
    el.focus();
    if (el.isContentEditable) {
      document.execCommand('selectAll', false, null);
      document.execCommand('insertText', false, value);
    } else if (el.tagName === 'SELECT') {
      const opt = [...el.options].find((o) => o.value === value || o.text.trim() === value);
      if (!opt) return { ok: false, error: `Opção "${value}" não existe.` };
      el.value = opt.value;
    } else {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    if (submit) {
      const opts = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
      const go = el.dispatchEvent(new KeyboardEvent('keydown', opts));
      el.dispatchEvent(new KeyboardEvent('keypress', opts));
      el.dispatchEvent(new KeyboardEvent('keyup', opts));
      if (go && el.form) el.form.requestSubmit ? el.form.requestSubmit() : el.form.submit();
    }
    return { ok: true };
  }
  return { ok: false, error: `Ação desconhecida: ${action}` };
}

export function scroll(dy) {
  window.scrollBy(0, dy);
  return { ok: true, y: window.scrollY, height: document.documentElement.scrollHeight };
}

export function locate(ref, selectAll) {
  const el = document.querySelector(`[data-maus-ref="${ref}"]`);
  if (!el) return { ok: false, error: `Elemento ${ref} não existe mais. Tire um novo retrato da página.` };
  el.scrollIntoView({ block: 'center', inline: 'center' });
  const r = el.getBoundingClientRect();
  if (selectAll) {
    el.focus();
    if (el.select) el.select(); else if (el.isContentEditable) document.execCommand('selectAll', false, null);
  }
  return { ok: true, x: r.left + r.width / 2, y: r.top + r.height / 2, tag: el.tagName };
}

export function hasText(text) { return !!document.body && document.body.innerText.includes(text); }

// Há um desafio para humanos na página (CAPTCHA, "verifique que você é humano")? Só reconhece; nunca resolve.
export function challenge() {
  const srcs = [...document.querySelectorAll('iframe')].map((f) => f.src || '').join(' ');
  const kinds = [
    ['reCAPTCHA', /google\.com\/recaptcha|recaptcha\.net/i, '.g-recaptcha,#recaptcha'],
    ['hCaptcha', /hcaptcha\.com/i, '.h-captcha'],
    ['Cloudflare', /challenges\.cloudflare\.com/i, '.cf-turnstile,#challenge-form,#cf-challenge-running'],
    ['Arkose', /arkoselabs\.com|funcaptcha/i, '#arkose,#FunCaptcha'],
    ['AWS WAF', /awswaf|captcha\.awswaf/i, 'awswaf-captcha'],
  ];
  for (const [kind, re, sel] of kinds) if (re.test(srcs) || document.querySelector(sel)) return kind;
  const t = (document.title + ' ' + (document.body ? document.body.innerText.slice(0, 3000) : '')).toLowerCase();
  if (/verify (that )?you are (a )?human|i'?m not a robot|não sou um robô|confirme que você é humano|verifique se você é humano|just a moment\.\.\.|checking your browser|unusual traffic|tráfego incomum|press (&|and) hold/.test(t)) return 'verificação humana';
  return null;
}

// Faixa no topo da página chamando a pessoa. Clicar em "Pronto" avisa o agente.
export function banner(show, agent, message) {
  const ID = 'browser-access-bot-handoff';
  const old = document.getElementById(ID);
  if (!show) { if (old) old.remove(); return true; }
  if (old) return old.dataset.done === '1' ? 'done' : true;
  const bar = document.createElement('div');
  bar.id = ID;
  bar.setAttribute('style', 'all:initial;position:fixed;z-index:2147483647;top:0;left:0;right:0;display:flex;gap:12px;align-items:center;justify-content:center;padding:10px 16px;background:#5b21b6;color:#fff;font:600 14px/1.4 system-ui,sans-serif;box-shadow:0 2px 12px rgba(0,0,0,.3)');
  const txt = document.createElement('span');
  txt.textContent = `🤖 ${agent} precisa de você: ${message}`;
  txt.setAttribute('style', 'all:initial;color:#fff;font:inherit');
  const ok = document.createElement('button');
  ok.textContent = 'Pronto, pode continuar';
  ok.setAttribute('style', 'all:initial;cursor:pointer;background:#fff;color:#5b21b6;font:700 13px system-ui,sans-serif;padding:6px 12px;border-radius:6px');
  ok.onclick = () => { bar.dataset.done = '1'; txt.textContent = `✓ ${agent} vai continuar.`; ok.remove(); setTimeout(() => bar.remove(), 2500); };
  bar.append(txt, ok);
  (document.body || document.documentElement).append(bar);
  return true;
}
