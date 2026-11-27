// Guided onboarding walkthrough: a gliding spotlight + popover, keyboard accessible.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useApp } from '../App';
import { Btn } from './fx';

const STEPS = [
  { tab: 'dashboard', sel: '#week-card', title: 'Enter your steps',
    body: 'Type a step count for each day, or press “Fill demo data”. Nothing has left your device yet.' },
  { tab: 'dashboard', sel: '#upload-week', title: 'Encrypt & upload',
    body: 'Each value is encrypted with your Paillier public key and tagged with HMAC-SHA256 in the browser. Only the ciphertext and tag are uploaded.' },
  { tab: 'dashboard', sel: '#stats-card', title: 'Let the server do the maths',
    body: 'The server multiplies ciphertexts, which adds the hidden numbers. It returns E(total), E(distance) and E(calories). Your browser verifies them, then decrypts.' },
  { tab: 'server', sel: '#sv-card', title: 'See what the server sees',
    body: 'This is the server’s whole database for your account: hashes, a public key and ciphertexts. No step counts, no private key.' },
  { tab: 'attacks', sel: '#atk-malicious', title: 'Try to break it',
    body: 'Run dictionary attacks, switch the server into a malicious mode, and watch the client-side checks catch it.' },
  { tab: 'perf', sel: '#perf-card', title: 'Security vs. speed',
    body: 'Benchmark different key sizes live and see how stronger keys cost time and bandwidth.' },
  { tab: 'keys', sel: '#keys-grid', title: 'Own your keys',
    body: 'Download an encrypted backup, rotate to a new key, or delete everything. Without the backup and your password, nobody can recover your data, including us.' },
];

export default function Tour({ onClose }) {
  const { tab, setTab } = useApp();
  const [i, setI] = useState(0);
  const [rect, setRect] = useState(null);
  const [pop, setPop] = useState({ top: -999, left: -999 });
  const popRef = useRef(null);
  const s = STEPS[i];

  const measure = useCallback(() => {
    const el = document.querySelector(s.sel);
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const p = 8;
    setRect({ top: r.top - p, left: r.left - p, width: r.width + 2 * p, height: r.height + 2 * p });
    return true;
  }, [s]);

  // Switch tab if needed, wait for the slide transition, then scroll + spotlight.
  useEffect(() => {
    let cancelled = false;
    const needsTab = tab !== s.tab;
    if (needsTab) { setTab(s.tab); setRect(null); }
    const t = setTimeout(() => {
      if (cancelled) return;
      const el = document.querySelector(s.sel);
      if (el) {
        const r = el.getBoundingClientRect();
        const target = window.scrollY + r.top - Math.max(90, (window.innerHeight - r.height) / 2);
        window.scrollTo({ top: Math.max(0, target), behavior: 'instant' });
      }
      requestAnimationFrame(() => !cancelled && measure());
    }, needsTab ? 650 : 60);
    return () => { cancelled = true; clearTimeout(t); };
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    if (!rect || !popRef.current) return;
    const pw = popRef.current.offsetWidth, ph = popRef.current.offsetHeight, vw = window.innerWidth, vh = window.innerHeight;
    let top = rect.top + rect.height + 14;
    if (top + ph > vh - 8) top = rect.top - ph - 14;
    if (top < 8) top = Math.max(8, vh - ph - 16);
    const left = Math.min(Math.max(16, rect.left), vw - pw - 16);
    setPop({ top, left });
  }, [rect]);

  const end = useCallback(() => {
    try { localStorage.setItem('hefit:toured', '1'); } catch { /* ignore */ }
    setTab('dashboard');
    onClose();
  }, [onClose, setTab]);
  const next = useCallback(() => (i === STEPS.length - 1 ? end() : setI(i + 1)), [i, end]);
  const back = useCallback(() => i > 0 && setI(i - 1), [i]);

  useEffect(() => {
    const k = (e) => {
      if (e.key === 'Escape') end();
      if (e.key === 'ArrowRight') next();
      if (e.key === 'ArrowLeft') back();
    };
    const re = () => measure();
    document.addEventListener('keydown', k);
    window.addEventListener('resize', re);
    window.addEventListener('scroll', re, { passive: true });
    return () => { document.removeEventListener('keydown', k); window.removeEventListener('resize', re); window.removeEventListener('scroll', re); };
  }, [end, next, back, measure]);

  return (
    <div className="tour-layer">
      <motion.div className="tour-spot" initial={false}
        animate={rect ? { ...rect, opacity: 1 } : { top: window.innerHeight / 2, left: window.innerWidth / 2, width: 0, height: 0, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 170, damping: 24 }} />
      <AnimatePresence mode="wait">
        <motion.div key={i} ref={popRef} className="card tour-pop" role="dialog" aria-modal="true" aria-labelledby="tour-title"
          style={pop} initial={{ opacity: 0, y: 14, scale: 0.95 }} animate={{ opacity: rect ? 1 : 0, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8, scale: 0.97 }}
          transition={{ type: 'spring', stiffness: 260, damping: 24 }}>
          <div className="tc">Step {i + 1} of {STEPS.length}</div>
          <h3 id="tour-title">{s.title}</h3>
          <p>{s.body}</p>
          <div className="tour-dots">{STEPS.map((_, j) => <i key={j} className={j <= i ? 'on' : ''} />)}</div>
          <div className="ta">
            <Btn size="sm" onClick={end} magnetic={false}>Skip</Btn>
            <span className="sp" />
            <Btn size="sm" onClick={back} disabled={i === 0} magnetic={false}>Back</Btn>
            <Btn size="sm" variant="primary" onClick={next} magnetic={false} autoFocus>{i === STEPS.length - 1 ? 'Finish' : 'Next'}</Btn>
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
