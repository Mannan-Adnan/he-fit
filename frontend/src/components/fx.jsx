import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useMotionValue, useSpring } from 'framer-motion';
import Icon from './Icons';
import { prefersReducedMotion } from '../lib/util';

const GLYPHS = '0123456789abcdef#$%&*+=?@<>/\\{}[]';
const rnd = () => GLYPHS[(Math.random() * GLYPHS.length) | 0];

/* ------------------------------------------------------------------ Scramble
 * Text that "decrypts" itself: characters churn through random glyphs and
 * lock into place left-to-right. Re-runs whenever `text` (or `replay`) changes. */
export function Scramble({ text, duration = 900, delay = 0, className, as: Tag = 'span', replay }) {
  const [out, setOut] = useState(text);
  useEffect(() => {
    const target = String(text ?? '');
    if (prefersReducedMotion()) { setOut(target); return undefined; }
    let raf, start;
    const t0 = setTimeout(() => {
      const step = (t) => {
        start ??= t;
        const p = Math.min(1, (t - start) / duration);
        const lock = Math.floor(p * target.length);
        let s = '';
        for (let i = 0; i < target.length; i++) s += i < lock || target[i] === ' ' ? target[i] : rnd();
        setOut(s);
        if (p < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    }, delay);
    return () => { clearTimeout(t0); cancelAnimationFrame(raf); };
  }, [text, duration, delay, replay]);
  return <Tag className={className}>{out}</Tag>;
}

/* ------------------------------------------------------------------ CountUp */
export function CountUp({ value, format = (v) => Math.round(v).toLocaleString(), duration = 1400 }) {
  const [v, setV] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    if (value == null || Number.isNaN(value)) return undefined;
    if (prefersReducedMotion()) { setV(value); from.current = value; return undefined; }
    let raf, start;
    const a = from.current, b = value;
    const step = (t) => {
      start ??= t;
      const p = Math.min(1, (t - start) / duration);
      const e = 1 - Math.pow(2, -10 * p); // easeOutExpo
      setV(a + (b - a) * (p === 1 ? 1 : e));
      if (p < 1) raf = requestAnimationFrame(step);
      else from.current = b;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <>{value == null ? '—' : format(v)}</>;
}

/* ------------------------------------------------------------------ GlowCard
 * Glass card whose border and surface light up under the cursor. */
export const cardIn = {
  hidden: { opacity: 0, y: 28, scale: 0.97, filter: 'blur(6px)' },
  // filter is cleared at the end so it doesn't become a backdrop root and kill the glass blur
  show: (i = 0) => ({ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)', transitionEnd: { filter: 'none' }, transition: { delay: 0.08 * i, type: 'spring', stiffness: 120, damping: 18 } }),
};
export function GlowCard({ children, className = '', live, i = 0, ...rest }) {
  const ref = useRef(null);
  const onMove = (e) => {
    const r = ref.current.getBoundingClientRect();
    ref.current.style.setProperty('--mx', `${e.clientX - r.left}px`);
    ref.current.style.setProperty('--my', `${e.clientY - r.top}px`);
  };
  const onLeave = () => { ref.current.style.setProperty('--mx', '-500px'); ref.current.style.setProperty('--my', '-500px'); };
  return (
    <motion.div ref={ref} className={`card ${live ? 'live' : ''} ${className}`} onMouseMove={onMove} onMouseLeave={onLeave}
      variants={cardIn} initial="hidden" animate="show" custom={i} {...rest}>
      {children}
    </motion.div>
  );
}

/* ------------------------------------------------------------------ Btn
 * Magnetic button with ripple + automatic busy state for async handlers. */
export function Btn({ variant = 'ghost', size, icon, children, onClick, disabled, className = '', block, magnetic = true, type = 'button', ...rest }) {
  const [busy, setBusy] = useState(false);
  const [ripples, setRipples] = useState([]);
  const x = useMotionValue(0), y = useMotionValue(0);
  const sx = useSpring(x, { stiffness: 300, damping: 18 }), sy = useSpring(y, { stiffness: 300, damping: 18 });
  const ref = useRef(null);
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  const move = (e) => {
    if (!magnetic || block) return;
    const r = ref.current.getBoundingClientRect();
    x.set((e.clientX - r.left - r.width / 2) * 0.22);
    y.set((e.clientY - r.top - r.height / 2) * 0.3);
  };
  const leave = () => { x.set(0); y.set(0); };
  const click = async (e) => {
    const r = ref.current.getBoundingClientRect();
    const id = Math.random();
    setRipples((rs) => [...rs, { id, x: e.clientX - r.left, y: e.clientY - r.top, s: Math.max(r.width, r.height) * 2.2 }]);
    setTimeout(() => mounted.current && setRipples((rs) => rs.filter((q) => q.id !== id)), 700);
    if (!onClick || busy) return;
    const res = onClick(e);
    if (res && typeof res.then === 'function') {
      setBusy(true);
      try { await res; } finally { if (mounted.current) setBusy(false); }
    }
  };
  const cls = ['btn', variant, size, block && 'block', className].filter(Boolean).join(' ');
  return (
    <motion.button ref={ref} type={type} className={cls} style={{ x: sx, y: sy }} onMouseMove={move} onMouseLeave={leave}
      onClick={click} disabled={disabled || busy} whileTap={{ scale: 0.96 }} {...rest}>
      {ripples.map((r) => (
        <motion.span key={r.id} className="ripple" style={{ left: r.x, top: r.y, width: r.s, height: r.s }}
          initial={{ scale: 0, opacity: 0.5 }} animate={{ scale: 1, opacity: 0 }} transition={{ duration: 0.65, ease: 'easeOut' }} />
      ))}
      {busy ? <span className="spinner" /> : icon ? <Icon name={icon} /> : null}
      {children}
    </motion.button>
  );
}

/* ------------------------------------------------------------------ Segmented */
export function Segmented({ options, value, onChange, id, className = '' }) {
  return (
    <div className={`seg ${className}`} role="tablist">
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={value === o.value}
          className={value === o.value ? 'active' : ''} onClick={() => onChange(o.value)}>
          {value === o.value && <motion.span layoutId={`seg-${id}`} className="seg-pill" transition={{ type: 'spring', stiffness: 400, damping: 32 }} />}
          {o.label}
          {o.hint && <small>{o.hint}</small>}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ Terminal + useLog */
export function useLog() {
  const [lines, setLines] = useState([]);
  const push = useCallback((text, cls = '') => setLines((l) => [...l, { id: l.length + Math.random(), text, cls }]), []);
  const clear = useCallback(() => setLines([]), []);
  return [lines, push, clear];
}
export function Terminal({ lines, title = 'session', idle = 'Waiting for input…', maxHeight }) {
  const body = useRef(null);
  useLayoutEffect(() => { if (body.current) body.current.scrollTop = body.current.scrollHeight; }, [lines]);
  return (
    <div className="term" aria-live="polite">
      <div className="bar"><i style={{ background: '#fb3f6c' }} /><i style={{ background: '#fbbf24' }} /><i style={{ background: '#34d399' }} /><span>{title}</span></div>
      <div className="body" ref={body} style={maxHeight ? { maxHeight } : undefined}>
        {!lines.length && <div className="ln muted">{idle} <span className="caret" /></div>}
        <AnimatePresence initial={false}>
          {lines.map((l) => (
            <motion.div key={l.id} className={`ln ${l.cls}`} initial={{ opacity: 0, x: -12, filter: 'blur(4px)' }}
              animate={{ opacity: 1, x: 0, filter: 'blur(0px)' }} transition={{ duration: 0.28 }}>{l.text}</motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ ProgressRing */
export function Ring({ value, size = 84, stroke = 8, children, colors = ['#22d3ee', '#a855f7', '#ec4899'], id = 'rg' }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, value || 0));
  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)', overflow: 'visible' }}>
        <defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1">{colors.map((col, i) => <stop key={col} offset={i / (colors.length - 1)} stopColor={col} />)}</linearGradient></defs>
        <circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,.07)" strokeWidth={stroke} fill="none" />
        <motion.circle cx={size / 2} cy={size / 2} r={r} stroke={`url(#${id})`} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - p) }}
          transition={{ duration: 1.6, ease: [0.16, 1, 0.3, 1] }} style={{ filter: `drop-shadow(0 0 6px ${colors[1]})` }} />
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', textAlign: 'center' }}>{children}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ Toasts */
const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const toast = useCallback((msg, bad = false) => {
    const id = Math.random();
    const life = bad ? 6000 : 3600;
    setItems((it) => [...it.slice(-3), { id, msg, bad, life }]);
    setTimeout(() => setItems((it) => it.filter((t) => t.id !== id)), life);
  }, []);
  return (
    <ToastCtx.Provider value={toast}>
      {children}
      <div className="toasts" role="status">
        <AnimatePresence>
          {items.map((t) => (
            <motion.div key={t.id} layout className={`toast ${t.bad ? 'bad' : ''}`}
              initial={{ opacity: 0, x: 80, scale: 0.9 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={{ opacity: 0, x: 80, scale: 0.9 }}
              transition={{ type: 'spring', stiffness: 260, damping: 24 }}>
              <Icon name={t.bad ? 'alert' : 'sparkles'} />
              <span>{t.msg}</span>
              <motion.i className="life" initial={{ width: '100%' }} animate={{ width: '0%' }} transition={{ duration: t.life / 1000, ease: 'linear' }} />
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

/* ------------------------------------------------------------------ Tooltips for any [data-tip] */
export function TooltipLayer() {
  const [tip, setTip] = useState(null);
  const ref = useRef(null);
  useEffect(() => {
    const show = (e) => {
      const t = e.target.closest?.('[data-tip]');
      if (t) setTip({ text: t.dataset.tip, rect: t.getBoundingClientRect() });
    };
    const hide = (e) => { if (e.target.closest?.('[data-tip]')) setTip(null); };
    const hideAll = () => setTip(null);
    document.addEventListener('mouseover', show);
    document.addEventListener('focusin', show);
    document.addEventListener('mouseout', hide);
    document.addEventListener('focusout', hide);
    window.addEventListener('scroll', hideAll, true);
    return () => {
      document.removeEventListener('mouseover', show);
      document.removeEventListener('focusin', show);
      document.removeEventListener('mouseout', hide);
      document.removeEventListener('focusout', hide);
      window.removeEventListener('scroll', hideAll, true);
    };
  }, []);
  const [pos, setPos] = useState({ left: -999, top: -999 });
  useLayoutEffect(() => {
    if (!tip || !ref.current) return;
    const r = tip.rect, tw = ref.current.offsetWidth, th = ref.current.offsetHeight;
    const left = Math.min(Math.max(8, r.left + r.width / 2 - tw / 2), window.innerWidth - tw - 8);
    let top = r.top - th - 10;
    if (top < 8) top = r.bottom + 10;
    setPos({ left, top });
  }, [tip]);
  return (
    <AnimatePresence>
      {tip && (
        <motion.div ref={ref} role="tooltip" className="tip" style={pos} key={tip.text}
          initial={{ opacity: 0, y: 6, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }}
          transition={{ duration: 0.16 }}>{tip.text}</motion.div>
      )}
    </AnimatePresence>
  );
}

/* ------------------------------------------------------------------ Modal (confirm) */
export function Confirm({ open, title, children, confirmLabel = 'Confirm', danger, onConfirm, onClose }) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="modal-bg" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.div className="card modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}
            initial={{ y: 40, scale: 0.92, opacity: 0 }} animate={{ y: 0, scale: 1, opacity: 1 }} exit={{ y: 20, scale: 0.95, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 260, damping: 22 }}>
            <h2>{title}</h2>
            <div>{children}</div>
            <div className="actions" style={{ justifyContent: 'flex-end' }}>
              <Btn onClick={onClose} magnetic={false}>Cancel</Btn>
              <Btn variant={danger ? 'danger' : 'primary'} onClick={async () => { await onConfirm(); onClose(); }} magnetic={false}>{confirmLabel}</Btn>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ------------------------------------------------------------------ Info dot */
export const Info = ({ tip }) => <i className="info" tabIndex={0} data-tip={tip}>i</i>;
