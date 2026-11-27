import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import * as C from './lib/crypto';
import { api, setToken, ApiError } from './lib/api';
import { addDays, iso, mondayOf } from './lib/util';
import Aurora, { aura } from './components/Aurora';
import Icon from './components/Icons';
import { Btn, TooltipLayer, useToast } from './components/fx';
import VaultTransition from './components/VaultTransition';
import Tour from './components/Tour';
import Logo from './components/Logo';
import Auth from './pages/Auth';
import Dashboard from './pages/Dashboard';
import ServerView from './pages/ServerView';
import AttackLab from './pages/AttackLab';
import Performance from './pages/Performance';
import Keys from './pages/Keys';
import Learn from './pages/Learn';

export const TABS = [
  { id: 'dashboard', label: 'Dashboard', icon: 'dash', C: Dashboard },
  { id: 'server', label: "Server's View", icon: 'eye', C: ServerView },
  { id: 'attacks', label: 'Attack Lab', icon: 'skull', C: AttackLab },
  { id: 'perf', label: 'Performance', icon: 'gauge', C: Performance },
  { id: 'keys', label: 'Keys', icon: 'key', C: Keys },
  { id: 'learn', label: 'How it works', icon: 'book', C: Learn },
];

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

const pageVariants = {
  enter: (d) => ({ x: d * 140, opacity: 0, filter: 'blur(12px)', scale: 0.98 }),
  center: { x: 0, opacity: 1, filter: 'blur(0px)', scale: 1, transitionEnd: { filter: 'none' }, transition: { type: 'spring', stiffness: 170, damping: 24 } },
  exit: (d) => ({ x: d * -140, opacity: 0, filter: 'blur(12px)', scale: 0.98, transition: { duration: 0.22, ease: 'easeIn' } }),
};

export default function App() {
  const toast = useToast();
  const [session, setSessionState] = useState(null); // { user, keys, password }
  const sessionRef = useRef(null);
  const setSession = useCallback((s) => {
    const next = typeof s === 'function' ? s(sessionRef.current) : s;
    sessionRef.current = next;
    setSessionState(next);
  }, []);

  const [tab, setTabState] = useState('dashboard');
  const [dir, setDir] = useState(1);
  const [weekStart, setWeekStart] = useState(() => mondayOf(new Date()));
  const [days, setDays] = useState([]);
  const [vault, setVault] = useState(null); // { mode: 'unlock' | 'lock', name, after }
  const [tour, setTour] = useState(false);

  const setTab = useCallback((t) => {
    setTabState((cur) => {
      if (cur === t) return cur;
      const a = TABS.findIndex((x) => x.id === cur), b = TABS.findIndex((x) => x.id === t);
      setDir(b > a ? 1 : -1);
      aura.pulse(0.35);
      return t;
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // ---------------------------------------------------------------- week data
  const loadWeek = useCallback(async (ws) => {
    const s = sessionRef.current;
    if (!s) return;
    const start = ws;
    const blank = Array.from({ length: 7 }, (_, i) => ({ iso: iso(addDays(start, i)), value: null, ciphertext: null, tag: null, status: 'none' }));
    setDays(blank);
    const { entries } = await api('GET', `/api/steps?start=${iso(start)}&end=${iso(addDays(start, 6))}`);
    const next = blank.map((d) => ({ ...d }));
    for (const e of entries) {
      const d = next.find((x) => x.iso === e.day);
      if (!d) continue;
      d.ciphertext = e.ciphertext; d.tag = e.tag;
      if (!(await C.verifyTag(s.keys.macKey, s.user.username, e))) { d.status = 'bad'; continue; }
      d.value = Number(C.decryptHex(s.keys.privateKey, e.ciphertext));
      d.status = 'enc';
    }
    if (sessionRef.current === s) setDays(next);
  }, []);

  // ---------------------------------------------------------------- auth lifecycle
  const signOutNow = useCallback(() => {
    setToken(null);
    setSession(null);
    setDays([]);
    setTabState('dashboard');
  }, [setSession]);

  const signOut = useCallback(async (callServer = true) => {
    setTour(false);
    if (callServer) await api('POST', '/api/logout').catch(() => {});
    setVault({ mode: 'lock', name: sessionRef.current?.user?.username });
  }, []);

  const handleErr = useCallback((e) => {
    console.error(e);
    if (e instanceof ApiError && e.status === 401 && sessionRef.current) {
      toast('Session expired, please sign in again', true);
      signOut(false);
      return;
    }
    toast(e.message || String(e), true);
  }, [toast, signOut]);

  /** Called by the Auth page once the vault is open and the server agreed. */
  const enter = useCallback((s, firstTime) => {
    setVault({ mode: 'unlock', name: s.user.username, s, firstTime });
  }, []);

  const onVaultMid = useCallback(() => {
    if (vault?.mode === 'unlock') {
      const ws = mondayOf(new Date());
      setSession(vault.s);
      setWeekStart(ws);
      setTabState('dashboard');
      loadWeek(ws).catch(handleErr);
    } else {
      signOutNow();
    }
  }, [vault, setSession, loadWeek, handleErr, signOutNow]);

  const onVaultDone = useCallback(() => {
    const v = vault;
    setVault(null);
    if (v?.mode === 'unlock') {
      let seen = false;
      try { seen = localStorage.getItem('hefit:toured') === '1'; } catch { /* ignore */ }
      if (v.firstTime || !seen) setTimeout(() => setTour(true), 600);
    }
  }, [vault]);

  useEffect(() => { setToken(null); }, []); // keys are memory-only: a reload always requires unlocking again

  const ctx = useMemo(() => ({
    session, setSession, sessionRef, tab, setTab, weekStart, setWeekStart, days, setDays, loadWeek,
    toast, handleErr, signOut, enter, startTour: () => setTour(true),
  }), [session, setSession, tab, setTab, weekStart, days, loadWeek, toast, handleErr, signOut, enter]);

  const Page = TABS.find((t) => t.id === tab)?.C ?? Dashboard;

  return (
    <Ctx.Provider value={ctx}>
      <Aurora />
      <div className="shell">
        <header className="topbar">
          <div className="brand">
            <Logo />
            <div>
              <div className="name">HE<span className="grad-text">·</span>Fit</div>
              <small>Zero-knowledge fitness</small>
            </div>
          </div>
          <AnimatePresence>
            {session && (
              <motion.nav className="tabs" id="tabs" initial={{ opacity: 0, y: -14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -14 }} transition={{ delay: 0.15 }}>
                {TABS.map((t) => (
                  <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)} data-tab={t.id}>
                    {tab === t.id && <motion.span layoutId="tab-pill" className="pill" transition={{ type: 'spring', stiffness: 380, damping: 30 }} />}
                    <Icon name={t.icon} /><span className="lbl">{t.label}</span>
                  </button>
                ))}
              </motion.nav>
            )}
          </AnimatePresence>
          <AnimatePresence>
            {session && (
              <motion.div className="userbox" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }}>
                <Btn size="sm" className="icon" icon="compass" onClick={() => setTour(true)} data-tip="Replay the guided walkthrough" aria-label="Replay tour" />
                <span className="chip">
                  <span className="avatar">{session.user.username[0].toUpperCase()}</span>
                  <b>{session.user.username}</b><span className="meta">· {session.user.key_bits}-bit</span>
                </span>
                <Btn size="sm" icon="logout" onClick={() => signOut()} data-tip="Seal the vault and wipe keys from memory" aria-label="Sign out"><span className="so-lbl">Sign out</span></Btn>
              </motion.div>
            )}
          </AnimatePresence>
          {!session && (
            <div className="userbox" style={{ marginLeft: 'auto' }}>
              <span className="chip" style={{ paddingLeft: 12 }}><span className="dotp" style={{ width: 8, height: 8, borderRadius: '50%', background: '#34d399', boxShadow: '0 0 10px #34d399' }} /> End-to-end encrypted</span>
            </div>
          )}
        </header>

        <main className="page">
          {session ? (
            <AnimatePresence mode="wait" custom={dir} initial={false}>
              <motion.div key={tab} custom={dir} variants={pageVariants} initial="enter" animate="center" exit="exit">
                <Page />
              </motion.div>
            </AnimatePresence>
          ) : (
            <Auth />
          )}
        </main>

        <footer className="foot">
          <span>Paillier homomorphic encryption</span><span>HMAC-SHA256 integrity</span><span>AES-256-GCM key vault</span><span>PBKDF2 · scrypt</span>
        </footer>
      </div>

      <AnimatePresence>
        {vault && <VaultTransition key={vault.mode + vault.name} mode={vault.mode} name={vault.name} onMid={onVaultMid} onDone={onVaultDone} />}
      </AnimatePresence>
      {tour && session && <Tour onClose={() => setTour(false)} />}
      <TooltipLayer />
    </Ctx.Provider>
  );
}
