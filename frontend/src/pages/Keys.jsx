import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import * as C from '../lib/crypto';
import { api } from '../lib/api';
import { ms, nextFrame } from '../lib/util';
import { useApp } from '../App';
import Icon from '../components/Icons';
import { aura } from '../components/Aurora';
import { Btn, Confirm, GlowCard, Scramble, Segmented, Terminal, useLog } from '../components/fx';

/** A unique, deterministic "key sigil" drawn from the public-key fingerprint. */
function Sigil({ fp, size = 150 }) {
  const b = (fp || '').replace(/:/g, '').match(/.{2}/g)?.map((h) => parseInt(h, 16)) || Array(16).fill(0);
  const c = size / 2;
  const hue = (i) => [190, 265, 320, 160][b[i] % 4];
  const rings = [0, 1, 2, 3].map((k) => {
    const r = c - 10 - k * 15;
    const arcs = [];
    for (let j = 0; j < 4; j++) {
      const v = b[(k * 4 + j) % b.length];
      const start = (j / 4) * Math.PI * 2 + (v / 255) * 0.9;
      const len = 0.25 + (v / 255) * 1.1;
      const x1 = c + r * Math.cos(start), y1 = c + r * Math.sin(start);
      const x2 = c + r * Math.cos(start + len), y2 = c + r * Math.sin(start + len);
      arcs.push(`M${x1.toFixed(2)} ${y1.toFixed(2)} A${r} ${r} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`);
    }
    return { arcs, col: `hsl(${hue(k)} 90% 65%)`, w: 4 - k * 0.6, dir: k % 2 ? -1 : 1, dur: 18 + b[k] / 12 };
  });
  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <div style={{ position: 'absolute', inset: 20, borderRadius: '50%', background: `radial-gradient(circle, hsl(${hue(5)} 90% 60% / .45), transparent 70%)`, filter: 'blur(10px)' }} />
      {rings.map((r, k) => (
        <motion.svg key={k} viewBox={`0 0 ${size} ${size}`} width={size} height={size} style={{ position: 'absolute', inset: 0 }}
          animate={{ rotate: 360 * r.dir }} transition={{ duration: r.dur, repeat: Infinity, ease: 'linear' }}>
          {r.arcs.map((d, j) => <path key={j} d={d} fill="none" stroke={r.col} strokeWidth={r.w} strokeLinecap="round" style={{ filter: `drop-shadow(0 0 4px ${r.col})` }} />)}
        </motion.svg>
      ))}
      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: '#fff' }}><Icon name="key" size={26} /></div>
    </div>
  );
}

export default function Keys() {
  const { session, setSession, weekStart, loadWeek, toast, handleErr, signOut } = useApp();
  const [fp, setFp] = useState('');
  const [lines, log, clear] = useLog();
  const [bits, setBits] = useState(2048);
  const [confirm, setConfirm] = useState(false);
  const [rotating, setRotating] = useState(false);
  const pk = session.keys.publicKey;

  useEffect(() => { C.fingerprint(pk.n).then(setFp); }, [pk]);

  const info = [
    ['owner', session.user.username],
    ['algorithm', 'Paillier (g = n + 1)'],
    ['modulus', `${C.bitLength(pk.n)} bits`],
    ['key version', session.user.key_version],
    ['ciphertext size', `${C.ctWidth(pk.n) / 2} bytes`],
    ['stored where', 'AES-GCM vault in this browser'],
  ];

  function exportKey() {
    const vault = C.loadVault(session.user.username);
    if (!vault) throw new Error('No vault found in this browser');
    const blob = new Blob([JSON.stringify(vault, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `hefit-key-${session.user.username}.json`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('Encrypted backup downloaded. It is useless without your password.');
  }

  async function rotate() {
    clear(); setRotating(true);
    try {
      const old = session.keys, username = session.user.username;
      log('1/5 Downloading all ciphertexts…');
      const { entries } = await api('GET', '/api/steps');
      log(`2/5 Verifying ${entries.length} tag(s) and decrypting with the OLD key…`);
      const plain = [];
      for (const e of entries) {
        if (!(await C.verifyTag(old.macKey, username, e))) throw new Error(`Tag invalid for ${e.day}; aborting rotation`);
        plain.push({ day: e.day, m: C.decryptHex(old.privateKey, e.ciphertext) });
      }
      log(`3/5 Generating a fresh ${bits}-bit key pair and MAC key…`);
      await nextFrame();
      const t0 = performance.now();
      const fresh = await C.withMac(await C.generateKeyPair(bits), await C.newMacKeyHex());
      log(`    keygen ${ms(performance.now() - t0)}`);
      log('4/5 Re-encrypting under the NEW key…');
      const out = [];
      for (const p of plain) {
        const c = C.encryptInt(fresh.publicKey, p.m);
        out.push({ day: p.day, ciphertext: c, tag: await C.tagFor(fresh.macKey, username, p.day, c) });
      }
      const res = await api('POST', '/api/rotate-key', { public_n: fresh.publicKey.n.toString(16), key_bits: bits, entries: out });
      log('5/5 Server swapped keys atomically. Sealing new vault and destroying the old key…');
      C.storeVault(await C.sealVault(username, session.password, fresh));
      setSession((s) => ({ ...s, keys: fresh, user: res.user }));
      aura.pulse(1.2);
      log(`Done: ${res.reencrypted} entries re-encrypted, key version ${res.user.key_version}. Download a new backup; the old one is now useless.`, 'ok');
      toast('New key forged. Notice the sigil changed.');
      await loadWeek(weekStart);
    } finally { setRotating(false); }
  }

  async function del() {
    await api('DELETE', '/api/account');
    C.removeVault(session.user.username);
    toast('Account and keys deleted');
    signOut(false);
  }

  return (
    <div className="stack">
      <motion.div className="welcome" initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
        <div><span className="eyebrow">Keys</span><h1>You hold the <span className="grad-text">only key</span>.</h1>
          <p>Not us, not the cloud. Lose the backup and the password, and nobody on Earth can read your data.</p></div>
      </motion.div>
      <div className="grid-2" id="keys-grid">
        <GlowCard i={0}>
          <div className="card-title" style={{ marginBottom: 16 }}><span className="icon-orb"><Icon name="fingerprint" /></span><h2>Your key pair</h2></div>
          <div className="sigil-wrap">
            <Sigil fp={fp} key={fp} />
            <div style={{ flex: 1, minWidth: 180 }}>
              <span className="lbl-row">Fingerprint (SHA-256 of n)</span>
              <Scramble className="fp" text={fp || '…'} duration={1200} />
              <p className="small muted" style={{ marginTop: 8 }}>This sigil is drawn from your key's fingerprint. A different key would draw a different one.</p>
            </div>
          </div>
          <div className="kv">
            {info.flatMap(([k, v]) => [<div key={`k-${k}`} className="k">{k}</div>, <div key={`v-${k}`} className="v">{String(v)}</div>])}
          </div>
          <details className="raw"><summary>Public modulus n</summary><pre>{pk.n.toString(16)}</pre></details>
          <p className="sub" style={{ marginTop: 14 }}>On every sign-in, the app refuses to continue if the server's key doesn't match the one in your local vault (public-key pinning).</p>
        </GlowCard>

        <GlowCard i={1} live={rotating}>
          <div className="card-title" style={{ marginBottom: 16 }}><span className="icon-orb"><Icon name="rotate" /></span><h2>Key lifecycle</h2></div>
          <ul className="timeline">
            {[
              ['Generation', <>in the browser via <code>crypto.getRandomValues</code> (paillier-bigint, g = n+1)</>],
              ['Distribution', 'only n is uploaded; λ, μ, p, q never leave the device'],
              ['Storage', 'AES-256-GCM vault, key derived with PBKDF2-SHA256 (310k iterations)'],
              ['Rotation / revocation', 'decrypt everything locally, re-encrypt under a fresh key, replace atomically on the server'],
            ].map(([t, d], i) => (
              <motion.li key={t} initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.2 + i * 0.1 }}>
                <span className="tn">{i + 1}</span><b>{t}</b>{d}
              </motion.li>
            ))}
          </ul>
          <div className="actions">
            <Btn icon="download" onClick={async () => { try { exportKey(); } catch (e) { handleErr(e); } }}>Download encrypted backup</Btn>
          </div>
          <div className="actions" style={{ marginTop: 12 }}>
            <div style={{ minWidth: 240 }}><Segmented id="rot" value={bits} onChange={setBits} options={[{ value: 1024, label: '1024' }, { value: 2048, label: '2048' }, { value: 3072, label: '3072' }]} /></div>
            <Btn variant="primary" icon="rotate" onClick={() => rotate().catch(handleErr)}>Rotate key</Btn>
          </div>
          <Terminal lines={lines} title="key-rotation" idle="Rotation steps will appear here…" />
          <div className="danger-zone">
            <p><b>Danger zone.</b> Permanently delete your account, every ciphertext, and the key in this browser.</p>
            <Btn variant="danger" icon="trash" onClick={() => setConfirm(true)}>Delete everything</Btn>
          </div>
        </GlowCard>
      </div>
      <Confirm open={confirm} danger title="Delete everything?" confirmLabel="Yes, delete forever" onClose={() => setConfirm(false)}
        onConfirm={() => del().catch(handleErr)}>
        <p>This permanently deletes your account and every ciphertext on the server, and removes the key from this browser. This cannot be undone.</p>
      </Confirm>
    </div>
  );
}
