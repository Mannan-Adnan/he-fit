// Security-vs-usability benchmark, executed live in the browser.
import * as C from './crypto.js';
import { $, el, ms, bytes, busy, nextFrame } from './ui.js';

const SECURITY = { 1024: '80-bit (broken-ish)', 2048: '112-bit', 3072: '128-bit' };

async function timeIt(fn, reps) {
  const t0 = performance.now();
  for (let i = 0; i < reps; i++) fn(i);
  return (performance.now() - t0) / reps;
}

async function benchOne(bits) {
  const t0 = performance.now();
  const { publicKey: pk, privateKey: sk } = await C.generateKeyPair(bits);
  const keygen = performance.now() - t0;
  await nextFrame();
  const cts = [];
  const enc = await timeIt((i) => cts.push(pk.encrypt(BigInt(5000 + i))), 10);
  await nextFrame();
  const dec = await timeIt((i) => sk.decrypt(cts[i % cts.length]), 10);
  await nextFrame();
  let acc = cts[0];
  const add = await timeIt((i) => { acc = pk.addition(acc, cts[i % cts.length]); }, 300);
  const mul = await timeIt(() => pk.multiply(acc, 762n), 10);
  const ctBytes = C.ctWidth(pk.n) / 2;
  return { bits, keygen, enc, dec, add, mul, ctBytes, weekUpload: 7 * (ctBytes * 2 + 64 + 40) };
}

function chart(rows) {
  const box = $('#bench-chart');
  const W = 700, rowH = 26, pad = 110, H = rows.length * rowH * 2 + 40;
  const max = Math.max(...rows.flatMap((r) => [r.enc, r.dec]));
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Encryption and decryption time by key size');
  const add = (tag, a, t) => { const n = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(a)) n.setAttribute(k, v); if (t != null) n.textContent = t; svg.append(n); };
  let y = 10;
  for (const r of rows) {
    for (const [label, v, cls] of [['encrypt', r.enc, 'bar'], ['decrypt', r.dec, 'bar alt']]) {
      const w = Math.max(2, (v / max) * (W - pad - 90));
      add('text', { x: pad - 8, y: y + 16, 'text-anchor': 'end' }, `${r.bits}-bit ${label}`);
      add('rect', { x: pad, y: y + 3, width: w, height: rowH - 8, rx: 5, class: cls });
      add('text', { x: pad + w + 6, y: y + 16, class: 'val' }, ms(v));
      y += rowH;
    }
    y += 8;
  }
  box.replaceChildren(svg);
}

async function run() {
  const sizes = [1024, 2048, ...($('#bench-3072').checked ? [3072] : [])];
  const tb = $('#bench-table tbody');
  tb.replaceChildren();
  const rows = [];
  for (const bits of sizes) {
    const pending = el('tr', {}, el('td', { text: `${bits}` }), el('td', { colspan: 8, class: 'muted', text: 'generating keys and measuring…' }));
    tb.append(pending);
    await nextFrame();
    const r = await benchOne(bits);
    rows.push(r);
    pending.replaceWith(el('tr', {},
      el('td', { text: `${bits}-bit` }), el('td', { text: SECURITY[bits] }), el('td', { text: ms(r.keygen) }),
      el('td', { text: ms(r.enc) }), el('td', { text: ms(r.dec) }), el('td', { text: ms(r.add) }), el('td', { text: ms(r.mul) }),
      el('td', { text: bytes(r.ctBytes) }), el('td', { text: bytes(r.weekUpload) })));
    chart(rows);
  }
}

export function initBench() {
  const b = $('#bench-run');
  b.addEventListener('click', busy(b, run));
}
