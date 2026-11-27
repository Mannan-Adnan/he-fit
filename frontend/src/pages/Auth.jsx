import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import * as C from '../lib/crypto';
import { api, setToken } from '../lib/api';
import { fmt, ms, nextFrame } from '../lib/util';
import { useApp } from '../App';
import Icon from '../components/Icons';
import { Btn, GlowCard, Scramble, Segmented, Info } from '../components/fx';

const word = {
  hidden: { opacity: 0, y: 40, rotateX: -70, filter: 'blur(10px)' },
  show: (i) => ({ opacity: 1, y: 0, rotateX: 0, filter: 'blur(0px)', transition: { delay: 0.1 + i * 0.07, type: 'spring', stiffness: 120, damping: 14 } }),
};

function Words({ text, start = 0, className }) {
  return text.split(' ').map((w, i) => (
    <motion.span key={i} className={`word ${className || ''}`} variants={word} initial="hidden" animate="show" custom={start + i}
      style={{ transformOrigin: '50% 100%' }}>{w}</motion.span>
  ));
}

/** A real (small, demo-only) Paillier key encrypting random step counts on a loop. */
function CipherDemo() {
  const [key, setKey] = useState(null);
  const [m, setM] = useState(8423);
  const [ct, setCt] = useState('');
  useEffect(() => {
    let alive = true;
    C.generateKeyPair(512).then((k) => alive && setKey(k)).catch(() => {});
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    const enc = (v) => (key ? C.encryptInt(key.publicKey, v) : Array.from({ length: 256 }, () => '0123456789abcdef'[(Math.random() * 16) | 0]).join(''));
    setCt(enc(m));
    const id = setInterval(() => {
      const v = Math.round(2000 + Math.random() * 14000);
      setM(v);
      setCt(enc(v));
    }, 3600);
    return () => clearInterval(id);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <motion.div className="cipher-demo" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.75 }}>
      <motion.div className="scanline" animate={{ top: ['-20%', '110%'] }} transition={{ duration: 3.6, repeat: Infinity, ease: 'linear' }} />
      <span className="tag">You type</span>
      <div className="plain"><AnimatePresence mode="popLayout"><motion.span key={m} initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -20, opacity: 0 }} style={{ display: 'inline-block' }}>{fmt(m)}</motion.span></AnimatePresence> <span className="muted" style={{ fontSize: '1rem', fontWeight: 500 }}>steps</span></div>
      <span className="tag">Cloud sees</span>
      <Scramble className="ct" text={`0x${ct.slice(0, 120)}…`} duration={1100} />
      <span />
      <span className="small muted" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <Icon name="lock" size={13} /> {key ? 'Real Paillier ciphertext, freshly randomised every time' : 'Generating a demo key…'}
      </span>
    </motion.div>
  );
}

function Field({ label, ...props }) {
  return (
    <label className="field">
      <input placeholder=" " {...props} />
      <span className="lab">{label}</span>
    </label>
  );
}

function strength(pw) {
  let s = 0;
  if (pw.length >= 10) s++;
  if (pw.length >= 14) s++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) s++;
  return s;
}
const S_COL = ['#fb3f6c', '#fb923c', '#fbbf24', '#34d399', '#22d3ee'];

function Stages({ list, at }) {
  return (
    <div className="stages">
      {list.map((s, i) => (
        <motion.div key={s} className={`stage ${i < at ? 'done' : i === at ? 'on' : ''}`} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.05 }}>
          <span className="sd">{i < at ? <Icon name="check" /> : i === at ? <span className="spinner" style={{ width: 20, height: 20, borderTopColor: '#a78bfa' }} /> : null}</span>
          {s}
        </motion.div>
      ))}
    </div>
  );
}

export default function Auth() {
  const { enter, toast, handleErr } = useApp();
  const [mode, setMode] = useState('login');
  const [bits, setBits] = useState(2048);
  const [pw, setPw] = useState('');
  const [needImport, setNeedImport] = useState(false);
  const [stages, setStages] = useState(null); // { list, at }
  const busy = !!stages;
  const fileRef = useRef(null);

  const switchMode = (m) => { if (!busy) { setMode(m); setPw(''); } };

  async function register(e) {
    const f = e.target;
    const username = f.username.value.trim().toLowerCase();
    const password = f.password.value;
    if (password !== f.confirm.value) throw new Error('Passwords do not match');
    const list = [`Generating a ${bits}-bit Paillier key pair`, 'Deriving auth key · PBKDF2 × 310,000', 'Registering public key with the server', 'Sealing private key · AES-256-GCM vault'];
    setStages({ list, at: 0 });
    await nextFrame();
    const t0 = performance.now();
    const pair = await C.generateKeyPair(bits);
    const keygenMs = performance.now() - t0;
    const keys = await C.withMac(pair, await C.newMacKeyHex());
    setStages({ list, at: 1 });
    const authKey = await C.deriveAuthKey(username, password);
    setStages({ list, at: 2 });
    const res = await api('POST', '/api/register', { username, auth_key: authKey, public_n: keys.publicKey.n.toString(16), key_bits: bits });
    setStages({ list, at: 3 });
    C.storeVault(await C.sealVault(username, password, keys));
    setStages({ list, at: 4 });
    setToken(res.token);
    toast(`Key pair forged in ${ms(keygenMs)}. Download a backup from the Keys tab.`);
    enter({ user: res.user, keys, password }, true);
  }

  async function login(e) {
    const f = e.target;
    const username = f.username.value.trim().toLowerCase();
    const password = f.password.value;
    let vault = C.loadVault(username);
    let imported = false;
    if (!vault) {
      const file = fileRef.current?.files?.[0];
      if (!file) { setNeedImport(true); throw new Error('No private key for this account in this browser. Import your backup file.'); }
      if (file.size > 64 * 1024) throw new Error('Backup file is too large');
      vault = JSON.parse(await file.text());
      if (vault.username !== username) throw new Error(`That backup belongs to "${vault.username}"`);
      imported = true;
    }
    const list = ['Unlocking local key vault', 'Authenticating · PBKDF2 → scrypt', 'Pinning the server’s public key'];
    setStages({ list, at: 0 });
    await nextFrame();
    const keys = await C.openVault(vault, password);
    setStages({ list, at: 1 });
    const res = await api('POST', '/api/login', { username, auth_key: await C.deriveAuthKey(username, password) });
    setStages({ list, at: 2 });
    // Public-key pinning: a malicious server could hand us an attacker-controlled
    // key so we'd encrypt future data for *them*. Refuse if it doesn't match.
    if (res.user.public_n !== keys.publicKey.n.toString(16)) {
      setToken(null);
      throw new Error('SECURITY: the server presented a different public key than the one in your vault. Refusing to continue.');
    }
    if (imported) C.storeVault(vault);
    setToken(res.token);
    setStages({ list, at: 3 });
    enter({ user: res.user, keys, password }, false);
  }

  const submit = (fn) => async (e) => {
    e.preventDefault();
    if (busy) return;
    try { await fn(e); } catch (err) { setStages(null); handleErr(err); }
  };

  const st = strength(pw);

  return (
    <div className="auth">
      <div className="hero" style={{ perspective: 800 }}>
        <motion.div className="badge" initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
          <span className="dotp" /> Homomorphic encryption · running live in your browser
        </motion.div>
        <h1>
          <Words text="Your steps stay" />
          <Words text="yours." start={3} className="grad-text" />
          <br />
          <Words text="The cloud still" start={4} />
          <Words text="does the maths." start={7} />
        </h1>
        <motion.p className="lead" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.6 }}>
          HE-Fit encrypts every daily step count <strong>on this device</strong> with the{' '}
          <span className="term-u" tabIndex={0} data-tip="An additively homomorphic public-key scheme: multiplying two ciphertexts gives an encryption of the sum of their plaintexts.">Paillier cryptosystem</span>.
          The server adds up numbers it <strong>cannot read</strong>, and only you can unlock the answer.
        </motion.p>
        <CipherDemo />
        <div className="flow">
          {['Keys are born on this device', 'Steps are encrypted before upload', 'Server computes on ciphertexts', 'Only you can decrypt'].map((t, i) => (
            <motion.div key={t} className="st" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.95 + i * 0.1 }}
              whileHover={{ y: -4, borderColor: 'rgba(167,139,250,.5)' }}>
              <b>{i + 1}</b>{t}
            </motion.div>
          ))}
        </div>
      </div>

      <GlowCard className="auth-card" live={busy} i={2}>
        <Segmented id="auth" value={mode} onChange={switchMode}
          options={[{ value: 'login', label: 'Sign in' }, { value: 'register', label: 'Create account' }]} />
        <AnimatePresence mode="wait" initial={false} custom={mode === 'register' ? 1 : -1}>
          {mode === 'login' ? (
            <motion.form key="login" onSubmit={submit(login)} autoComplete="on"
              initial={{ x: -60, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: -60, opacity: 0, pointerEvents: 'none' }} transition={{ type: 'spring', stiffness: 260, damping: 26 }}>
              <h2>Welcome back</h2>
              <p className="sub">Unlock your private key to continue.</p>
              <Field label="Username" name="username" autoComplete="username" required pattern="[A-Za-z0-9_]{3,32}"
                onChange={(e) => setNeedImport(e.target.value.trim().length >= 3 && !C.hasVault(e.target.value.trim()))} />
              <Field label="Password" name="password" type="password" autoComplete="current-password" required />
              <AnimatePresence>
                {needImport && (
                  <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} style={{ overflow: 'hidden' }}>
                    <p className="warn">No key for this account in this browser. Import the encrypted key backup you downloaded.</p>
                    <label className="field"><input type="file" ref={fileRef} accept=".json,application/json" /></label>
                  </motion.div>
                )}
              </AnimatePresence>
              <Btn variant="primary" type="submit" block icon="unlock" disabled={busy} magnetic={false}>Unlock &amp; sign in</Btn>
              <p className="hint"><Icon name="shield" />Your password is stretched with PBKDF2 into two independent keys: one authenticates you, one unlocks your private key here. The password itself never leaves this device.</p>
            </motion.form>
          ) : (
            <motion.form key="register" onSubmit={submit(register)} autoComplete="on"
              initial={{ x: 60, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 60, opacity: 0, pointerEvents: 'none' }} transition={{ type: 'spring', stiffness: 260, damping: 26 }}>
              <h2>Forge your keys</h2>
              <p className="sub">A brand-new key pair is generated right here, right now.</p>
              <Field label="Username" name="username" autoComplete="username" required pattern="[A-Za-z0-9_]{3,32}" title="3-32 letters, digits or _" />
              <Field label="Password (10+ characters)" name="password" type="password" autoComplete="new-password" required minLength={10} value={pw} onChange={(e) => setPw(e.target.value)} />
              <div className="strength" aria-hidden="true">
                {[0, 1, 2, 3].map((i) => <i key={i}><motion.b animate={{ width: st > i ? '100%' : '0%' }} style={{ background: S_COL[st] }} /></i>)}
              </div>
              <Field label="Confirm password" name="confirm" type="password" autoComplete="new-password" required minLength={10} />
              <span className="lbl-row">Key size <Info tip="Larger moduli are harder to factor but make every encryption, decryption and upload slower. NIST considers 2048-bit RSA-equivalent security acceptable until 2030." /></span>
              <Segmented id="bits" value={bits} onChange={setBits} options={[
                { value: 1024, label: '1024', hint: 'fast demo' },
                { value: 2048, label: '2048', hint: 'recommended' },
                { value: 3072, label: '3072', hint: 'paranoid' },
              ]} />
              <div style={{ height: 16 }} />
              <Btn variant="primary" type="submit" block icon="sparkles" disabled={busy} magnetic={false}>Generate keys &amp; create account</Btn>
              <p className="hint"><Icon name="lock" />Your private key is sealed with AES-256-GCM and stored only on this device. {bits === 1024 && 'Note: 1024-bit is for demos only and is NOT secure.'}</p>
            </motion.form>
          )}
        </AnimatePresence>
        <AnimatePresence>
          {stages && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} style={{ overflow: 'hidden' }}>
              <Stages list={stages.list} at={stages.at} />
            </motion.div>
          )}
        </AnimatePresence>
      </GlowCard>
    </div>
  );
}
