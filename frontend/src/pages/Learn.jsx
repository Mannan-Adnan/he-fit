import { motion } from 'framer-motion';
import Icon from '../components/Icons';
import { GlowCard } from '../components/fx';

const EDGES = [
  { id: 'e1', d: 'M190 98 H226', col: '#6ee7b7', dur: 1.2 },
  { id: 'e2', d: 'M380 98 H516', col: '#67e8f9', dur: 2 },
  { id: 'e3', d: 'M670 98 H706', col: '#c4b5fd', dur: 1.2 },
  { id: 'e4', d: 'M790 126 V218 H384', col: '#f0abfc', dur: 3 },
  { id: 'e5', d: 'M230 218 H194', col: '#6ee7b7', dur: 1.2 },
];

function Packet({ e, delay }) {
  return (
    <g>
      <circle r="5" fill={e.col} style={{ filter: `drop-shadow(0 0 6px ${e.col})` }}>
        <animateMotion dur={`${e.dur}s`} begin={`-${delay}s`} repeatCount="indefinite" path={e.d} />
      </circle>
    </g>
  );
}

function DataFlow() {
  const boxes = [
    [40, 70, 150, 'Step counts', 'plaintext m'], [230, 70, 150, 'Encrypt + tag', 'E(m), HMAC', 1],
    [520, 70, 150, 'steps table', 'ciphertexts only'], [710, 70, 160, 'Aggregate', 'Π cᵢ, c^762, c^4', 1],
    [230, 190, 150, 'Verify + decrypt', 'λ, μ (private)', 1], [40, 190, 150, 'Total / avg', 'plaintext result'],
  ];
  return (
    <svg className="dfd" viewBox="0 0 900 300" role="img" aria-label="Data flow diagram: plaintext steps are encrypted in the browser, sent to the server, aggregated homomorphically, and decrypted back in the browser">
      <defs>
        <marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" className="ah" /></marker>
        <linearGradient id="dfdg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#22d3ee" /><stop offset="1" stopColor="#a855f7" /></linearGradient>
      </defs>
      <motion.rect x="10" y="20" width="400" height="260" rx="16" className="zone trusted" initial={{ opacity: 0 }} animate={{ opacity: 1 }} />
      <text x="30" y="48" className="zt g">TRUSTED · your browser</text>
      <motion.rect x="490" y="20" width="400" height="260" rx="16" className="zone untrusted" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.2 }} />
      <text x="510" y="48" className="zt r">UNTRUSTED · cloud server + SQLite</text>
      <line x1="450" y1="20" x2="450" y2="280" className="boundary" />
      <text x="456" y="276" className="bl">trust boundary</text>
      {EDGES.map((e, i) => (
        <motion.path key={e.id} d={e.d} className="edge" markerEnd="url(#ah)" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ delay: 0.4 + i * 0.2, duration: 0.6 }} />
      ))}
      <text x="448" y="88" className="et">HTTPS PUT</text>
      <text x="600" y="210" className="et">E(total), E(dist), E(kcal) + inputs</text>
      {boxes.map(([x, y, w, t, s, acc], i) => (
        <motion.g key={t} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 + i * 0.1 }}>
          <rect x={x} y={y} width={w} height="56" rx="12" className={`box ${acc ? 'acc' : ''}`} />
          <text x={x + w / 2} y={y + 26} className="bt">{t}</text>
          <text x={x + w / 2} y={y + 44} className="bs">{s}</text>
        </motion.g>
      ))}
      {EDGES.map((e, i) => <Packet key={e.id} e={e} delay={1.4 + i * 0.3} />)}
    </svg>
  );
}

export default function Learn() {
  return (
    <div className="stack">
      <motion.div className="welcome" initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
        <div><span className="eyebrow">How it works</span><h1>Math on numbers <span className="grad-text">nobody can see</span>.</h1>
          <p>The same idea, explained three ways: for everyone, as a diagram, and as the actual equations.</p></div>
      </motion.div>

      <GlowCard i={0}>
        <div className="card-title" style={{ marginBottom: 10 }}><span className="icon-orb"><Icon name="sparkles" /></span><h2>In plain English</h2></div>
        <div className="analogy">
          {[
            ['📦', 'Locked boxes', 'Each day’s steps go into a locked box. Only you have the key. The boxes are sent to the cloud.'],
            ['🪄', 'Magic merging', 'The cloud can fuse locked boxes together so the box now holds the sum, without ever opening any box.'],
            ['🔑', 'Only you open it', 'You get the merged box back, check nobody tampered with it, and unlock your weekly total.'],
          ].map(([e, t, d], i) => (
            <motion.div key={t} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 + i * 0.12 }} whileHover={{ y: -6, borderColor: 'rgba(167,139,250,.5)' }}>
              <span className="em">{e}</span><b>{t}</b><p>{d}</p>
            </motion.div>
          ))}
        </div>
      </GlowCard>

      <GlowCard i={1}>
        <div className="card-title"><span className="icon-orb"><Icon name="route" /></span><h2>Data flow</h2></div>
        <DataFlow />
      </GlowCard>

      <GlowCard i={2}>
        <div className="card-title" style={{ marginBottom: 14 }}><span className="icon-orb"><Icon name="hash" /></span><h2>Paillier in one screen</h2></div>
        <div className="math">
          {[
            ['KeyGen', <>pick primes p, q; <code>n = pq</code>; <code>g = n + 1</code>; <code>λ = φ(n) = (p−1)(q−1)</code>; <code>μ = λ⁻¹ mod n</code>. Public key n; private key (λ, μ).</>],
            ['Encrypt', <><code>c = gᵐ · rⁿ mod n²</code>, with fresh random r ∈ Z*ₙ.</>],
            ['Decrypt', <><code>m = L(c^λ mod n²) · μ mod n</code>, where <code>L(x) = (x − 1) / n</code>.</>],
            ['Add · Scale', <><code>E(a) · E(b) = E(a + b)</code> &nbsp;|&nbsp; <code>E(a)ᵏ = E(k·a)</code></>],
            ['Security', <>rests on the Decisional Composite Residuosity assumption. Paillier is IND-CPA secure but <em>malleable</em> (not IND-CCA2), which is why HE-Fit adds HMAC tags and client-side recomputation.</>],
          ].map(([t, d], i) => (
            <motion.div key={t} className="eq" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.25 + i * 0.08 }}><b>{t}</b>{d}</motion.div>
          ))}
        </div>
      </GlowCard>

      <GlowCard i={3}>
        <div className="card-title" style={{ marginBottom: 14 }}><span className="icon-orb red"><Icon name="shield" /></span><h2>Threat model</h2></div>
        <div className="table-wrap"><table className="table threat">
          <thead><tr><th>Adversary</th><th>Capabilities</th><th>Guarantee</th><th>Mechanism</th></tr></thead>
          <tbody>
            <tr><td>Honest-but-curious server</td><td>Reads DB, logs, RAM; follows protocol</td><td>Learns nothing about step values</td><td>Paillier IND-CPA, fixed-width ciphertexts, optional E(0) padding</td></tr>
            <tr><td>Malicious server</td><td>Alters ciphertexts or results, swaps public key</td><td>Tampering is <em>detected</em> (not prevented)</td><td>HMAC-SHA256 per entry, product recomputation, public-key pinning</td></tr>
            <tr><td>Database thief</td><td>Offline copy of DB</td><td>No step values, no passwords</td><td>Ciphertexts + scrypt(PBKDF2(pw))</td></tr>
            <tr><td>Network attacker</td><td>Observe / modify traffic</td><td>Confidentiality + integrity</td><td>TLS (platform), HSTS, CSP, no-store caching</td></tr>
            <tr><td>Online guesser</td><td>Repeated login attempts</td><td>Throttled</td><td>Rate limit 5 / 5 min, uniform-time unknown-user path</td></tr>
            <tr><td>Out of scope</td><td colSpan={3}>Compromised browser or device, XSS via malicious extensions, a server that withholds or rolls back entries (availability and freshness), traffic analysis of upload timing.</td></tr>
          </tbody>
        </table></div>
      </GlowCard>
    </div>
  );
}
