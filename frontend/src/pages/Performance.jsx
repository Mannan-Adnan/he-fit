// Security-vs-usability benchmark, executed live in the browser.
import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import * as C from '../lib/crypto';
import { bytes, ms, nextFrame } from '../lib/util';
import { useApp } from '../App';
import Icon from '../components/Icons';
import { aura } from '../components/Aurora';
import { Btn, GlowCard } from '../components/fx';

const SECURITY = { 1024: '80-bit (broken-ish)', 2048: '112-bit', 3072: '128-bit' };
const COLORS = { 1024: '#22d3ee', 2048: '#a855f7', 3072: '#ec4899' };

function timeIt(fn, reps) {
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
  const enc = timeIt((i) => cts.push(pk.encrypt(BigInt(5000 + i))), 10);
  await nextFrame();
  const dec = timeIt((i) => sk.decrypt(cts[i % cts.length]), 10);
  await nextFrame();
  let acc = cts[0];
  const add = timeIt((i) => { acc = pk.addition(acc, cts[i % cts.length]); }, 300);
  const mul = timeIt(() => pk.multiply(acc, 762n), 10);
  const ctBytes = C.ctWidth(pk.n) / 2;
  return { bits, keygen, enc, dec, add, mul, ctBytes, weekUpload: 7 * (ctBytes * 2 + 64 + 40) };
}

function Bars({ rows }) {
  const max = Math.max(...rows.flatMap((r) => [r.enc, r.dec]), 0.001);
  return (
    <div style={{ display: 'grid', gap: 10, marginTop: 22 }}>
      {rows.flatMap((r) => [['encrypt', r.enc], ['decrypt', r.dec]].map(([label, v], j) => (
        <motion.div key={`${r.bits}-${label}`} style={{ display: 'grid', gridTemplateColumns: '140px 1fr 80px', gap: 12, alignItems: 'center' }}
          initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: j * 0.08 }}>
          <span className="small mono" style={{ color: 'var(--ink-2)', textAlign: 'right' }}>{r.bits}-bit {label}</span>
          <div style={{ height: 18, borderRadius: 9, background: 'rgba(255,255,255,.05)', overflow: 'hidden' }}>
            <motion.div style={{ height: '100%', borderRadius: 9, background: `linear-gradient(90deg, ${COLORS[r.bits]}55, ${COLORS[r.bits]})`, boxShadow: `0 0 16px ${COLORS[r.bits]}`, opacity: label === 'decrypt' ? 0.7 : 1 }}
              initial={{ width: 0 }} animate={{ width: `${Math.max(1.5, (v / max) * 100)}%` }} transition={{ type: 'spring', stiffness: 50, damping: 14 }} />
          </div>
          <span className="small mono">{ms(v)}</span>
        </motion.div>
      )))}
    </div>
  );
}

export default function Performance() {
  const { handleErr } = useApp();
  const [rows, setRows] = useState([]);
  const [pending, setPending] = useState(null);
  const [big, setBig] = useState(false);
  const [running, setRunning] = useState(false);

  async function run() {
    setRows([]); setRunning(true);
    try {
      for (const bits of [1024, 2048, ...(big ? [3072] : [])]) {
        setPending(bits);
        await nextFrame();
        const r = await benchOne(bits);
        aura.pulse(0.5);
        setRows((rs) => [...rs, r]);
      }
    } finally { setPending(null); setRunning(false); }
  }

  return (
    <div className="stack">
      <motion.div className="welcome" initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
        <div><span className="eyebrow">Performance</span><h1>Security has a <span className="grad-text">price tag</span>.</h1>
          <p>Measured live on this machine. Bigger keys are harder to break, and every operation and every byte gets more expensive.</p></div>
      </motion.div>
      <GlowCard id="perf-card" live={running}>
        <div className="card-head">
          <div className="card-title"><span className="icon-orb"><Icon name="gauge" /></span><h2>Security vs. usability</h2></div>
          <div className="actions" style={{ marginTop: 0 }}>
            <label className="check"><input type="checkbox" checked={big} onChange={(e) => setBig(e.target.checked)} /> include 3072-bit (keygen may take 10–60 s)</label>
            <Btn variant="primary" icon="play" onClick={() => run().catch(handleErr)}>Run benchmark</Btn>
          </div>
        </div>
        <div className="table-wrap" style={{ marginTop: 18 }}>
          <table className="table">
            <thead><tr><th>Key size</th><th>Security ≈</th><th>Keygen</th><th>Encrypt</th><th>Decrypt</th><th>Hom. add</th><th>Scalar ×</th><th>Ciphertext</th><th>Week upload</th></tr></thead>
            <tbody>
              {!rows.length && !pending && <tr><td colSpan={9} className="muted">Press “Run benchmark”.</td></tr>}
              <AnimatePresence>
                {rows.map((r) => (
                  <motion.tr key={r.bits} initial={{ opacity: 0, y: 10, backgroundColor: 'rgba(168,85,247,.25)' }} animate={{ opacity: 1, y: 0, backgroundColor: 'rgba(168,85,247,0)' }} transition={{ duration: 0.8 }}>
                    <td><b style={{ color: COLORS[r.bits] }}>{r.bits}-bit</b></td><td>{SECURITY[r.bits]}</td><td>{ms(r.keygen)}</td>
                    <td>{ms(r.enc)}</td><td>{ms(r.dec)}</td><td>{ms(r.add)}</td><td>{ms(r.mul)}</td><td>{bytes(r.ctBytes)}</td><td>{bytes(r.weekUpload)}</td>
                  </motion.tr>
                ))}
              </AnimatePresence>
              {pending && <tr><td><b>{pending}-bit</b></td><td colSpan={8} className="muted"><span style={{ display: 'inline-flex', gap: 10, alignItems: 'center' }}><span className="spinner" /> generating primes and measuring…</span></td></tr>}
            </tbody>
          </table>
        </div>
        {rows.length > 0 && <Bars rows={rows} />}
        <div className="callout note"><b>Reading this:</b> homomorphic addition is a single modular multiplication and costs almost nothing. Encryption and decryption are modular exponentiations,
          and their cost grows roughly with the cube of the key size. Each ciphertext is 4× the modulus length on the wire as hex, versus ~5 bytes for a plaintext step count.</div>
      </GlowCard>
    </div>
  );
}
