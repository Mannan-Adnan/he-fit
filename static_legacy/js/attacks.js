// Attack Lab: empirical demonstrations of attacks and the countermeasures in place.
import * as C from './crypto.js';
import { api, ApiError } from './api.js';
import { state } from './state.js';
import { $, $$, logLine, short, fmt, ms, busy, nextFrame, toast } from './ui.js';
import { fetchSummary, decryptSummary } from './app.js';

const DICT_MAX = 30_000;

export function syncTamperRadio() {
  const mode = state.user?.tamper_mode || 'off';
  $$('#tamper-modes input').forEach((r) => { r.checked = r.value === mode; });
}

// ---------------------------------------------------------------- ① dictionary
async function dictionary(deterministic) {
  const log = $('#dict-log');
  log.replaceChildren();
  const pk = state.keys.publicKey;
  const n = pk.n, n2 = n * n;
  const secret = Number($('#dict-secret').value);
  if (!Number.isInteger(secret) || secret < 0 || secret > DICT_MAX) throw new Error(`Pick an integer 0–${fmt(DICT_MAX)}`);

  // Victim's ciphertext as the server / an eavesdropper would see it.
  const target = deterministic ? (1n + n * BigInt(secret)) % n2 /* r = 1: textbook, deterministic */ : C.bigFromHex(C.encryptInt(pk, secret));
  logLine(log, `Victim ciphertext: 0x${short(target.toString(16), 16)}`);
  logLine(log, deterministic ? 'Mode: DETERMINISTIC (r fixed to 1). Same m always gives the same c.' : 'Mode: RANDOMISED Paillier (fresh r per encryption)', 'em');
  logLine(log, `Attacker encrypts every candidate 0…${fmt(DICT_MAX)} with the public key and compares…`);
  await nextFrame();

  const t0 = performance.now();
  let found = -1, tries = 0;
  for (let m = 0; m <= DICT_MAX; m++) {
    tries++;
    if ((1n + n * BigInt(m)) % n2 === target) { found = m; break; }
    if (m % 4000 === 0) await nextFrame();
  }
  const dt = performance.now() - t0;
  if (found >= 0) {
    logLine(log, `✗ BROKEN after ${fmt(tries)} guesses (${ms(dt)}): steps = ${fmt(found)}`, 'bad');
    logLine(log, `Even faster: with r = 1, c = 1 + m·n, so m = (c − 1) / n = ${((target - 1n) / n).toString()} directly.`, 'bad');
  } else {
    logLine(log, `✓ No match in ${fmt(tries)} guesses (${ms(dt)}). The ciphertext hides m.`, 'ok');
    // An attacker would need the victim's r as well: brute-forcing r ∈ Z*_n is hopeless.
    const sample = 20;
    const t1 = performance.now();
    let hit = false;
    for (let i = 0; i < sample; i++) if (C.bigFromHex(C.encryptInt(pk, secret)) === target) hit = true;
    const per = (performance.now() - t1) / sample;
    logLine(log, `Even knowing m = ${fmt(secret)}, re-encrypting it ${sample}× produced ${hit ? 'a' : 'no'} matching ciphertext (r is fresh each time).`, hit ? 'bad' : 'ok');
    logLine(log, `Matching would need the right r out of ≈2^${C.bitLength(n)} values: ~${ms(per)} each → longer than the age of the universe.`, 'ok');
    logLine(log, 'Countermeasure: randomised encryption (IND-CPA). Never disable r.', 'em');
  }
}

// ---------------------------------------------------------------- ② malicious server
async function setTamper(mode) {
  const r = await api('POST', '/api/demo/tamper', { mode });
  state.user.tamper_mode = r.tamper_mode;
  toast(mode === 'off' ? 'Server is honest again' : `Server switched to “${mode}” attack mode`);
}

function uploadedTruth() {
  const up = state.days.filter((d) => d.ciphertext && d.value != null && d.status !== 'dirty');
  return up.reduce((a, d) => a + d.value, 0);
}

async function malicious(verify) {
  const log = $('#mal-log');
  log.replaceChildren();
  const s = await fetchSummary();
  if (!s.count) { logLine(log, 'No ciphertexts for the displayed week. Upload some steps on the Dashboard first.', 'bad'); return; }
  logLine(log, `Server mode: ${state.user.tamper_mode} · returned E(total) for ${s.count} day(s)`);
  logLine(log, `What you actually uploaded: ${fmt(uploadedTruth())} steps`);
  if (verify) {
    const v = await C.verifySummary(state.keys, state.user.username, s);
    logLine(log, `HMAC tags: ${v.badTags.length ? `INVALID on ${v.badTags.join(', ')}` : 'all valid'}`, v.badTags.length ? 'bad' : 'ok');
    logLine(log, `Π cᵢ mod n² == E(total): ${v.sumOk ? 'yes' : 'NO'}`, v.sumOk ? 'ok' : 'bad');
    logLine(log, `E(total)^k == E(derived): ${v.scalarOk ? 'yes' : 'NO'}  (verified in ${ms(v.ms)})`, v.scalarOk ? 'ok' : 'bad');
    if (!v.ok) { logLine(log, '✓ Tampering DETECTED. Result rejected, nothing decrypted.', 'em'); return; }
    const r = decryptSummary(s);
    logLine(log, `✓ Verified result: ${fmt(r.total)} steps`, 'ok');
  } else {
    const r = decryptSummary(s);
    const lie = r.total !== uploadedTruth();
    logLine(log, `Decrypted without checks: ${fmt(r.total)} steps · ${fmt(r.km, 2)} km`, lie ? 'bad' : 'ok');
    if (lie) logLine(log, '✗ The client silently accepted a falsified result. Decryption alone cannot tell.', 'bad');
  }
}

// ---------------------------------------------------------------- ③ malleability
async function malleability() {
  const log = $('#mall-log');
  log.replaceChildren();
  const pk = state.keys.publicKey, sk = state.keys.privateKey;
  const m = BigInt($('#mall-m').value || 0), k = BigInt($('#mall-k').value || 0), s = BigInt($('#mall-s').value || 0);
  if (m < 0n || k < 0n || s < 0n) throw new Error('Use non-negative integers');
  const c = C.bigFromHex(C.encryptInt(pk, m));
  logLine(log, `c  = E(${m})            = 0x${short(c.toString(16), 12)}`);
  const c1 = pk.plaintextAddition(c, k);
  logLine(log, `c' = c · g^${k} mod n²     = 0x${short(c1.toString(16), 12)}`);
  const c2 = pk.multiply(c, s);
  logLine(log, `c" = c^${s} mod n²         = 0x${short(c2.toString(16), 12)}`);
  logLine(log, 'Nobody decrypted anything above. Now the owner decrypts:', 'em');
  logLine(log, `D(c') = ${sk.decrypt(c1)}  (= ${m} + ${k})`, 'ok');
  logLine(log, `D(c") = ${sk.decrypt(c2)}  (= ${m} × ${s})`, 'ok');
  logLine(log, 'This is useful for analytics and dangerous for integrity, so HE-Fit tags every ciphertext with HMAC.', 'em');
}

// ---------------------------------------------------------------- ④ online guessing
async function guess(username) {
  const t0 = performance.now();
  try {
    await api('POST', '/api/login', { username, auth_key: C.toHex(crypto.getRandomValues(new Uint8Array(32))) });
    return { status: 200, t: performance.now() - t0 };
  } catch (e) {
    return { status: e instanceof ApiError ? e.status : 0, t: performance.now() - t0 };
  }
}

async function bruteForce() {
  const log = $('#brute-log');
  log.replaceChildren();
  const me = state.user.username;
  const ghost = `nobody_${Math.random().toString(36).slice(2, 8)}`;
  logLine(log, `Timing probe: 3 wrong guesses against “${me}” (exists) and 3 against “${ghost}” (doesn't exist)`, 'em');
  const a = [], b = [];
  for (let i = 0; i < 3; i++) { a.push((await guess(me)).t); b.push((await guess(ghost)).t); }
  const avg = (x) => x.reduce((p, q) => p + q, 0) / x.length;
  logLine(log, `existing user: ${ms(avg(a))} avg · unknown user: ${ms(avg(b))} avg`, 'ok');
  logLine(log, 'Both paths run scrypt, so response time does not reveal which accounts exist.', 'ok');
  logLine(log, `Now hammering “${ghost}” until the rate limiter trips…`, 'em');
  for (let i = 4; i <= 7; i++) {
    const r = await guess(ghost);
    const blocked = r.status === 429;
    logLine(log, `attempt ${i}: HTTP ${r.status} ${blocked ? 'Too Many Requests (blocked)' : 'Unauthorized'} · ${ms(r.t)}`, blocked ? 'ok' : '');
  }
  logLine(log, 'Countermeasure: 5 failures per (username, IP) per 5 minutes. Offline cracking is slowed by PBKDF2 (310k) + scrypt.', 'em');
}

export function initAttacks() {
  const bind = (id, fn) => { const b = $(id); b.addEventListener('click', busy(b, fn)); };
  bind('#dict-det', () => dictionary(true));
  bind('#dict-rand', () => dictionary(false));
  bind('#mal-naive', () => malicious(false));
  bind('#mal-verified', () => malicious(true));
  bind('#mall-run', malleability);
  bind('#brute-run', bruteForce);
  $$('#tamper-modes input').forEach((r) => r.addEventListener('change', () => setTamper(r.value).catch((e) => toast(e.message, true))));
}
