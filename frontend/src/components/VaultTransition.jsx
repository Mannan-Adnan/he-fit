import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Scramble } from './fx';
import { aura } from './Aurora';
import { prefersReducedMotion } from '../lib/util';

const hexWall = (n) => Array.from({ length: n }, () => '0123456789abcdef'[(Math.random() * 16) | 0]).join('');

/**
 * Cinematic vault doors used for sign-in and sign-out.
 *  unlock: doors slam shut over the login → dial spins → lock opens → doors slide apart onto the dashboard
 *  lock:   doors slam shut over the app   → lock closes, keys wiped → doors slide apart onto the login
 * onMid fires while the doors are closed (the view underneath is swapped), onDone when they're open.
 */
export default function VaultTransition({ mode, name, onMid, onDone }) {
  const unlock = mode === 'unlock';
  const [phase, setPhase] = useState('close'); // close -> spin -> click -> open
  const cb = useRef({ onMid, onDone });
  cb.current = { onMid, onDone };
  const wallL = useMemo(() => hexWall(9000), []);
  const wallR = useMemo(() => hexWall(9000), []);

  useEffect(() => {
    const fast = prefersReducedMotion();
    const T = fast ? { spin: 10, click: 20, mid: 30, open: 40, done: 400 }
      : unlock ? { spin: 600, click: 1450, mid: 1950, open: 2050, done: 3000 }
        : { spin: 600, click: 1150, mid: 1600, open: 1750, done: 2700 };
    aura.pulse(unlock ? 0.8 : 0.4);
    const ids = [
      setTimeout(() => setPhase('spin'), T.spin),
      setTimeout(() => { setPhase('click'); aura.pulse(1.3); }, T.click),
      setTimeout(() => cb.current.onMid(), T.mid),
      setTimeout(() => setPhase('open'), T.open),
      setTimeout(() => cb.current.onDone(), T.done),
    ];
    return () => ids.forEach(clearTimeout);
  }, [unlock]);

  const open = phase === 'open';
  const clicked = phase === 'click' || open;
  const shackleUp = unlock ? clicked : !clicked;
  const doorT = open ? { duration: 0.95, ease: [0.7, 0, 0.2, 1] } : { duration: 0.6, ease: [0.7, 0, 0.25, 1] };

  const title = unlock
    ? (clicked ? 'Access granted' : 'Decrypting your vault')
    : (clicked ? 'Vault sealed' : 'Sealing vault');
  const sub = unlock
    ? (clicked ? `welcome back, ${name}` : 'AES-256-GCM · PBKDF2 · 310,000 rounds')
    : (clicked ? 'private key wiped from memory' : 'destroying session keys');

  return (
    <motion.div className="vault" initial={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.2 } }} aria-live="assertive">
      <motion.div className="door l" initial={{ x: '-101%' }} animate={{ x: open ? '-101%' : '0%' }} transition={doorT}>
        <div className="hexwall">{wallL}</div>
      </motion.div>
      <motion.div className="door r" initial={{ x: '101%' }} animate={{ x: open ? '101%' : '0%' }} transition={doorT}>
        <div className="hexwall">{wallR}</div>
      </motion.div>

      <motion.div className="core" initial={{ opacity: 0, scale: 0.6 }}
        animate={open ? { opacity: 0, scale: 1.8, filter: 'blur(10px)' } : { opacity: 1, scale: 1, filter: 'blur(0px)' }}
        transition={open ? { duration: 0.55, ease: 'easeIn' } : { delay: 0.35, type: 'spring', stiffness: 160, damping: 18 }}>
        <div className="core-in">
          <div className="rings">
            <Dial speed={phase === 'spin' ? 1.1 : 6} r={104} dash="2 10" color="#22d3ee" w={3} />
            <Dial speed={phase === 'spin' ? 0.8 : 9} r={88} dash="40 14 6 14" color="#a855f7" w={2.5} reverse />
            <Dial speed={phase === 'spin' ? 1.6 : 12} r={72} dash="1 6" color="#f472b6" w={6} />
            <motion.div style={{ position: 'absolute', width: 120, height: 120, borderRadius: '50%', background: 'radial-gradient(circle, rgba(139,92,246,.55), transparent 70%)' }}
              animate={{ scale: clicked ? [1, 1.8, 1.2] : [1, 1.15, 1] }} transition={{ duration: clicked ? 0.6 : 1.4, repeat: clicked ? 0 : Infinity }} />
            <LockGlyph up={shackleUp} ok={clicked} unlock={unlock} />
          </div>
          <Scramble className="msg grad-text" text={title} duration={550} />
          <Scramble className="msg2" text={sub} duration={700} />
        </div>
      </motion.div>

      {clicked && !open && (
        <motion.div className="flash" initial={{ opacity: 0.9, scale: 0.2 }} animate={{ opacity: 0, scale: 2.4 }} transition={{ duration: 0.8, ease: 'easeOut' }} />
      )}
    </motion.div>
  );
}

function Dial({ r, dash, color, w, speed, reverse }) {
  return (
    <motion.svg className="r" viewBox="0 0 220 220" animate={{ rotate: reverse ? -360 : 360 }}
      transition={{ duration: speed, repeat: Infinity, ease: 'linear' }} key={speed}>
      <circle cx="110" cy="110" r={r} fill="none" stroke={color} strokeWidth={w} strokeDasharray={dash} opacity=".85"
        style={{ filter: `drop-shadow(0 0 6px ${color})` }} />
    </motion.svg>
  );
}

function LockGlyph({ up, ok, unlock }) {
  const color = ok ? (unlock ? '#34d399' : '#a5b4fc') : '#ffffff';
  return (
    <svg viewBox="0 0 64 64" width="64" height="64" style={{ position: 'relative', overflow: 'visible', filter: `drop-shadow(0 0 14px ${color})` }}>
      <motion.path d="M20 30V22a12 12 0 0 1 24 0v8" fill="none" stroke={color} strokeWidth="5" strokeLinecap="round"
        animate={{ y: up ? -9 : 0, rotate: up ? -12 : 0 }} style={{ originX: '44px', originY: '30px' }}
        transition={{ type: 'spring', stiffness: 420, damping: 14 }} />
      <rect x="14" y="29" width="36" height="27" rx="6" fill={color} style={{ transition: 'fill .3s' }} />
      <circle cx="32" cy="41" r="3.6" fill="#0b0d22" />
      <rect x="30.4" y="42" width="3.2" height="7" rx="1.6" fill="#0b0d22" />
    </svg>
  );
}
