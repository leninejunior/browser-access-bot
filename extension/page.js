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
