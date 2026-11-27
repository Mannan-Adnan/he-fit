import { motion } from 'framer-motion';

export default function Logo({ size = 38 }) {
  return (
    <motion.span className="logo" style={{ width: size, height: size }} whileHover={{ rotate: -8, scale: 1.08 }} transition={{ type: 'spring', stiffness: 300 }}>
      <span className="ring" />
      <svg viewBox="0 0 32 32" width={size} height={size}>
        <defs>
          <linearGradient id="lg-logo" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#22d3ee" /><stop offset=".55" stopColor="#8b5cf6" /><stop offset="1" stopColor="#ec4899" />
          </linearGradient>
        </defs>
        <rect width="32" height="32" rx="9" fill="url(#lg-logo)" />
        <path d="M10.5 15v-3a5.5 5.5 0 0 1 11 0v3" stroke="#fff" strokeWidth="2.4" fill="none" strokeLinecap="round" />
        <rect x="8" y="15" width="16" height="11" rx="2.6" fill="#fff" />
        <path d="M12 21.5h2l1.3-2.6 1.6 4.4 1.3-1.8H20" stroke="#7c3aed" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </motion.span>
  );
}
