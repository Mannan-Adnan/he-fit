import * as C from './crypto.js';
import { api, setToken, ApiError } from './api.js';
import { state, mondayOf, iso, addDays } from './state.js';
import { $, $$, el, toast, logLine, short, fmt, ms, busy, initTooltips, nextFrame, sleep } from './ui.js';
import { initAttacks, syncTamperRadio } from './attacks.js';
import { initBench } from './bench.js';
import { startTour, initTour } from './tour.js';

const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MAX_STEPS = 100_000;

// ============================================================ navigation
export function showTab(name) {
  $$('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  $$('main > .view').forEach((v) => { v.hidden = v.id !== `view-${name}`; });
  if (name === 'server') loadServerView().catch(handleErr);
  if (name === 'keys') renderKeys().catch(handleErr);
  window.scrollTo({ top: 0 });
}

function handleErr(e) {
  console.error(e);
  if (e instanceof ApiError && e.status === 401 && state.keys) {
    toast('Session expired, please sign in again', true);
    signOut(false);
    return;
  }
  toast(e.message || String(e), true);
}

// ============================================================ auth
function authMode(mode) {
  $('#auth-tab-login').classList.toggle('active', mode === 'login');
  $('#auth-tab-register').classList.toggle('active', mode === 'register');
  $('#form-login').hidden = mode !== 'login';
  $('#form-register').hidden = mode !== 'register';
}

function progress(text) {
  $('#auth-progress').hidden = !text;
  $('#auth-progress-text').textContent = text || '';
}

async function onRegister(ev) {
  ev.preventDefault();
  const f = ev.target;
  const username = f.username.value.trim().toLowerCase();
  const password = f.password.value;
  if (password !== f.confirm.value) throw new Error('Passwords do not match');
  const bits = Number(f.bits.value);
  const btn = f.querySelector('button[type=submit]');
  btn.disabled = true;
  try {
    progress(`Generating a ${bits}-bit Paillier key pair in your browser…`);
    await nextFrame();
    const t0 = performance.now();
    const pair = await C.generateKeyPair(bits);
    const keygenMs = performance.now() - t0;
    const keys = await C.withMac(pair, await C.newMacKeyHex());

    progress('Deriving authentication key (PBKDF2, 310k iterations)…');
    const authKey = await C.deriveAuthKey(username, password);

    progress('Registering public key with the server…');
    const res = await api('POST', '/api/register', {
      username, auth_key: authKey, public_n: keys.publicKey.n.toString(16), key_bits: bits,
    });

    progress('Sealing private key in an AES-256-GCM vault on this device…');
    const vault = await C.sealVault(username, password, keys);
    C.storeVault(vault);

    setToken(res.token);
    Object.assign(state, { user: res.user, keys, password });
    f.reset();
    toast(`Key pair generated in ${ms(keygenMs)}. Download a backup from the Keys tab.`);
    enterApp(true);
  } finally {
    btn.disabled = false;
    progress('');
  }
}

async function readBackupFile(input) {
  const file = input.files?.[0];
  if (!file) return null;
  if (file.size > 64 * 1024) throw new Error('Backup file is too large');
  return JSON.parse(await file.text());
}

async function onLogin(ev) {
  ev.preventDefault();
  const f = ev.target;
  const username = f.username.value.trim().toLowerCase();
  const password = f.password.value;
  const btn = f.querySelector('button[type=submit]');
  btn.disabled = true;
  try {
    let vault = C.loadVault(username);
    let imported = false;
    if (!vault) {
      vault = await readBackupFile(f.backup);
      if (!vault) {
        $('#import-wrap').hidden = false;
        throw new Error('No private key for this account in this browser. Import your backup file.');
      }
      if (vault.username !== username) throw new Error(`That backup belongs to "${vault.username}"`);
      imported = true;
    }
    progress('Unlocking local key vault…');
    const keys = await C.openVault(vault, password);

    progress('Authenticating…');
    const res = await api('POST', '/api/login', { username, auth_key: await C.deriveAuthKey(username, password) });

    // Public-key pinning: a malicious server could hand us an attacker-controlled
    // key so we'd encrypt future data for *them*. Refuse if it doesn't match.
    if (res.user.public_n !== keys.publicKey.n.toString(16)) {
      setToken(null);
      throw new Error('SECURITY: the server presented a different public key than the one in your vault. Refusing to continue.');
    }
    if (imported) C.storeVault(vault);
    setToken(res.token);
    Object.assign(state, { user: res.user, keys, password });
    f.reset();
    $('#import-wrap').hidden = true;
    enterApp(false);
  } finally {
    btn.disabled = false;
    progress('');
  }
}

function enterApp(firstTime) {
  $('#view-auth').hidden = true;
  $('#tabs').hidden = false;
  $('#userbox').hidden = false;
  $('#user-chip').textContent = `${state.user.username} · ${state.user.key_bits}-bit`;
  state.weekStart = mondayOf(new Date());
  syncTamperRadio();
  showTab('dashboard');
  loadWeek().catch(handleErr);
  let seen = false;
  try { seen = localStorage.getItem('hefit:toured') === '1'; } catch { /* ignore */ }
  if (firstTime || !seen) setTimeout(startTour, 500);
}

async function signOut(callServer = true) {
  if (callServer) await api('POST', '/api/logout').catch(() => {});
  setToken(null);
  Object.assign(state, { user: null, keys: null, password: null, days: [] });
  $('#tabs').hidden = true;
  $('#userbox').hidden = true;
  $$('main > .view').forEach((v) => { v.hidden = v.id !== 'view-auth'; });
  authMode('login');
}

// ============================================================ dashboard
function weekLabel() {
  const s = state.weekStart, e = addDays(s, 6);
  const o = { month: 'short', day: 'numeric' };
  return `${s.toLocaleDateString(undefined, o)} – ${e.toLocaleDateString(undefined, o)}`;
}

const STATUS_TEXT = { none: 'not uploaded', enc: 'encrypted ✓', dirty: 'changed', pad: 'E(0) padding', bad: 'TAG INVALID' };

function renderDays() {
  $('#week-label').textContent = weekLabel();
  const today = iso(new Date());
  const box = $('#days');
  box.replaceChildren();
  state.days.forEach((d, i) => {
    const input = el('input', {
      type: 'number', min: 0, max: MAX_STEPS, step: 1, inputmode: 'numeric', placeholder: '—',
      'aria-label': `Steps on ${d.iso}`, value: d.value ?? '',
      disabled: d.iso > today ? '' : false, title: d.iso > today ? 'Future day' : false,
    });
    input.addEventListener('input', () => {
      d.value = input.value === '' ? null : Number(input.value);
      d.status = 'dirty';
      row.querySelector('.status').className = 'status dirty';
      row.querySelector('.status').textContent = STATUS_TEXT.dirty;
    });
    const dt = addDays(state.weekStart, i);
    const row = el('div', { class: 'day' + (d.iso === today ? ' today' : '') },
      el('div', { class: 'dname' }, el('b', { text: DAY_NAMES[i] }), el('small', { text: dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) })),
      input,
      el('span', { class: `status ${d.status}`, text: STATUS_TEXT[d.status] }),
      d.ciphertext ? el('div', { class: 'ct', title: d.ciphertext, text: `E = 0x${short(d.ciphertext, 28)}` }) : null,
    );
    box.append(row);
  });
  drawChart();
}

export async function loadWeek() {
  const start = iso(state.weekStart), end = iso(addDays(state.weekStart, 6));
  state.days = Array.from({ length: 7 }, (_, i) => ({ iso: iso(addDays(state.weekStart, i)), value: null, ciphertext: null, tag: null, status: 'none' }));
  renderDays();
  const { entries } = await api('GET', `/api/steps?start=${start}&end=${end}`);
  for (const e of entries) {
    const d = state.days.find((x) => x.iso === e.day);
    if (!d) continue;
    d.ciphertext = e.ciphertext; d.tag = e.tag;
    if (!(await C.verifyTag(state.keys.macKey, state.user.username, e))) { d.status = 'bad'; continue; }
    d.value = Number(C.decryptHex(state.keys.privateKey, e.ciphertext));
    d.status = 'enc';
  }
  renderDays();
  resetStats();
}

function resetStats() {
  $$('#pipeline li').forEach((li) => li.classList.remove('active', 'done', 'fail'));
  ['#st-total', '#st-avg', '#st-dist', '#st-kcal'].forEach((s) => { $(s).textContent = '—'; });
  $('#verify-banner').hidden = true;
  $('#raw-summary').textContent = '';
}

async function encryptAndPut(d, value, log) {
  const t0 = performance.now();
  const c = C.encryptInt(state.keys.publicKey, value);
  const encMs = performance.now() - t0;
  const tag = await C.tagFor(state.keys.macKey, state.user.username, d.iso, c);
  await api('PUT', `/api/steps/${d.iso}`, { ciphertext: c, tag });
  Object.assign(d, { value, ciphertext: c, tag });
  logLine(log, `${d.iso}  ${String(fmt(value)).padStart(7)}  →  E(m) = 0x${short(c, 14)}  (${ms(encMs)})`, 'ok');
}

async function uploadWeek() {
  const log = $('#upload-log');
  log.replaceChildren();
  const dirty = state.days.filter((d) => d.status === 'dirty');
  if (!dirty.length) { toast('Nothing changed. Edit a day first.'); return; }
  for (const d of dirty) {
    if (d.value == null) {
      if (d.ciphertext) { await api('DELETE', `/api/steps/${d.iso}`); logLine(log, `${d.iso}  deleted`, ''); }
      Object.assign(d, { ciphertext: null, tag: null, status: 'none' });
      continue;
    }
    if (!Number.isInteger(d.value) || d.value < 0 || d.value > MAX_STEPS) {
      logLine(log, `${d.iso}  rejected: must be an integer 0–${fmt(MAX_STEPS)}`, 'bad');
      continue;
    }
    try {
      await encryptAndPut(d, d.value, log);
      d.status = 'enc';
    } catch (e) {
      logLine(log, `${d.iso}  failed: ${e.message}`, 'bad');
      if (e instanceof ApiError && e.status === 401) throw e;
    }
    await nextFrame();
  }
  logLine(log, 'Only ciphertexts and HMAC tags were sent. Open “Server’s View” to check.', 'em');
  renderDays();
  resetStats();
}

function fillDemo() {
  let n = 0;
  const today = iso(new Date());
  for (const d of state.days) {
    if (d.value == null && d.iso <= today) {
      d.value = Math.round(3000 + Math.random() * 11000);
      d.status = 'dirty';
      n++;
    }
  }
  renderDays();
  toast(n ? `Filled ${n} day(s). Press “Encrypt & upload”.` : 'All days already have values');
}

async function padWeek() {
  const log = $('#upload-log');
  log.replaceChildren();
  const today = iso(new Date());
  const empty = state.days.filter((d) => !d.ciphertext && d.value == null && d.iso <= today);
  if (!empty.length) { toast('No empty past days to pad this week'); return; }
  for (const d of empty) {
    await encryptAndPut(d, 0, log);
    d.status = 'pad';
  }
  logLine(log, 'Every day now has a ciphertext. The server can’t tell rest days from active days.', 'em');
  renderDays();
}

function setStep(name, cls, text) {
  const li = $(`#pipeline li[data-step="${name}"]`);
  li.classList.remove('active', 'done', 'fail');
  if (cls) li.classList.add(cls);
  if (text) li.querySelector('small').textContent = text;
}

/** Fetch + verify + decrypt a weekly summary. Shared with the attack lab. */
export async function fetchSummary() {
  return api('GET', `/api/summary?week_start=${iso(state.weekStart)}`);
}

export function decryptSummary(s) {
  const pk = state.keys.privateKey;
  const total = Number(C.decryptHex(pk, s.enc_total));
  return {
    total,
    avg: total / s.days_in_week,
    km: Number(C.decryptHex(pk, s.enc_distance_mm)) / 1e6,
    kcal: Number(C.decryptHex(pk, s.enc_kcal_x100)) / 100,
  };
}

async function compute() {
  if (state.days.some((d) => d.status === 'dirty')) toast('You have un-uploaded changes; the server only knows what was uploaded.');
  resetStats();
  setStep('request', 'active');
  await sleep(250);
  const s = await fetchSummary();
  setStep('request', 'done', `GET /api/summary?week_start=${s.week_start} → ${s.count} ciphertext(s)`);

  setStep('compute', 'active');
  await sleep(300);
  setStep('compute', 'done',
    `${s.operations.homomorphic_additions} additions (Π cᵢ mod n²) + ${s.operations.scalar_multiplications} scalar mults in ${ms(s.compute_ms)} · 0 decryptions`);
  $('#raw-summary').textContent = JSON.stringify(s, null, 2);

  setStep('verify', 'active');
  await sleep(250);
  const v = await C.verifySummary(state.keys, state.user.username, s);
  const banner = $('#verify-banner');
  banner.hidden = false;
  if (!v.ok) {
    const why = [];
    if (v.badTags.length) why.push(`invalid HMAC tag on ${v.badTags.join(', ')}`);
    if (!v.sumOk) why.push('E(total) ≠ product of the returned ciphertexts');
    if (!v.scalarOk) why.push('derived metrics inconsistent with E(total)');
    setStep('verify', 'fail', why.join('; '));
    setStep('decrypt', 'fail', 'Skipped: refusing to decrypt an unverified result');
    banner.className = 'banner bad';
    banner.textContent = `⚠ Server misbehaviour detected: ${why.join('; ')}. Results discarded.`;
    return;
  }
  setStep('verify', 'done', `${s.entries.length} tags valid · product matches · checked in ${ms(v.ms)}`);

  setStep('decrypt', 'active');
  await sleep(250);
  const t0 = performance.now();
  const r = decryptSummary(s);
  setStep('decrypt', 'done', `3 decryptions with λ, μ in ${ms(performance.now() - t0)}`);
  $('#st-total').textContent = fmt(r.total);
  $('#st-avg').textContent = fmt(r.avg);
  $('#st-dist').textContent = `${fmt(r.km, 2)} km`;
  $('#st-kcal').textContent = `${fmt(r.kcal, 0)} kcal`;
  banner.className = 'banner ok';
  banner.textContent = `✓ Verified. The server computed these on ${s.count} ciphertext(s) without learning any value.`;
}

function drawChart() {
  const box = $('#chart');
  const vals = state.days.map((d) => d.value ?? 0);
  const max = Math.max(10000, ...vals);
  const W = 700, H = 200, pad = 28, bw = (W - pad * 2) / 7;
  const avg = vals.reduce((a, b) => a + b, 0) / 7;
  const y = (v) => H - pad - (v / max) * (H - pad * 2);
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Daily steps chart, average ${Math.round(avg)}`);
  const add = (tag, attrs, text) => {
    const n = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (text != null) n.textContent = text;
    svg.append(n);
  };
  add('line', { x1: pad, x2: W - pad, y1: H - pad, y2: H - pad, class: 'axis' });
  vals.forEach((v, i) => {
    const x = pad + i * bw + bw * 0.18, w = bw * 0.64;
    add('rect', { x, y: y(v), width: w, height: Math.max(0, H - pad - y(v)), rx: 6, class: i % 2 ? 'bar alt' : 'bar' });
    add('text', { x: x + w / 2, y: H - 10, 'text-anchor': 'middle' }, DAY_NAMES[i]);
    if (v) add('text', { x: x + w / 2, y: y(v) - 6, 'text-anchor': 'middle', class: 'val' }, fmt(v));
  });
  if (avg) {
    add('line', { x1: pad, x2: W - pad, y1: y(avg), y2: y(avg), class: 'avg' });
    add('text', { x: W - pad, y: y(avg) - 5, 'text-anchor': 'end' }, `avg ${fmt(avg)}`);
  }
  box.replaceChildren(svg);
}

// ============================================================ server view
async function loadServerView() {
  const v = await api('GET', '/api/server-view');
  const kv = $('#sv-user');
  kv.replaceChildren();
  const rows = {
    username: v.user_record.username,
    'auth hash (scrypt)': v.user_record.auth_hash_scrypt,
    'auth salt': v.user_record.auth_salt,
    'public key n': `${short(v.user_record.public_n, 40)} (${v.user_record.key_bits} bits)`,
    'key version': v.user_record.key_version,
    'private key stored?': v.private_key_present ? 'yes' : 'NO, never uploaded',
    created: v.user_record.created_at,
  };
  for (const [k, val] of Object.entries(rows)) kv.append(el('div', { class: 'k', text: k }), el('div', { class: 'v', text: String(val) }));
  const tb = $('#sv-table tbody');
  tb.replaceChildren();
  $('#sv-count').textContent = `${v.steps_table.length} row(s)`;
  if (!v.steps_table.length) tb.append(el('tr', {}, el('td', { colspan: 4, class: 'muted', text: 'No data yet. Upload some steps from the dashboard.' })));
  for (const r of v.steps_table) {
    const ct = el('td', { class: 'mono', title: 'Click to expand', text: short(r.ciphertext, 48) });
    ct.addEventListener('click', () => { ct.textContent = ct.textContent.includes('…') ? r.ciphertext : short(r.ciphertext, 48); });
    tb.append(el('tr', {}, el('td', { text: r.day }), ct, el('td', { class: 'mono', text: short(r.tag, 10) }), el('td', { text: r.updated_at })));
  }
}

// ============================================================ keys
async function renderKeys() {
  const pk = state.keys.publicKey;
  const kv = $('#key-info');
  kv.replaceChildren();
  const info = {
    owner: state.user.username,
    algorithm: 'Paillier (g = n + 1)',
    modulus: `${C.bitLength(pk.n)} bits`,
    'key version': state.user.key_version,
    fingerprint: await C.fingerprint(pk.n),
    'ciphertext size': `${C.ctWidth(pk.n) / 2} bytes`,
    'stored where': 'AES-GCM vault in this browser',
  };
  for (const [k, v] of Object.entries(info)) kv.append(el('div', { class: 'k', text: k }), el('div', { class: 'v', text: String(v) }));
  $('#key-n').textContent = pk.n.toString(16);
}

async function exportKey() {
  const vault = C.loadVault(state.user.username);
  if (!vault) throw new Error('No vault found in this browser');
  const blob = new Blob([JSON.stringify(vault, null, 2)], { type: 'application/json' });
  const a = el('a', { href: URL.createObjectURL(blob), download: `hefit-key-${state.user.username}.json` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('Encrypted backup downloaded. It is useless without your password.');
}

async function rotateKey() {
  const bits = Number($('#rotate-bits').value);
  const log = $('#key-log');
  log.replaceChildren();
  const old = state.keys;
  logLine(log, '1/5 Downloading all ciphertexts…');
  const { entries } = await api('GET', '/api/steps');
  logLine(log, `2/5 Verifying ${entries.length} tag(s) and decrypting with the OLD key…`);
  const plain = [];
  for (const e of entries) {
    if (!(await C.verifyTag(old.macKey, state.user.username, e))) throw new Error(`Tag invalid for ${e.day}; aborting rotation`);
    plain.push({ day: e.day, m: C.decryptHex(old.privateKey, e.ciphertext) });
  }
  logLine(log, `3/5 Generating a fresh ${bits}-bit key pair and MAC key…`);
  await nextFrame();
  const t0 = performance.now();
  const fresh = await C.withMac(await C.generateKeyPair(bits), await C.newMacKeyHex());
  logLine(log, `    keygen ${ms(performance.now() - t0)}`);
  logLine(log, '4/5 Re-encrypting under the NEW key…');
  const out = [];
  for (const p of plain) {
    const c = C.encryptInt(fresh.publicKey, p.m);
    out.push({ day: p.day, ciphertext: c, tag: await C.tagFor(fresh.macKey, state.user.username, p.day, c) });
  }
  const res = await api('POST', '/api/rotate-key', { public_n: fresh.publicKey.n.toString(16), key_bits: bits, entries: out });
  logLine(log, '5/5 Server swapped keys atomically. Sealing new vault and destroying the old key…');
  C.storeVault(await C.sealVault(state.user.username, state.password, fresh));
  state.keys = fresh;
  state.user = res.user;
  $('#user-chip').textContent = `${state.user.username} · ${state.user.key_bits}-bit`;
  logLine(log, `Done: ${res.reencrypted} entries re-encrypted, key version ${res.user.key_version}. Download a new backup; the old one is now useless.`, 'ok');
  await renderKeys();
  await loadWeek();
}

async function deleteAccount() {
  if (!confirm('Permanently delete your account and every ciphertext on the server, and remove the key from this browser? This cannot be undone.')) return;
  await api('DELETE', '/api/account');
  C.removeVault(state.user.username);
  toast('Account and keys deleted');
  signOut(false);
}

// ============================================================ boot
function init() {
  initTooltips();
  initTour(showTab);
  setToken(null); // keys are memory-only, so a reload always requires unlocking again

  $('#auth-tab-login').addEventListener('click', () => authMode('login'));
  $('#auth-tab-register').addEventListener('click', () => authMode('register'));
  $('#form-register').addEventListener('submit', (e) => onRegister(e).catch(handleErr));
  $('#form-login').addEventListener('submit', (e) => onLogin(e).catch(handleErr));
  $('#form-login').username.addEventListener('change', (e) => { $('#import-wrap').hidden = C.hasVault(e.target.value.trim()); });

  $$('#tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
  $('#logout-btn').addEventListener('click', () => signOut());
  $('#tour-btn').addEventListener('click', () => startTour());

  $('#week-prev').addEventListener('click', () => { state.weekStart = addDays(state.weekStart, -7); loadWeek().catch(handleErr); });
  $('#week-next').addEventListener('click', () => { state.weekStart = addDays(state.weekStart, 7); loadWeek().catch(handleErr); });
  $('#fill-demo').addEventListener('click', fillDemo);
  for (const [id, fn] of [['#upload-week', uploadWeek], ['#pad-week', padWeek], ['#compute', compute],
    ['#refresh-server', loadServerView], ['#key-export', exportKey], ['#key-rotate', rotateKey], ['#delete-account', deleteAccount]]) {
    const b = $(id);
    b.addEventListener('click', busy(b, async () => { try { await fn(); } catch (e) { handleErr(e); } }));
  }
  initAttacks();
  initBench();
}

init();
