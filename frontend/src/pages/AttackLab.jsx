// Attack Lab: empirical demonstrations of attacks and the countermeasures in place.
import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import * as C from '../lib/crypto';
import { api, ApiError } from '../lib/api';
import { fetchSummary, decryptSummary } from '../lib/hefit';
import { fmt, ms, nextFrame, short } from '../lib/util';
import { useApp } from '../App';
import Icon from '../components/Icons';
import { aura } from '../components/Aurora';
import { Btn, GlowCard, Segmented, Terminal, useLog } from '../components/fx';

const DICT_MAX = 30_000;

function Verdict({ v }) {
  return (
    <AnimatePresence>
      {v && (
        <motion.span key={v} className={`verdict ${v}`} initial={{ scale: 2.4, opacity: 0, rotate: v === 'broken' ? -14 : 8 }}
          animate={{ scale: 1, opacity: 1, rotate: v === 'broken' ? -4 : 0 }} exit={{ scale: 0.5, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 400, damping: 14 }}>
          <Icon name={v === 'broken' ? 'skull' : 'shieldCheck'} />{v === 'broken' ? 'Broken' : 'Defended'}
        </motion.span>
      )}
    </AnimatePresence>
  );
}

/** A card that shakes + flashes red when an attack succeeds. */
function AttackCard({ id, i, icon, red, title, verdict, children }) {
  return (
    <GlowCard id={id} i={i} className={verdict === 'broken' ? 'shake redflash' : ''}>
      <Verdict v={verdict} />
      <div className="card-title" style={{ marginBottom: 4, paddingRight: 110 }}>
        <span className={`icon-orb ${red ? 'red' : ''}`}><Icon name={icon} /></span><h2>{title}</h2>
      </div>
      {children}
    </GlowCard>
  );
}

function useVerdict() {
  const [v, setV] = useState(null);
  const set = (x) => { setV(null); setTimeout(() => { setV(x); aura.pulse(x === 'broken' ? 1.2 : 0.6); }, 30); };
  return [v, set];
}

function Dictionary() {
  const { session, handleErr } = useApp();
  const [lines, log, clear] = useLog();
  const [secret, setSecret] = useState(8423);
  const [prog, setProg] = useState(null);
  const [verdict, setVerdict] = useVerdict();

  async function attack(deterministic) {
    clear(); setVerdict(null);
    const pk = session.keys.publicKey;
    const n = pk.n, n2 = n * n;
    const m0 = Number(secret);
    if (!Number.isInteger(m0) || m0 < 0 || m0 > DICT_MAX) throw new Error(`Pick an integer 0–${fmt(DICT_MAX)}`);
    // Victim's ciphertext as the server / an eavesdropper would see it.
    const target = deterministic ? (1n + n * BigInt(m0)) % n2 /* r = 1: textbook, deterministic */ : C.bigFromHex(C.encryptInt(pk, m0));
    log(`Victim ciphertext: 0x${short(target.toString(16), 16)}`);
    log(deterministic ? 'Mode: DETERMINISTIC (r fixed to 1). Same m always gives the same c.' : 'Mode: RANDOMISED Paillier (fresh r per encryption)', 'em');
    log(`Attacker encrypts every candidate 0…${fmt(DICT_MAX)} with the public key and compares…`);
    await nextFrame();
    const t0 = performance.now();
    let found = -1, tries = 0;
    for (let m = 0; m <= DICT_MAX; m++) {
      tries++;
      if ((1n + n * BigInt(m)) % n2 === target) { found = m; break; }
      if (m % 1500 === 0) { setProg(m / DICT_MAX); await nextFrame(); }
    }
    setProg(found >= 0 ? found / DICT_MAX : 1);
    const dt = performance.now() - t0;
    if (found >= 0) {
      log(`✗ BROKEN after ${fmt(tries)} guesses (${ms(dt)}): steps = ${fmt(found)}`, 'bad');
      log(`Even faster: with r = 1, c = 1 + m·n, so m = (c − 1) / n = ${((target - 1n) / n).toString()} directly.`, 'bad');
      setVerdict('broken');
    } else {
      log(`✓ No match in ${fmt(tries)} guesses (${ms(dt)}). The ciphertext hides m.`, 'ok');
      const sample = 20;
      const t1 = performance.now();
      let hit = false;
      for (let i = 0; i < sample; i++) if (C.bigFromHex(C.encryptInt(pk, m0)) === target) hit = true;
      const per = (performance.now() - t1) / sample;
      log(`Even knowing m = ${fmt(m0)}, re-encrypting it ${sample}× produced ${hit ? 'a' : 'no'} matching ciphertext (r is fresh each time).`, hit ? 'bad' : 'ok');
      log(`Matching would need the right r out of ≈2^${C.bitLength(n)} values: ~${ms(per)} each → longer than the age of the universe.`, 'ok');
      log('Countermeasure: randomised encryption (IND-CPA). Never disable r.', 'em');
      setVerdict('safe');
    }
  }

  return (
    <AttackCard id="atk-dict" i={0} icon="hash" title="① Dictionary attack" verdict={verdict}>
      <p className="sub">Step counts come from a tiny space (0–30,000). An attacker holding your <em>public</em> key can encrypt every candidate and compare.
        This only works if encryption is <b>deterministic</b>.</p>
      <label className="lbl-row">Secret step count</label>
      <input className="input" type="number" value={secret} min={0} max={DICT_MAX} onChange={(e) => setSecret(e.target.value)} />
      <div className="actions">
        <Btn icon="skull" onClick={() => attack(true).catch(handleErr)}>Attack deterministic encryption</Btn>
        <Btn variant="primary" icon="shield" onClick={() => attack(false).catch(handleErr)}>Attack real Paillier</Btn>
      </div>
      {prog != null && (
        <>
          <div className="progress-bar"><motion.i animate={{ width: `${prog * 100}%` }} style={{ background: verdict === 'broken' ? 'linear-gradient(90deg,#fb3f6c,#ec4899)' : undefined }} /></div>
          <div className="guesses"><span>guesses: {fmt(Math.round(prog * DICT_MAX))}</span><span>search space: {fmt(DICT_MAX)}</span></div>
        </>
      )}
      <Terminal lines={lines} title="attacker@eve:~" idle="Choose an attack…" />
    </AttackCard>
  );
}

function Malicious() {
  const { session, setSession, days, weekStart, toast, handleErr } = useApp();
  const [lines, log, clear] = useLog();
  const [verdict, setVerdict] = useVerdict();
  const mode = session.user.tamper_mode || 'off';

  async function setTamper(m) {
    try {
      const r = await api('POST', '/api/demo/tamper', { mode: m });
      setSession((s) => ({ ...s, user: { ...s.user, tamper_mode: r.tamper_mode } }));
      aura.pulse(m === 'off' ? 0.3 : 0.9);
      toast(m === 'off' ? 'Server is honest again' : `Server switched to “${m}” attack mode`);
    } catch (e) { handleErr(e); }
  }

  const truth = () => days.filter((d) => d.ciphertext && d.value != null && d.status !== 'dirty').reduce((a, d) => a + d.value, 0);

  async function run(verify) {
    clear(); setVerdict(null);
    const s = await fetchSummary(weekStart);
    if (!s.count) { log('No ciphertexts for the displayed week. Upload some steps on the Dashboard first.', 'bad'); return; }
    log(`Server mode: ${mode} · returned E(total) for ${s.count} day(s)`);
    log(`What you actually uploaded: ${fmt(truth())} steps`);
    if (verify) {
      const v = await C.verifySummary(session.keys, session.user.username, s);
      log(`HMAC tags: ${v.badTags.length ? `INVALID on ${v.badTags.join(', ')}` : 'all valid'}`, v.badTags.length ? 'bad' : 'ok');
      log(`Π cᵢ mod n² == E(total): ${v.sumOk ? 'yes' : 'NO'}`, v.sumOk ? 'ok' : 'bad');
      log(`E(total)^k == E(derived): ${v.scalarOk ? 'yes' : 'NO'}  (verified in ${ms(v.ms)})`, v.scalarOk ? 'ok' : 'bad');
      if (!v.ok) { log('✓ Tampering DETECTED. Result rejected, nothing decrypted.', 'em'); setVerdict('safe'); return; }
      const r = decryptSummary(session.keys, s);
      log(`✓ Verified result: ${fmt(r.total)} steps`, 'ok');
      setVerdict('safe');
    } else {
      const r = decryptSummary(session.keys, s);
      const lie = r.total !== truth();
      log(`Decrypted without checks: ${fmt(r.total)} steps · ${fmt(r.km, 2)} km`, lie ? 'bad' : 'ok');
      if (lie) { log('✗ The client silently accepted a falsified result. Decryption alone cannot tell.', 'bad'); setVerdict('broken'); }
    }
  }

  return (
    <AttackCard id="atk-malicious" i={1} icon="server" red title="② Malicious server" verdict={verdict}>
      <p className="sub">Paillier is <b>malleable</b>: with only the public key, the server can turn E(m) into E(m + k) without knowing m.
        Switch the server into an attack mode, then compute stats with and without client-side verification.</p>
      <Segmented id="tamper" value={mode} onChange={setTamper} className={mode !== 'off' ? 'red' : ''} options={[
        { value: 'off', label: 'Honest', hint: 'follows protocol' },
        { value: 'inflate_total', label: 'Inflate total', hint: '+5,000 steps' },
        { value: 'forge_entry', label: 'Forge a day', hint: 'injects E(25,000)' },
      ]} />
      <div className="actions">
        <Btn icon="unlock" onClick={() => run(false).catch(handleErr)}>Decrypt blindly (no checks)</Btn>
        <Btn variant="primary" icon="shieldCheck" onClick={() => run(true).catch(handleErr)}>Decrypt with verification</Btn>
      </div>
      <Terminal lines={lines} title="client@browser:~" idle="Pick a server mode, then decrypt…" />
    </AttackCard>
  );
}

function Malleability() {
  const { session, handleErr } = useApp();
  const [lines, log, clear] = useLog();
  const [m, setM] = useState(1200), [k, setK] = useState(800), [s, setS] = useState(3);

  async function run() {
    clear();
    const pk = session.keys.publicKey, sk = session.keys.privateKey;
    const M = BigInt(m || 0), K = BigInt(k || 0), S = BigInt(s || 0);
    if (M < 0n || K < 0n || S < 0n) throw new Error('Use non-negative integers');
    const c = C.bigFromHex(C.encryptInt(pk, M));
    log(`c  = E(${M})            = 0x${short(c.toString(16), 12)}`);
    const c1 = pk.plaintextAddition(c, K);
    log(`c' = c · g^${K} mod n²     = 0x${short(c1.toString(16), 12)}`);
    const c2 = pk.multiply(c, S);
    log(`c" = c^${S} mod n²         = 0x${short(c2.toString(16), 12)}`);
    log('Nobody decrypted anything above. Now the owner decrypts:', 'em');
    log(`D(c') = ${sk.decrypt(c1)}  (= ${M} + ${K})`, 'ok');
    log(`D(c") = ${sk.decrypt(c2)}  (= ${M} × ${S})`, 'ok');
    log('This is useful for analytics and dangerous for integrity, so HE-Fit tags every ciphertext with HMAC.', 'em');
    aura.pulse(0.6);
  }

  return (
    <AttackCard id="atk-malleable" i={2} icon="wand" title="③ Malleability" verdict={null}>
      <p className="sub">The same property that enables computation also enables tampering. Watch a ciphertext change meaning without anyone decrypting it.</p>
      <div className="row">
        <label><span className="lbl-row">m</span><input className="input" type="number" value={m} onChange={(e) => setM(e.target.value)} /></label>
        <label><span className="lbl-row">add k</span><input className="input" type="number" value={k} onChange={(e) => setK(e.target.value)} /></label>
        <label><span className="lbl-row">× scalar</span><input className="input" type="number" value={s} onChange={(e) => setS(e.target.value)} /></label>
      </div>
      <div className="actions"><Btn variant="primary" icon="play" onClick={() => run().catch(handleErr)}>Run</Btn></div>
      <Terminal lines={lines} title="homomorphic@browser:~" idle="Press Run…" />
    </AttackCard>
  );
}

function BruteForce() {
  const { session, handleErr } = useApp();
  const [lines, log, clear] = useLog();
  const [verdict, setVerdict] = useVerdict();

  async function guess(username) {
    const t0 = performance.now();
    try {
      await api('POST', '/api/login', { username, auth_key: C.toHex(crypto.getRandomValues(new Uint8Array(32))) });
      return { status: 200, t: performance.now() - t0 };
    } catch (e) {
      return { status: e instanceof ApiError ? e.status : 0, t: performance.now() - t0 };
    }
  }

  async function run() {
    clear(); setVerdict(null);
    const me = session.user.username;
    const ghost = `nobody_${Math.random().toString(36).slice(2, 8)}`;
    log(`Timing probe: 3 wrong guesses against “${me}” (exists) and 3 against “${ghost}” (doesn't exist)`, 'em');
    const a = [], b = [];
    for (let i = 0; i < 3; i++) { a.push((await guess(me)).t); b.push((await guess(ghost)).t); }
    const avg = (x) => x.reduce((p, q) => p + q, 0) / x.length;
    log(`existing user: ${ms(avg(a))} avg · unknown user: ${ms(avg(b))} avg`, 'ok');
    log('Both paths run scrypt, so response time does not reveal which accounts exist.', 'ok');
    log(`Now hammering “${ghost}” until the rate limiter trips…`, 'em');
    let blockedAny = false;
    for (let i = 4; i <= 7; i++) {
      const r = await guess(ghost);
      const blocked = r.status === 429;
      blockedAny ||= blocked;
      log(`attempt ${i}: HTTP ${r.status} ${blocked ? 'Too Many Requests (blocked)' : 'Unauthorized'} · ${ms(r.t)}`, blocked ? 'ok' : '');
    }
    log('Countermeasure: 5 failures per (username, IP) per 5 minutes. Offline cracking is slowed by PBKDF2 (310k) + scrypt.', 'em');
    if (blockedAny) setVerdict('safe');
  }

  return (
    <AttackCard id="atk-login" i={3} icon="key" red title="④ Password guessing" verdict={verdict}>
      <p className="sub">The login endpoint allows 5 failures per username and IP every 5 minutes. Scrypt slows offline cracking,
        and unknown usernames cost the same time as known ones, so attackers can't enumerate accounts.
        (This demo makes 3 wrong guesses at your account, below the lockout, and hammers a non-existent account until it is blocked.)</p>
      <div className="actions"><Btn variant="primary" icon="zap" onClick={() => run().catch(handleErr)}>Run guessing attack</Btn></div>
      <Terminal lines={lines} title="attacker@eve:~" idle="Press Run…" />
    </AttackCard>
  );
}

export default function AttackLab() {
  return (
    <div className="stack">
      <motion.div className="welcome" initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
        <div>
          <span className="eyebrow">Attack Lab</span>
          <h1>Try to <span className="grad-text">break it</span>.</h1>
          <p>Four real attacks, run live against this very app. Watch which ones fail, and why.</p>
        </div>
      </motion.div>
      <div className="grid-2">
        <Dictionary />
        <Malicious />
        <Malleability />
        <BruteForce />
      </div>
    </div>
  );
}
