// Guided onboarding walkthrough: spotlight + popover, keyboard accessible.
import { $ } from './ui.js';

const STEPS = [
  { tab: 'dashboard', sel: '#week-card', title: 'Enter your steps',
    body: 'Type a step count for each day, or press “Fill demo data”. Nothing has left your device yet.' },
  { tab: 'dashboard', sel: '#upload-week', title: 'Encrypt & upload',
    body: 'Each value is encrypted with your Paillier public key and tagged with HMAC-SHA256 in the browser. Only the ciphertext and tag are uploaded.' },
  { tab: 'dashboard', sel: '#stats-card', title: 'Let the server do the maths',
    body: 'The server multiplies ciphertexts, which adds the hidden numbers. It sends back E(total), E(distance) and E(calories). Your browser verifies them and then decrypts.' },
  { tab: 'server', sel: '#view-server .card', title: 'See what the server sees',
    body: 'This is the server’s whole database for your account: hashes, a public key and ciphertexts. There are no step counts and no private key.' },
  { tab: 'attacks', sel: '#atk-malicious', title: 'Try to break it',
    body: 'Run dictionary attacks, switch the server into a malicious mode, and watch the client-side checks catch it.' },
  { tab: 'perf', sel: '#view-perf .card', title: 'Security vs. speed',
    body: 'Benchmark different key sizes live and see how stronger keys cost time and bandwidth.' },
  { tab: 'keys', sel: '#view-keys .grid-2', title: 'Own your keys',
    body: 'Download an encrypted backup, rotate to a new key, or delete everything. Without the backup and your password, nobody can recover your data, including us.' },
];

let i = 0;
let showTab = () => {};

function place() {
  const s = STEPS[i];
  showTab(s.tab);
  const target = $(s.sel);
  const spot = $('#tour-spot'), pop = $('#tour-pop');
  $('#tour-count').textContent = `Step ${i + 1} of ${STEPS.length}`;
  $('#tour-title').textContent = s.title;
  $('#tour-body').textContent = s.body;
  $('#tour-back').disabled = i === 0;
  $('#tour-next').textContent = i === STEPS.length - 1 ? 'Finish' : 'Next';
  requestAnimationFrame(() => {
    target.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = target.getBoundingClientRect();
    const p = 6;
    Object.assign(spot.style, { top: `${r.top - p}px`, left: `${r.left - p}px`, width: `${r.width + 2 * p}px`, height: `${r.height + 2 * p}px` });
    const pw = pop.offsetWidth, ph = pop.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
    let top = r.bottom + 14;
    if (top + ph > vh - 8) top = r.top - ph - 14;
    if (top < 8) top = Math.max(8, vh - ph - 16);
    const left = Math.min(Math.max(16, r.left), vw - pw - 16);
    Object.assign(pop.style, { top: `${top}px`, left: `${left}px` });
    $('#tour-next').focus();
  });
}

function end() {
  $('#tour-layer').hidden = true;
  try { localStorage.setItem('hefit:toured', '1'); } catch { /* ignore */ }
  showTab('dashboard');
}

export function startTour() {
  i = 0;
  $('#tour-layer').hidden = false;
  place();
}

export function initTour(tabFn) {
  showTab = tabFn;
  $('#tour-next').addEventListener('click', () => { if (i === STEPS.length - 1) end(); else { i++; place(); } });
  $('#tour-back').addEventListener('click', () => { if (i > 0) { i--; place(); } });
  $('#tour-skip').addEventListener('click', end);
  document.addEventListener('keydown', (e) => {
    if ($('#tour-layer').hidden) return;
    if (e.key === 'Escape') end();
    if (e.key === 'ArrowRight') $('#tour-next').click();
    if (e.key === 'ArrowLeft') $('#tour-back').click();
  });
  window.addEventListener('resize', () => { if (!$('#tour-layer').hidden) place(); });
}
