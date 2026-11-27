export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const MAX_STEPS = 100_000;
export const DAILY_GOAL = 10_000;

export const short = (hex, n = 18) => (hex && hex.length > 2 * n + 3 ? `${hex.slice(0, n)}…${hex.slice(-n)}` : hex || '');
export const fmt = (x, d = 0) => Number(x).toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
export const ms = (x) => (x < 1 ? `${(x * 1000).toFixed(0)} µs` : x < 1000 ? `${x.toFixed(1)} ms` : `${(x / 1000).toFixed(2)} s`);
export const bytes = (b) => (b < 1024 ? `${b} B` : `${(b / 1024).toFixed(1)} KB`);
export const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
export const sleep = (t) => new Promise((r) => setTimeout(r, t));

export function mondayOf(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}
export function iso(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}
export function weekLabel(start) {
  const e = addDays(start, 6);
  const o = { month: 'short', day: 'numeric' };
  return `${start.toLocaleDateString(undefined, o)} – ${e.toLocaleDateString(undefined, o)}`;
}
export function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Burning the midnight oil' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}
export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
