import { useEffect, useRef } from 'react';
import { prefersReducedMotion } from '../lib/util';

// Global "energy" knob so any part of the app can make the cosmos react
// (e.g. the vault transition sends it into warp speed).
export const aura = { energy: 0, target: 0, pulse(v = 1) { this.target = v; } };

const HEX = '0123456789abcdef';

/**
 * Living background: drifting aurora blobs (CSS), a canvas of floating
 * hexadecimal "ciphertext dust" and a constellation that reacts to the cursor.
 */
export default function Aurora() {
  const canvas = useRef(null);
  const glow = useRef(null);

  useEffect(() => {
    const cv = canvas.current;
    const ctx = cv.getContext('2d');
    const reduce = prefersReducedMotion();
    let W = 0, H = 0, dpr = 1, raf = 0;
    const mouse = { x: -9999, y: -9999, tx: -9999, ty: -9999 };
    let glyphs = [], stars = [];

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = window.innerWidth; H = window.innerHeight;
      cv.width = W * dpr; cv.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const area = (W * H) / 1e6;
      glyphs = Array.from({ length: Math.round(55 * area) + 20 }, () => newGlyph(true));
      stars = Array.from({ length: Math.round(70 * area) + 30 }, () => ({
        x: Math.random() * W, y: Math.random() * H, vx: (Math.random() - 0.5) * 0.15, vy: (Math.random() - 0.5) * 0.15,
        r: Math.random() * 1.4 + 0.3, tw: Math.random() * Math.PI * 2,
      }));
    }
    function newGlyph(anywhere) {
      return {
        x: Math.random() * W, y: anywhere ? Math.random() * H : H + 20,
        v: 0.15 + Math.random() * 0.45, ch: HEX[(Math.random() * 16) | 0],
        size: 10 + Math.random() * 9, a: 0.05 + Math.random() * 0.22, flip: Math.random() * 120,
        hue: Math.random() < 0.5 ? '125,211,252' : Math.random() < 0.6 ? '196,181,253' : '249,168,212',
      };
    }

    function frame() {
      aura.energy += (aura.target - aura.energy) * 0.05;
      aura.target *= 0.985;
      const e = aura.energy;
      mouse.x += (mouse.tx - mouse.x) * 0.12;
      mouse.y += (mouse.ty - mouse.y) * 0.12;
      if (glow.current) glow.current.style.transform = `translate(${mouse.x - 300}px, ${mouse.y - 300}px)`;

      ctx.clearRect(0, 0, W, H);
      const cx = W / 2, cy = H / 2;

      // stars + constellation lines near the cursor
      for (const s of stars) {
        s.x += s.vx * (1 + e * 6); s.y += s.vy * (1 + e * 6); s.tw += 0.03;
        if (e > 0.05) { s.x += (s.x - cx) * 0.004 * e; s.y += (s.y - cy) * 0.004 * e; }
        if (s.x < -10) s.x = W + 10; if (s.x > W + 10) s.x = -10;
        if (s.y < -10) s.y = H + 10; if (s.y > H + 10) s.y = -10;
        const a = 0.35 + Math.sin(s.tw) * 0.25;
        ctx.fillStyle = `rgba(226,232,255,${a})`;
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 7); ctx.fill();
      }
      const R = 150;
      const near = stars.filter((s) => Math.abs(s.x - mouse.x) < R && Math.abs(s.y - mouse.y) < R);
      ctx.lineWidth = 0.6;
      for (let i = 0; i < near.length; i++) {
        const a = near[i];
        const dm = Math.hypot(a.x - mouse.x, a.y - mouse.y);
        if (dm > R) continue;
        ctx.strokeStyle = `rgba(165,180,252,${(1 - dm / R) * 0.5})`;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(mouse.x, mouse.y); ctx.stroke();
        for (let j = i + 1; j < near.length; j++) {
          const b = near[j];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < 80) {
            ctx.strokeStyle = `rgba(103,232,249,${(1 - d / 80) * 0.35})`;
            ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
          }
        }
      }

      // drifting ciphertext dust
      ctx.textAlign = 'center';
      for (const g of glyphs) {
        g.y -= g.v * (1 + e * 14);
        if (--g.flip < 0) { g.ch = HEX[(Math.random() * 16) | 0]; g.flip = 40 + Math.random() * 160; }
        const dx = g.x - mouse.x, dy = g.y - mouse.y, d = Math.hypot(dx, dy);
        let a = g.a;
        if (d < 120) { a = Math.min(0.9, g.a + (1 - d / 120) * 0.7); g.x += (dx / d) * 0.6; }
        ctx.font = `${g.size}px "JetBrains Mono Variable", monospace`;
        ctx.fillStyle = `rgba(${g.hue},${a + e * 0.3})`;
        ctx.fillText(g.ch, g.x, g.y);
        if (g.y < -20) Object.assign(g, newGlyph(false));
      }
      raf = requestAnimationFrame(frame);
    }

    const onMove = (ev) => { mouse.tx = ev.clientX; mouse.ty = ev.clientY; if (mouse.x < -999) { mouse.x = mouse.tx; mouse.y = mouse.ty; } };
    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onMove, { passive: true });
    if (reduce) { aura.energy = 0; frame(); cancelAnimationFrame(raf); } else raf = requestAnimationFrame(frame);
    const vis = () => { cancelAnimationFrame(raf); if (!document.hidden && !reduce) raf = requestAnimationFrame(frame); };
    document.addEventListener('visibilitychange', vis);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('visibilitychange', vis);
    };
  }, []);

  return (
    <>
      <div className="aurora" aria-hidden="true">
        <div className="blob b1" /><div className="blob b2" /><div className="blob b3" /><div className="blob b4" />
        <div className="grid" />
        <canvas ref={canvas} />
        <div className="vignette" />
        <div className="noise" />
      </div>
      <div className="cursor-glow" ref={glow} aria-hidden="true" style={{ left: 0, top: 0, transform: 'translate(-999px,-999px)' }} />
    </>
  );
}
