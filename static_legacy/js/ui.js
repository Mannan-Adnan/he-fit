// Small DOM helpers shared by every view.
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) node.setAttribute(k, v);
  }
  for (const c of children) if (c != null) node.append(c);
  return node;
}

let toastTimer;
export function toast(msg, bad = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast' + (bad ? ' bad' : '');
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, bad ? 6000 : 3200);
}

/** Append a line to a .log box. cls: '', 'ok', 'bad', 'em' */
export function logLine(box, text, cls = '') {
  const line = el('div', { class: cls, text });
  box.append(line);
  box.scrollTop = box.scrollHeight;
  return line;
}

export const short = (hex, n = 18) => (hex.length > 2 * n + 3 ? `${hex.slice(0, n)}…${hex.slice(-n)}` : hex);
export const fmt = (x, d = 0) => Number(x).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
export const ms = (x) => (x < 1 ? `${(x * 1000).toFixed(0)} µs` : x < 1000 ? `${x.toFixed(1)} ms` : `${(x / 1000).toFixed(2)} s`);
export const bytes = (b) => (b < 1024 ? `${b} B` : `${(b / 1024).toFixed(1)} KB`);
export const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
export const sleep = (t) => new Promise((r) => setTimeout(r, t));

/** Run an async handler with the button disabled. */
export function busy(btn, fn) {
  return async (...args) => {
    if (btn.disabled) return;
    btn.disabled = true;
    try { await fn(...args); } catch (e) { console.error(e); toast(e.message || String(e), true); } finally { btn.disabled = false; }
  };
}

// ---------------- tooltips for any [data-tip] element (hover + keyboard focus)
export function initTooltips() {
  const tip = el('div', { id: 'tip', role: 'tooltip', hidden: '' });
  document.body.append(tip);
  const show = (target) => {
    tip.textContent = target.dataset.tip;
    tip.hidden = false;
    const r = target.getBoundingClientRect();
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let left = Math.min(Math.max(8, r.left + r.width / 2 - tw / 2), window.innerWidth - tw - 8);
    let top = r.top - th - 8;
    if (top < 8) top = r.bottom + 8;
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  };
  const hide = () => { tip.hidden = true; };
  for (const evt of ['mouseover', 'focusin']) {
    document.addEventListener(evt, (e) => { const t = e.target.closest?.('[data-tip]'); if (t) show(t); });
  }
  for (const evt of ['mouseout', 'focusout', 'scroll']) document.addEventListener(evt, hide, true);
  $$('.info, .term').forEach((n) => { if (!n.hasAttribute('tabindex')) n.setAttribute('tabindex', '0'); });
}
