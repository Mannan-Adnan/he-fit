import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import * as C from '../lib/crypto';
import { api } from '../lib/api';
import { fmt, short } from '../lib/util';
import { useApp } from '../App';
import Icon from '../components/Icons';
import { aura } from '../components/Aurora';
import { Btn, CountUp, GlowCard, Scramble } from '../components/fx';

function CtCell({ r, reveal, keys }) {
  const [open, setOpen] = useState(false);
  let plain = null;
  if (reveal) { try { plain = `${fmt(Number(C.decryptHex(keys.privateKey, r.ciphertext)))} steps`; } catch { plain = 'undecryptable'; } }
  return (
    <td className="mono" title="Click to expand" onClick={() => setOpen((o) => !o)}>
      {reveal ? <Scramble className="revealed" text={plain} duration={900} /> : open ? r.ciphertext : short(r.ciphertext, 40)}
    </td>
  );
}

export default function ServerView() {
  const { session, handleErr } = useApp();
  const [v, setV] = useState(null);
  const [reveal, setReveal] = useState(false);
  const load = useCallback(async () => { setReveal(false); setV(await api('GET', '/api/server-view')); }, []);
  useEffect(() => { load().catch(handleErr); }, [load, handleErr]);

  const rows = v ? [
    ['username', v.user_record.username],
    ['auth hash (scrypt)', v.user_record.auth_hash_scrypt],
    ['auth salt', v.user_record.auth_salt],
    ['public key n', `${short(v.user_record.public_n, 40)} (${v.user_record.key_bits} bits)`],
    ['key version', v.user_record.key_version],
    ['private key stored?', v.private_key_present ? 'yes' : 'NO, never uploaded', !v.private_key_present],
    ['created', v.user_record.created_at],
  ] : [];

  return (
    <div className="stack">
      <GlowCard i={0} id="sv-card">
        <div className="card-head">
          <div className="card-title"><span className="icon-orb red"><Icon name="eye" /></span>
            <div><h2>What the server knows about you</h2><span className="small muted">The complete database record, as an admin, cloud provider or database thief would see it</span></div></div>
          <Btn icon="refresh" onClick={() => load().catch(handleErr)}>Refresh</Btn>
        </div>
        <p className="sub">Go ahead: try to find your step counts in here.</p>

        <div className="bigstat">
          <motion.div whileHover={{ y: -3 }}><span>Rows stored</span><strong className="grad-text"><CountUp value={v?.steps_table.length ?? 0} /></strong></motion.div>
          <motion.div whileHover={{ y: -3 }}><span>Step counts readable</span><strong style={{ color: '#6ee7b7' }}>0</strong></motion.div>
          <motion.div whileHover={{ y: -3 }}><span>Private keys held</span><strong style={{ color: '#6ee7b7' }}>{v ? (v.private_key_present ? 1 : 0) : '—'}</strong></motion.div>
          <motion.div whileHover={{ y: -3 }}><span>Passwords held</span><strong style={{ color: '#6ee7b7' }}>0</strong></motion.div>
        </div>

        <div className="kv">
          {rows.flatMap(([k, val, good], i) => [
            <motion.div key={`k-${k}`} className="k" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.05 }}>{k}</motion.div>,
            <motion.div key={`v-${k}`} className={`v ${good ? 'good' : ''}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: i * 0.05 }}>
              <Scramble text={String(val)} duration={600} delay={i * 60} />
            </motion.div>,
          ])}
        </div>

        <div className="card-head" style={{ marginTop: 10 }}>
          <h3>steps table <span className="small muted">{v ? `${v.steps_table.length} row(s)` : ''}</span></h3>
          <Btn variant={reveal ? 'ghost' : 'primary'} size="sm" icon={reveal ? 'lock' : 'key'}
            onClick={() => { setReveal((r) => !r); aura.pulse(reveal ? 0.3 : 1); }}
            data-tip="Decrypts locally with the private key that only this tab holds. The server cannot do this.">
            {reveal ? 'Hide again' : 'Decrypt with MY private key'}
          </Btn>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>day</th><th>{reveal ? 'decrypted in your browser' : <>ciphertext (Z*<sub>n²</sub>)</>}</th><th>HMAC tag</th><th>updated</th></tr></thead>
            <tbody>
              {v && !v.steps_table.length && <tr><td colSpan={4} className="muted">No data yet. Upload some steps from the dashboard.</td></tr>}
              <AnimatePresence>
                {v?.steps_table.map((r, i) => (
                  <motion.tr key={r.day} initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.15 + i * 0.04 }}>
                    <td>{r.day}</td>
                    <CtCell r={r} reveal={reveal} keys={session.keys} />
                    <td className="mono tagc">{short(r.tag, 10)}</td>
                    <td className="muted small">{r.updated_at}</td>
                  </motion.tr>
                ))}
              </AnimatePresence>
            </tbody>
          </table>
        </div>
        <div className="callout">
          <b>What still leaks?</b> The server can see <em>which days</em> have entries, upload timestamps, and how many entries you have.
          It can't see the values. Use <em>Hide inactive days</em> on the dashboard to upload E(0) for empty days and close that gap.
        </div>
      </GlowCard>
    </div>
  );
}
