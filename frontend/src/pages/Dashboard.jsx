import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import * as C from '../lib/crypto';
import { api, ApiError } from '../lib/api';
import { fetchSummary, decryptSummary } from '../lib/hefit';
import { addDays, DAILY_GOAL, DAY_NAMES, fmt, greeting, iso, MAX_STEPS, ms, nextFrame, short, sleep, weekLabel } from '../lib/util';
import { useApp } from '../App';
import Icon from '../components/Icons';
import { aura } from '../components/Aurora';
import { Btn, CountUp, GlowCard, Info, Ring, Scramble, Terminal, useLog } from '../components/fx';

const STATUS = {
  none: ['not uploaded', null], enc: ['encrypted', 'lock'], dirty: ['changed', 'wand'], pad: ['E(0) padding', 'ghost'],
  bad: ['tag invalid', 'alert'], encrypting: ['encrypting', 'zap'],
};

function WeekNav() {
  const { weekStart, setWeekStart, loadWeek, handleErr } = useApp();
  const [d, setD] = useState(1);
  const go = (n) => { const ws = addDays(weekStart, 7 * n); setD(n); setWeekStart(ws); loadWeek(ws).catch(handleErr); };
  return (
    <div className="weeknav">
      <Btn size="sm" className="icon" icon="chevL" aria-label="Previous week" onClick={() => go(-1)} />
      <div className="wl">
        <AnimatePresence initial={false} custom={d}>
          <motion.span key={iso(weekStart)} custom={d} initial={{ x: d * 50, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: d * -50, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 300, damping: 28 }}>{weekLabel(weekStart)}</motion.span>
        </AnimatePresence>
      </div>
      <Btn size="sm" className="icon" icon="chevR" aria-label="Next week" onClick={() => go(1)} />
    </div>
  );
}

function DayTile({ d, i, today, onChange }) {
  const future = d.iso > today;
  const [label, icon] = STATUS[d.status] || STATUS.none;
  const pct = Math.min(1, (d.value || 0) / 15000);
  const dt = new Date(`${d.iso}T00:00`);
  return (
    <motion.div className={`day ${d.iso === today ? 'today' : ''} ${d.status} ${future ? 'future' : ''}`}
      initial={{ opacity: 0, y: 30, rotateX: -30 }} animate={{ opacity: 1, y: 0, rotateX: 0 }}
      transition={{ delay: i * 0.05, type: 'spring', stiffness: 180, damping: 18 }} whileHover={{ y: -4 }}>
      <motion.div className={`fill ${(d.value || 0) >= DAILY_GOAL ? 'goal' : ''}`} initial={{ height: 0 }} animate={{ height: `${pct * 100}%` }}
        transition={{ type: 'spring', stiffness: 90, damping: 16 }} />
      <div className="dh"><b>{DAY_NAMES[i]}</b><small>{dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</small></div>
      <input type="number" min={0} max={MAX_STEPS} step={1} inputMode="numeric" placeholder="—" aria-label={`Steps on ${d.iso}`}
        value={d.value ?? ''} disabled={future} title={future ? 'Future day' : undefined}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} />
      <AnimatePresence mode="wait">
        <motion.span key={d.status} className={`status ${d.status}`} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }}>
          {icon && <Icon name={icon} />}{label}
        </motion.span>
      </AnimatePresence>
      {d.ciphertext && d.status !== 'encrypting' && <div className="ct" title={d.ciphertext}>0x{d.ciphertext.slice(0, 40)}</div>}
      <AnimatePresence>
        {d.status === 'encrypting' && (
          <motion.div className="scramble-ov" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, scale: 1.1 }}>
            <Scramble text={'f3a9c0e1b7d24a6f8e0c1b3d5a7f9e2c4b6d8a0f1e3c5b7d9a2c4e6f8b0d'} duration={500} replay={d.iso} />
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

const STEPS = [
  ['request', 'Request', "Ask the server for this week's aggregate"],
  ['compute', 'Homomorphic compute · server', 'Π cᵢ mod n² → E(Σ steps)'],
  ['verify', 'Verify integrity · browser', 'Check HMAC tags and recompute the product'],
  ['decrypt', 'Decrypt · browser', 'm = L(c^λ mod n²) · μ mod n'],
];
const freshPipe = () => Object.fromEntries(STEPS.map(([k, , t]) => [k, { cls: '', text: t }]));

function Chart({ days }) {
  const [hover, setHover] = useState(null);
  const vals = days.map((d) => d.value ?? 0);
  const max = Math.max(12000, ...vals) * 1.08;
  const W = 720, H = 260, padL = 16, padB = 30, padT = 24, bw = (W - padL * 2) / 7;
  const avg = vals.reduce((a, b) => a + b, 0) / 7;
  const y = (v) => H - padB - (v / max) * (H - padB - padT);
  const goalY = y(DAILY_GOAL);
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Daily steps chart, average ${Math.round(avg)}`}>
        <defs>
          <linearGradient id="bar-g" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor="#6366f1" stopOpacity=".35" /><stop offset="1" stopColor="#22d3ee" /></linearGradient>
          <linearGradient id="bar-goal" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor="#10b981" stopOpacity=".35" /><stop offset="1" stopColor="#6ee7b7" /></linearGradient>
          <filter id="bar-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6" /></filter>
        </defs>
        {[0.25, 0.5, 0.75].map((f) => <line key={f} className="gridl" x1={padL} x2={W - padL} y1={padT + (H - padB - padT) * f} y2={padT + (H - padB - padT) * f} />)}
        <line className="axis" x1={padL} x2={W - padL} y1={H - padB} y2={H - padB} />
        <line x1={padL} x2={W - padL} y1={goalY} y2={goalY} stroke="rgba(110,231,183,.35)" strokeDasharray="2 6" />
        <text x={padL + 4} y={goalY - 6} style={{ fill: '#6ee7b7', fontSize: 11 }}>goal {fmt(DAILY_GOAL)}</text>
        {vals.map((v, i) => {
          const x = padL + i * bw + bw * 0.2, w = bw * 0.6, goal = v >= DAILY_GOAL;
          return (
            <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} style={{ cursor: 'default' }}>
              <rect x={padL + i * bw} y={padT} width={bw} height={H - padB - padT} fill="transparent" />
              <motion.rect x={x} width={w} rx={10} fill={goal ? '#34d399' : '#818cf8'} filter="url(#bar-glow)" opacity={hover === i ? 0.75 : 0.35}
                initial={{ y: H - padB, height: 0 }} animate={{ y: y(v), height: Math.max(0, H - padB - y(v)) }}
                transition={{ type: 'spring', stiffness: 70, damping: 14, delay: i * 0.06 }} />
              <motion.rect x={x} width={w} rx={10} fill={goal ? 'url(#bar-goal)' : 'url(#bar-g)'}
                initial={{ y: H - padB, height: 0 }} animate={{ y: y(v), height: Math.max(0, H - padB - y(v)) }}
                transition={{ type: 'spring', stiffness: 70, damping: 14, delay: i * 0.06 }} />
              <text x={x + w / 2} y={H - 9} textAnchor="middle">{DAY_NAMES[i]}</text>
              {v > 0 && (
                <motion.text className="val" x={x + w / 2} textAnchor="middle" initial={{ opacity: 0, y: H - padB }} animate={{ opacity: 1, y: y(v) - 8 }}
                  transition={{ type: 'spring', stiffness: 70, damping: 14, delay: i * 0.06 }}>{fmt(v)}</motion.text>
              )}
            </g>
          );
        })}
        {avg > 0 && (
          <>
            <motion.line className="avg" x1={padL} x2={W - padL} initial={{ y1: H - padB, y2: H - padB, opacity: 0 }} animate={{ y1: y(avg), y2: y(avg), opacity: 1 }} transition={{ type: 'spring', stiffness: 60, damping: 15, delay: 0.4 }} />
            <motion.text className="avgt" x={W - padL} textAnchor="end" initial={{ y: H - padB, opacity: 0 }} animate={{ y: y(avg) - 7, opacity: 1 }} transition={{ type: 'spring', stiffness: 60, damping: 15, delay: 0.4 }}>avg {fmt(avg)}</motion.text>
          </>
        )}
      </svg>
    </div>
  );
}

export default function Dashboard() {
  const { session, days, setDays, weekStart, toast, handleErr } = useApp();
  const [lines, log, clearLog] = useLog();
  const [pipe, setPipe] = useState(freshPipe);
  const [stats, setStats] = useState(null);
  const [banner, setBanner] = useState(null);
  const [raw, setRaw] = useState('');
  const [computing, setComputing] = useState(false);
  const today = iso(new Date());
  const { user, keys } = session;

  const reset = () => { setPipe(freshPipe()); setStats(null); setBanner(null); setRaw(''); };
  useEffect(reset, [weekStart]);

  const patch = (dayIso, p) => setDays((ds) => ds.map((d) => (d.iso === dayIso ? { ...d, ...p } : d)));
  const setStep = (k, cls, text) => setPipe((pp) => ({ ...pp, [k]: { cls, text: text ?? pp[k].text } }));

  async function encryptAndPut(d, value) {
    patch(d.iso, { status: 'encrypting' });
    aura.pulse(0.5);
    const t0 = performance.now();
    const c = C.encryptInt(keys.publicKey, value);
    const encMs = performance.now() - t0;
    const tag = await C.tagFor(keys.macKey, user.username, d.iso, c);
    await Promise.all([api('PUT', `/api/steps/${d.iso}`, { ciphertext: c, tag }), sleep(420)]);
    log(`${d.iso}  ${String(fmt(value)).padStart(7)}  →  E(m) = 0x${short(c, 14)}  (${ms(encMs)})`, 'ok');
    return { value, ciphertext: c, tag };
  }

  async function upload() {
    clearLog();
    const dirty = days.filter((d) => d.status === 'dirty');
    if (!dirty.length) { toast('Nothing changed. Edit a day first.'); return; }
    for (const d of dirty) {
      if (d.value == null) {
        if (d.ciphertext) { await api('DELETE', `/api/steps/${d.iso}`); log(`${d.iso}  deleted`); }
        patch(d.iso, { ciphertext: null, tag: null, status: 'none' });
        continue;
      }
      if (!Number.isInteger(d.value) || d.value < 0 || d.value > MAX_STEPS) {
        log(`${d.iso}  rejected: must be an integer 0–${fmt(MAX_STEPS)}`, 'bad');
        continue;
      }
      try {
        const r = await encryptAndPut(d, d.value);
        patch(d.iso, { ...r, status: 'enc' });
      } catch (e) {
        patch(d.iso, { status: 'dirty' });
        log(`${d.iso}  failed: ${e.message}`, 'bad');
        if (e instanceof ApiError && e.status === 401) throw e;
      }
      await nextFrame();
    }
    log('Only ciphertexts and HMAC tags were sent. Open “Server’s View” to check.', 'em');
    toast('Encrypted & uploaded. The server now holds numbers it cannot read.');
    reset();
  }

  function fillDemo() {
    const fill = Object.fromEntries(days.filter((d) => d.value == null && d.iso <= today)
      .map((d) => [d.iso, Math.round(3000 + Math.random() * 11000)]));
    const n = Object.keys(fill).length;
    setDays((ds) => ds.map((d) => (d.iso in fill && d.value == null ? { ...d, value: fill[d.iso], status: 'dirty' } : d)));
    toast(n ? `Filled ${n} day(s). Press “Encrypt & upload”.` : 'All days already have values');
  }

  async function pad() {
    clearLog();
    const empty = days.filter((d) => !d.ciphertext && d.value == null && d.iso <= today);
    if (!empty.length) { toast('No empty past days to pad this week'); return; }
    for (const d of empty) {
      const r = await encryptAndPut(d, 0);
      patch(d.iso, { ...r, status: 'pad' });
    }
    log('Every day now has a ciphertext. The server can’t tell rest days from active days.', 'em');
  }

  async function compute() {
    if (days.some((d) => d.status === 'dirty')) toast('You have un-uploaded changes; the server only knows what was uploaded.');
    reset();
    setComputing(true);
    try {
      setStep('request', 'active');
      await sleep(350);
      const s = await fetchSummary(weekStart);
      setStep('request', 'done', `GET /api/summary?week_start=${s.week_start} → ${s.count} ciphertext(s)`);
      setStep('compute', 'active');
      aura.pulse(0.7);
      await sleep(550);
      setStep('compute', 'done', `${s.operations.homomorphic_additions} additions + ${s.operations.scalar_multiplications} scalar mults in ${ms(s.compute_ms)} · 0 decryptions`);
      setRaw(JSON.stringify(s, null, 2));
      setStep('verify', 'active');
      await sleep(450);
      const v = await C.verifySummary(keys, user.username, s);
      if (!v.ok) {
        const why = [];
        if (v.badTags.length) why.push(`invalid HMAC tag on ${v.badTags.join(', ')}`);
        if (!v.sumOk) why.push('E(total) ≠ product of the returned ciphertexts');
        if (!v.scalarOk) why.push('derived metrics inconsistent with E(total)');
        setStep('verify', 'fail', why.join('; '));
        setStep('decrypt', 'fail', 'Skipped: refusing to decrypt an unverified result');
        setBanner({ ok: false, text: `Server misbehaviour detected: ${why.join('; ')}. Results discarded.` });
        return;
      }
      setStep('verify', 'done', `${s.entries.length} tags valid · product matches · checked in ${ms(v.ms)}`);
      setStep('decrypt', 'active');
      await sleep(400);
      const t0 = performance.now();
      const r = decryptSummary(keys, s);
      setStep('decrypt', 'done', `3 decryptions with λ, μ in ${ms(performance.now() - t0)}`);
      aura.pulse(1);
      setStats(r);
      setBanner({ ok: true, text: `Verified. The server computed these on ${s.count} ciphertext(s) without learning a single value.` });
    } finally {
      setComputing(false);
    }
  }

  const run = (fn) => () => fn().catch(handleErr);
  const doneCount = STEPS.filter(([k]) => pipe[k].cls === 'done').length;
  const uploaded = days.filter((d) => d.ciphertext).length;
  const weekTotal = days.reduce((a, d) => a + (d.value || 0), 0);

  return (
    <div className="stack">
      <motion.div className="welcome" initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
        <div>
          <span className="eyebrow">{greeting()}</span>
          <h1><Scramble text={user.username} duration={800} className="grad-text" />, your data is unreadable.</h1>
          <p>Everything below is decrypted <b>only in this tab</b>. The server holds {uploaded} ciphertext{uploaded === 1 ? '' : 's'} for this week and nothing else.</p>
        </div>
        <WeekNav />
      </motion.div>

      <GlowCard id="week-card" i={0}>
        <div className="card-head">
          <div className="card-title"><span className="icon-orb"><Icon name="footprints" /></span><div><h2>Daily steps</h2><span className="small muted">Each value is encrypted in your browser before it leaves the device <Info tip="Encryption: c = (1 + n)^m · r^n mod n². A fresh random r means two equal step counts never produce the same ciphertext." /></span></div></div>
          <div className="actions" style={{ marginTop: 0 }}>
            <Btn icon="wand" onClick={fillDemo} data-tip="Fill empty days with realistic random step counts">Fill demo data</Btn>
            <Btn icon="ghost" onClick={run(pad)} data-tip="Upload E(0) for empty days so the server cannot tell which days you were inactive">Hide inactive days</Btn>
            <Btn variant="primary" icon="upload" onClick={run(upload)} id="upload-week">Encrypt &amp; upload</Btn>
          </div>
        </div>
        <div className="days" style={{ marginTop: 18, perspective: 900 }}>
          {days.map((d, i) => (
            <DayTile key={d.iso} d={d} i={i} today={today} onChange={(v) => patch(d.iso, { value: v, status: 'dirty' })} />
          ))}
        </div>
        <Terminal lines={lines} title="encryption log · browser" idle="Encrypted uploads will stream here…" maxHeight={170} />
      </GlowCard>

      <div className="grid-2">
        <GlowCard id="stats-card" live={computing} i={1}>
          <div className="card-head">
            <div className="card-title"><span className="icon-orb"><Icon name="cpu" /></span><h2>Weekly analytics</h2></div>
            <Btn variant="primary" icon="bolt" onClick={run(compute)} id="compute">Compute on server</Btn>
          </div>
          <p className="sub">The server multiplies your ciphertexts together (which adds the hidden values) and returns encrypted results. Your browser checks them, then decrypts.</p>
          <div className="pipeline">
            <div className="rail"><motion.i animate={{ height: `${(doneCount / (STEPS.length - 1)) * 100}%` }} transition={{ type: 'spring', stiffness: 80, damping: 18 }} /></div>
            {STEPS.map(([k, title], i) => (
              <motion.div key={k} className={`pl ${pipe[k].cls}`}>
                <span className="node">
                  {pipe[k].cls === 'done' ? <Icon name="check" /> : pipe[k].cls === 'fail' ? <Icon name="x" /> : pipe[k].cls === 'active' ? <span className="spinner" style={{ width: 14, height: 14 }} /> : i + 1}
                </span>
                <div><b>{title}</b><small>{pipe[k].text}</small></div>
              </motion.div>
            ))}
          </div>
          <div className="stats">
            {[
              ['Weekly total', 'footprints', stats?.total, (v) => fmt(v)],
              ['Daily average', 'activity', stats?.avg, (v) => fmt(v), 'Paillier cannot divide, so the server returns E(total). Your browser divides by 7 after decrypting.'],
              ['Distance', 'route', stats?.km, (v) => `${fmt(v, 2)} km`, 'Server computes E(total)^762 = E(total × 762 mm): scalar multiplication on a ciphertext.'],
              ['Calories', 'flame', stats?.kcal, (v) => `${fmt(v, 0)} kcal`, 'Server computes E(total)^4 = E(total × 0.04 kcal × 100). The browser divides by 100.'],
            ].map(([label, icon, v, f, tip], i) => (
              <motion.div key={label} className={`stat ${stats ? 'lit' : ''}`} animate={stats ? { scale: [1, 1.05, 1] } : {}} transition={{ delay: i * 0.1 }}>
                <span className="sl"><Icon name={icon} />{label}{tip && <Info tip={tip} />}</span>
                <strong>{stats ? <CountUp value={v} format={f} /> : <span className="muted">•••••</span>}</strong>
              </motion.div>
            ))}
          </div>
          <AnimatePresence>
            {banner && (
              <motion.div className={`banner ${banner.ok ? 'ok' : 'bad'}`} initial={{ opacity: 0, y: 10, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0 }}>
                <Icon name={banner.ok ? 'shieldCheck' : 'shieldX'} />{banner.text}
              </motion.div>
            )}
          </AnimatePresence>
          {raw && <details className="raw"><summary>Raw encrypted response from server</summary><pre>{raw}</pre></details>}
        </GlowCard>

        <GlowCard i={2}>
          <div className="card-head">
            <div className="card-title"><span className="icon-orb green"><Icon name="activity" /></span><div><h2>This week</h2><span className="small muted">Decrypted locally. Only your browser can draw this.</span></div></div>
          </div>
          <div className="goal-ring" style={{ marginTop: 14 }}>
            <Ring value={weekTotal / (DAILY_GOAL * 7)} id="wk-ring">
              <b style={{ fontFamily: 'var(--display)', fontSize: '.95rem' }}>{Math.round((weekTotal / (DAILY_GOAL * 7)) * 100)}%</b>
            </Ring>
            <div className="gr-t">Weekly goal progress<b><CountUp value={weekTotal} /> / {fmt(DAILY_GOAL * 7)} steps</b>
              <span className="small muted">{days.filter((d) => (d.value || 0) >= DAILY_GOAL).length} day(s) over {fmt(DAILY_GOAL)}</span></div>
          </div>
          <Chart days={days} />
        </GlowCard>
      </div>
    </div>
  );
}
